'use strict';
const express = require('express');
const router = express.Router();
const { pool, computeMonthlyAmounts, PL_CATEGORIES, REGIONS } = require('../db');

// GET /api/area/:token
router.get('/area/:token', async (req, res) => {
  try {
    const { rows: [area] } = await pool.query('SELECT * FROM areas WHERE token = $1', [req.params.token]);
    if (!area) return res.status(404).json({ error: 'Area not found' });

    const { rows: baseline_opex } = await pool.query(
      'SELECT * FROM opex WHERE area_id = $1 AND is_baseline = 1 ORDER BY pl_category, region', [area.id]
    );
    const { rows: budget_opex } = await pool.query(
      'SELECT * FROM opex WHERE area_id = $1 AND is_baseline = 0 ORDER BY priority, pl_category, region, id', [area.id]
    );
    const { rows: baseline_hc } = await pool.query(
      'SELECT * FROM headcount WHERE area_id = $1 AND is_baseline = 1 ORDER BY person_name', [area.id]
    );
    const { rows: budget_hc } = await pool.query(
      'SELECT * FROM headcount WHERE area_id = $1 AND is_baseline = 0 ORDER BY priority, id', [area.id]
    );

    res.json({ area, baseline_opex, budget_opex, baseline_hc, budget_hc, pl_categories: PL_CATEGORIES, regions: REGIONS });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

async function saveEntries(area, headcount, opex) {
  await pool.query('DELETE FROM headcount WHERE area_id = $1 AND is_baseline = 0', [area.id]);
  await pool.query('DELETE FROM opex WHERE area_id = $1 AND is_baseline = 0', [area.id]);

  for (const hc of (headcount || [])) {
    if (!hc.person_name) continue;
    await pool.query(
      `INSERT INTO headcount (area_id, person_name, role, monthly_salary, currency, entry_type, start_month, region, notes, priority, is_baseline)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0)`,
      [area.id, hc.person_name, hc.role || '', parseFloat(hc.monthly_salary) || 0,
       hc.currency || 'USD', hc.entry_type || 'existing', hc.start_month || '',
       hc.region || area.fixed_region || 'HQA', hc.notes || '',
       parseInt(hc.priority) || 1]
    );
  }

  for (const op of (opex || [])) {
    if (!op.pl_category) continue;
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
    await pool.query(
      `INSERT INTO opex (area_id, pl_category, vendor, description, region, frequency, total_amount, apr, may, jun, currency, priority, is_baseline)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0)`,
      [area.id, op.pl_category, op.vendor || '', op.description || '',
       op.region || area.fixed_region || 'HQA',
       op.frequency || 'monthly', total,
       apr, may, jun, op.currency || 'USD',
       parseInt(op.priority) || 1]
    );
  }
}

// POST /api/area/:token/save
router.post('/area/:token/save', async (req, res) => {
  try {
    const { rows: [area] } = await pool.query('SELECT * FROM areas WHERE token = $1', [req.params.token]);
    if (!area) return res.status(404).json({ error: 'Area not found' });
    if (area.status === 'submitted') return res.status(403).json({ error: 'Already submitted' });

    await saveEntries(area, req.body.headcount, req.body.opex);
    await pool.query("UPDATE areas SET status = 'draft' WHERE id = $1", [area.id]);
    res.json({ ok: true, status: 'draft' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/area/:token/submit
router.post('/area/:token/submit', async (req, res) => {
  try {
    const { rows: [area] } = await pool.query('SELECT * FROM areas WHERE token = $1', [req.params.token]);
    if (!area) return res.status(404).json({ error: 'Area not found' });
    if (area.status === 'submitted') return res.status(403).json({ error: 'Already submitted' });

    await saveEntries(area, req.body.headcount, req.body.opex);
    await pool.query("UPDATE areas SET status = 'submitted', submitted_at = NOW() WHERE id = $1", [area.id]);
    res.json({ ok: true, status: 'submitted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/consolidated
router.get('/consolidated', async (req, res) => {
  try {
    const { rows: areas } = await pool.query('SELECT * FROM areas ORDER BY type DESC, name');

    const { rows: opexRows } = await pool.query(`
      SELECT o.pl_category, o.region, o.is_baseline,
             SUM(o.apr) as apr, SUM(o.may) as may, SUM(o.jun) as jun,
             SUM(o.apr + o.may + o.jun) as total_q2
      FROM opex o
      GROUP BY o.pl_category, o.region, o.is_baseline
      ORDER BY o.pl_category, o.region
    `);

    const { rows: hcRows } = await pool.query(`
      SELECT h.region, h.is_baseline, h.currency,
             SUM(h.monthly_salary) as monthly_total,
             SUM(h.monthly_salary * 3) as total_q2
      FROM headcount h
      GROUP BY h.region, h.is_baseline, h.currency
    `);

    res.json({ areas, opex: opexRows, headcount: hcRows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
