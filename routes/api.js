'use strict';
const express = require('express');
const router = express.Router();
const { db, computeMonthlyAmounts, PL_CATEGORIES, REGIONS } = require('../db');

// GET /api/area/:token — load area data for the form
router.get('/area/:token', (req, res) => {
  const area = db.prepare('SELECT * FROM areas WHERE token = ?').get(req.params.token);
  if (!area) return res.status(404).json({ error: 'Area not found' });

  const baseline_opex = db.prepare(
    'SELECT * FROM opex WHERE area_id = ? AND is_baseline = 1 ORDER BY pl_category, region'
  ).all(area.id);

  const budget_opex = db.prepare(
    'SELECT * FROM opex WHERE area_id = ? AND is_baseline = 0 ORDER BY priority, pl_category, region, id'
  ).all(area.id);

  const baseline_hc = db.prepare(
    'SELECT * FROM headcount WHERE area_id = ? AND is_baseline = 1 ORDER BY person_name'
  ).all(area.id);

  const budget_hc = db.prepare(
    'SELECT * FROM headcount WHERE area_id = ? AND is_baseline = 0 ORDER BY priority, id'
  ).all(area.id);

  res.json({ area, baseline_opex, budget_opex, baseline_hc, budget_hc, pl_categories: PL_CATEGORIES, regions: REGIONS });
});

function saveEntries(area, headcount, opex) {
  db.prepare('DELETE FROM headcount WHERE area_id = ? AND is_baseline = 0').run(area.id);
  db.prepare('DELETE FROM opex WHERE area_id = ? AND is_baseline = 0').run(area.id);

  const hcInsert = db.prepare(`
    INSERT INTO headcount (area_id, person_name, role, monthly_salary, currency, entry_type, start_month, region, notes, priority, is_baseline)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);
  for (const hc of (headcount || [])) {
    if (!hc.person_name) continue;
    hcInsert.run(area.id, hc.person_name, hc.role || '', parseFloat(hc.monthly_salary) || 0,
                 hc.currency || 'USD', hc.entry_type || 'existing', hc.start_month || '',
                 hc.region || area.fixed_region || 'HQA', hc.notes || '',
                 parseInt(hc.priority) || 1);
  }

  const opexInsert = db.prepare(`
    INSERT INTO opex (area_id, pl_category, vendor, description, region, frequency, total_amount, apr, may, jun, currency, priority, is_baseline)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);
  for (const op of (opex || [])) {
    if (!op.pl_category) continue;
    // If client sends explicit monthly values (regional form), use them directly.
    // Otherwise compute from total_amount + frequency (global form).
    let apr, may, jun;
    if (op.apr != null && op.may != null && op.jun != null) {
      apr = parseFloat(op.apr) || 0;
      may = parseFloat(op.may) || 0;
      jun = parseFloat(op.jun) || 0;
    } else {
      if (!parseFloat(op.total_amount)) continue;
      ({ apr, may, jun } = computeMonthlyAmounts(parseFloat(op.total_amount), op.frequency || 'monthly'));
    }
    if (apr === 0 && may === 0 && jun === 0) continue;
    const total = parseFloat(op.total_amount) || (apr + may + jun);
    opexInsert.run(area.id, op.pl_category, op.vendor || '', op.description || '',
                   op.region || area.fixed_region || 'HQA',
                   op.frequency || 'monthly', total,
                   apr, may, jun, op.currency || 'USD',
                   parseInt(op.priority) || 1);
  }
}

// POST /api/area/:token/save — save draft
router.post('/area/:token/save', (req, res) => {
  const area = db.prepare('SELECT * FROM areas WHERE token = ?').get(req.params.token);
  if (!area) return res.status(404).json({ error: 'Area not found' });
  if (area.status === 'submitted') return res.status(403).json({ error: 'Already submitted' });

  saveEntries(area, req.body.headcount, req.body.opex);
  db.prepare("UPDATE areas SET status = 'draft' WHERE id = ?").run(area.id);
  res.json({ ok: true, status: 'draft' });
});

// POST /api/area/:token/submit — submit to Finance
router.post('/area/:token/submit', (req, res) => {
  const area = db.prepare('SELECT * FROM areas WHERE token = ?').get(req.params.token);
  if (!area) return res.status(404).json({ error: 'Area not found' });
  if (area.status === 'submitted') return res.status(403).json({ error: 'Already submitted' });

  saveEntries(area, req.body.headcount, req.body.opex);
  db.prepare("UPDATE areas SET status = 'submitted', submitted_at = datetime('now') WHERE id = ?").run(area.id);
  res.json({ ok: true, status: 'submitted' });
});

// GET /api/consolidated — P&L consolidado para Finance
router.get('/consolidated', (req, res) => {
  const areas = db.prepare('SELECT * FROM areas ORDER BY type DESC, name').all();

  const opexRows = db.prepare(`
    SELECT o.pl_category, o.region, o.is_baseline,
           SUM(o.apr) as apr, SUM(o.may) as may, SUM(o.jun) as jun,
           SUM(o.apr + o.may + o.jun) as total_q2
    FROM opex o
    GROUP BY o.pl_category, o.region, o.is_baseline
    ORDER BY o.pl_category, o.region
  `).all();

  const hcRows = db.prepare(`
    SELECT h.region, h.is_baseline, h.currency,
           SUM(h.monthly_salary) as monthly_total,
           SUM(h.monthly_salary * 3) as total_q2
    FROM headcount h
    GROUP BY h.region, h.is_baseline
  `).all();

  res.json({ areas, opex: opexRows, headcount: hcRows });
});

module.exports = router;
