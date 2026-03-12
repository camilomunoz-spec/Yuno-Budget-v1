'use strict';
const XLSX = require('xlsx');
const { pool } = require('../db');

const SUBREGION_TO_APP = {
  'SS_LTM': 'LATAM', 'LATAM': 'LATAM',
  'BRA': 'LATAM', 'BRAZIL': 'LATAM',
  'EU': 'EU', 'EUR': 'EU', 'EUROPE': 'EU',
  'MENA': 'EU',
  'AME': 'AME', 'AMERICAS': 'AME', 'NA': 'AME',
  'US': 'AME', 'USA': 'AME',
  'APAC': 'APAC',
  'HQA': 'HQA', 'GLOBAL': 'HQA',
};

function normalizeRegion(raw) {
  if (!raw) return 'HQA';
  const r = String(raw).trim().toUpperCase();
  return SUBREGION_TO_APP[r] || 'HQA';
}

async function loadBaseline(xlsxPath) {
  console.log(`\nLoading baseline from: ${xlsxPath}`);
  const wb = XLSX.readFile(xlsxPath);

  if (!wb.Sheets['P&L_Data']) {
    console.error('Sheet "P&L_Data" not found.');
    return;
  }

  const rows = XLSX.utils.sheet_to_json(wb.Sheets['P&L_Data'], { defval: '', range: 2 });
  if (!rows.length) { console.log('No data in P&L_Data.'); return; }

  console.log('Columns detected:', Object.keys(rows[0]).join(', '));

  const { rows: areasRaw } = await pool.query('SELECT id, name, fixed_region FROM areas');
  const areaByRegion = {};
  for (const a of areasRaw) {
    if (a.fixed_region) {
      if (!areaByRegion[a.fixed_region]) areaByRegion[a.fixed_region] = [];
      areaByRegion[a.fixed_region].push(a.id);
    }
  }

  const agg = {};
  let skipped = 0, processed = 0;

  for (const row of rows) {
    const dateSerial = row['Date'];
    if (dateSerial) {
      const d = XLSX.SSF.parse_date_code(dateSerial);
      if (!(d.y === 2026 && d.m === 1)) { skipped++; continue; }
    }

    const plLine    = String(row['P&L'] || row['P&l'] || '').trim();
    const regionRaw = String(row['Region'] || row['region'] || '').trim();
    const amount    = parseFloat(row['USD'] || row['usd'] || 0) || 0;

    if (!plLine || amount === 0) { skipped++; continue; }

    const appRegion = normalizeRegion(regionRaw);
    const areaIds = areaByRegion[appRegion] || [];
    if (!areaIds.length) { skipped++; continue; }

    for (const areaId of areaIds) {
      const key = `${areaId}|${appRegion}|${plLine}`;
      if (!agg[key]) agg[key] = { areaId, region: appRegion, plLine, total: 0 };
      agg[key].total += Math.abs(amount);
    }
    processed++;
  }

  console.log(`Processed: ${processed} rows, skipped: ${skipped}`);

  await pool.query('DELETE FROM opex WHERE is_baseline = 1');

  let inserted = 0;
  for (const [, v] of Object.entries(agg)) {
    if (v.total < 100) continue;
    const monthly = Math.round(v.total);
    await pool.query(
      `INSERT INTO opex (area_id, pl_category, vendor, description, region, frequency, total_amount, apr, may, jun, currency, is_baseline)
       VALUES ($1, $2, 'Baseline', 'Jan 2026 baseline', $3, 'monthly', $4, $5, $6, $7, 'USD', 1)`,
      [v.areaId, v.plLine, v.region, monthly, monthly, monthly, monthly]
    );
    inserted++;
  }

  console.log(`Baseline loaded: ${inserted} entries inserted.`);
}

module.exports = { loadBaseline };
