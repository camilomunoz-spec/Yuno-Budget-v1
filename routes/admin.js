'use strict';
const express = require('express');
const router = express.Router();
const path = require('path');
const { db, PL_CATEGORIES } = require('../db');
const XLSX = require('xlsx');

function requireAdmin(req, res, next) {
  const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'yuno-finance-2q26';
  if (req.query.token !== ADMIN_TOKEN && req.headers['x-admin-token'] !== ADMIN_TOKEN) {
    return res.status(401).send('Unauthorized — include ?token=<ADMIN_TOKEN> in the URL');
  }
  next();
}

// GET /admin
router.get('/', requireAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin.html'));
});

// GET /admin/export
router.get('/export', requireAdmin, (req, res) => {
  const areas = db.prepare('SELECT * FROM areas ORDER BY type DESC, name').all();

  // ── Sheet 1: P&L Consolidado ─────────────────────────────────────────────
  const opexAgg = db.prepare(`
    SELECT pl_category, region, is_baseline,
           SUM(apr) as apr, SUM(may) as may, SUM(jun) as jun
    FROM opex GROUP BY pl_category, region, is_baseline
  `).all();

  const pivot = {};
  for (const cat of PL_CATEGORIES) pivot[cat] = { baseline: 0, apr: 0, may: 0, jun: 0 };

  for (const row of opexAgg) {
    const cat = row.pl_category;
    if (!pivot[cat]) pivot[cat] = { baseline: 0, apr: 0, may: 0, jun: 0 };
    if (row.is_baseline) {
      pivot[cat].baseline += (row.apr + row.may + row.jun) / 3;
    } else {
      pivot[cat].apr += row.apr;
      pivot[cat].may += row.may;
      pivot[cat].jun += row.jun;
    }
  }

  const hcAgg = db.prepare('SELECT region, is_baseline, SUM(monthly_salary) as ms FROM headcount GROUP BY region, is_baseline').all();
  for (const hc of hcAgg) {
    const cat = 'Headcount — Salary';
    if (!pivot[cat]) pivot[cat] = { baseline: 0, apr: 0, may: 0, jun: 0 };
    if (hc.is_baseline) { pivot[cat].baseline += hc.ms || 0; }
    else { pivot[cat].apr += hc.ms || 0; pivot[cat].may += hc.ms || 0; pivot[cat].jun += hc.ms || 0; }
  }

  const plSheet = [
    ['Yuno Budget Q2-2026 — Consolidated P&L'],
    ['Generated: ' + new Date().toLocaleString()],
    [],
    ['Category', 'Baseline / month (USD)', 'April 2026', 'May 2026', 'June 2026', 'Total Q2', 'Δ vs Baseline (Q2)'],
  ];

  let tB = 0, tA = 0, tM = 0, tJ = 0;
  for (const cat of PL_CATEGORIES) {
    const d = pivot[cat] || { baseline: 0, apr: 0, may: 0, jun: 0 };
    const q2 = d.apr + d.may + d.jun;
    tB += d.baseline; tA += d.apr; tM += d.may; tJ += d.jun;
    plSheet.push([cat, Math.round(d.baseline), Math.round(d.apr), Math.round(d.may), Math.round(d.jun), Math.round(q2), Math.round(q2 - d.baseline * 3)]);
  }
  plSheet.push([]);
  plSheet.push(['TOTAL', Math.round(tB), Math.round(tA), Math.round(tM), Math.round(tJ), Math.round(tA+tM+tJ), Math.round((tA+tM+tJ) - tB*3)]);

  // ── Sheet 2: Detalle Consolidado (OpEx + Headcount, una sola hoja) ────────
  const detailSheet = [
    ['Yuno Budget Q2-26 — Detalle Consolidado'],
    [],
    ['Prioridad', 'Area', 'Tipo', 'P&L Category', 'Vendor / Nombre', 'Descripción / Rol', 'Región', 'Frecuencia / Tipo HC', 'Monto', 'Moneda', 'Abril', 'Mayo', 'Junio', 'Total Q2'],
  ];

  // OpEx rows
  const opexDetail = db.prepare(`
    SELECT a.name as area, a.type as area_type, o.pl_category, o.priority,
           o.vendor, o.description, o.region, o.frequency,
           o.total_amount, o.apr, o.may, o.jun,
           (o.apr + o.may + o.jun) as total_q2, o.currency
    FROM opex o
    JOIN areas a ON a.id = o.area_id
    WHERE o.is_baseline = 0
    ORDER BY o.priority, a.name, o.pl_category
  `).all();

  for (const r of opexDetail) {
    detailSheet.push([
      'P' + r.priority,
      r.area,
      r.area_type,
      r.pl_category,
      r.vendor || '—',
      r.description || '—',
      r.region,
      r.frequency,
      Math.round(r.total_amount),
      r.currency,
      Math.round(r.apr),
      Math.round(r.may),
      Math.round(r.jun),
      Math.round(r.total_q2),
    ]);
  }

  // Headcount rows (appended below opex, same columns adapted)
  const hcDetail = db.prepare(`
    SELECT a.name as area, a.type as area_type, h.person_name, h.role, h.priority,
           h.monthly_salary, h.currency, h.entry_type, h.start_month, h.region, h.notes
    FROM headcount h
    JOIN areas a ON a.id = h.area_id
    WHERE h.is_baseline = 0
    ORDER BY h.priority, a.name, h.person_name
  `).all();

  if (hcDetail.length) {
    detailSheet.push([]);
    detailSheet.push(['— HEADCOUNT —']);
    detailSheet.push(['Prioridad', 'Area', 'Tipo', 'P&L Category', 'Nombre', 'Rol', 'Región', 'Tipo Contrato', 'Salario / mes', 'Moneda', 'Abril', 'Mayo', 'Junio', 'Total Q2 (x3)']);
    for (const h of hcDetail) {
      const monthly = Math.round(h.monthly_salary);
      detailSheet.push([
        'P' + h.priority,
        h.area,
        h.area_type,
        'Headcount — Salary',
        h.person_name,
        h.role || '—',
        h.region,
        h.entry_type === 'new_hire' ? 'New hire' : 'Existing',
        monthly,
        h.currency,
        monthly,
        monthly,
        monthly,
        monthly * 3,
      ]);
    }
  }

  // ── Sheet 3: Estado ───────────────────────────────────────────────────────
  const statusSheet = [['Area', 'Tipo', 'Líder', 'Estado', 'Fecha envío']];
  for (const a of areas) {
    statusSheet.push([a.name, a.type, a.leader_name, a.status, a.submitted_at || '—']);
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(plSheet),     'P&L Consolidado');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailSheet), 'Detalle Consolidado');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(statusSheet), 'Estado por Area');

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="Budget_Q2-26_Yuno.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

module.exports = router;
