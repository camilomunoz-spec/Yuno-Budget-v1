'use strict';
const XLSX = require('xlsx');
const { db } = require('../db');

// Map P&L_Data sub-region codes → area fixed_region values in the DB
// LATAM area (fixed_region='LATAM') covers SS_LTM + BRA sub-regions
// EMEA area  (fixed_region='EU')    covers EUR + MENA sub-regions
// North America (fixed_region='AME') covers AME + US + USA + NA sub-regions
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

function loadBaseline(xlsxPath) {
  console.log(`\nLoading baseline from: ${xlsxPath}`);
  const wb = XLSX.readFile(xlsxPath);

  if (!wb.Sheets['P&L_Data']) {
    console.error('Sheet "P&L_Data" not found.');
    return;
  }

  // P&L_Data: row 0 = "ERP DATA", row 1 = empty, row 2 = headers, row 3+ = data
  // Columns: C=Date, I=Ceco N3, J=Region, K=P&L (line), L=USD
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['P&L_Data'], { defval: '', range: 2 });
  if (!rows.length) { console.log('No data in P&L_Data.'); return; }

  console.log('Columns detected:', Object.keys(rows[0]).join(', '));

  // Load area map from DB
  const areasRaw = db.prepare('SELECT id, name, fixed_region FROM areas').all();
  const areaByRegion = {};  // appRegion → [areaId, ...] (for regional teams)
  for (const a of areasRaw) {
    if (a.fixed_region) {
      if (!areaByRegion[a.fixed_region]) areaByRegion[a.fixed_region] = [];
      areaByRegion[a.fixed_region].push(a.id);
    }
  }

  // Aggregate: key = areaId|region|plLine → total USD
  const agg = {};
  let skipped = 0, processed = 0;

  for (const row of rows) {
    // Filter: only January 2026
    const dateSerial = row['Date'];
    if (dateSerial) {
      const d = XLSX.SSF.parse_date_code(dateSerial);
      if (!(d.y === 2026 && d.m === 1)) { skipped++; continue; }
    }

    const plLine = String(row['P&L'] || row['P&l'] || '').trim();
    const regionRaw = String(row['Region'] || row['region'] || '').trim();
    const amountRaw = row['USD'] || row['usd'] || 0;
    const amount = parseFloat(amountRaw) || 0;

    if (!plLine || amount === 0) { skipped++; continue; }

    const appRegion = normalizeRegion(regionRaw);

    // Find which area(s) this region belongs to
    const areaIds = areaByRegion[appRegion] || [];

    // Also handle LATAM: SS_LTM + BRA both map to LATAM team
    const areaIdsForLine = areaIds.length ? areaIds : [];

    if (!areaIdsForLine.length) { skipped++; continue; }

    for (const areaId of areaIdsForLine) {
      const key = `${areaId}|${appRegion}|${plLine}`;
      if (!agg[key]) agg[key] = { areaId, region: appRegion, plLine, total: 0 };
      agg[key].total += Math.abs(amount);
    }
    processed++;
  }

  console.log(`Processed: ${processed} rows, skipped: ${skipped}`);

  // Clear existing baseline rows
  db.prepare('DELETE FROM opex WHERE is_baseline = 1').run();

  // Insert aggregated monthly amounts
  const insert = db.prepare(`
    INSERT INTO opex (area_id, pl_category, vendor, description, region, frequency, total_amount, apr, may, jun, currency, is_baseline)
    VALUES (?, ?, 'Baseline', 'Jan 2026 baseline', ?, 'monthly', ?, ?, ?, ?, 'USD', 1)
  `);

  let inserted = 0;
  for (const [, v] of Object.entries(agg)) {
    if (v.total < 100) continue;
    const monthly = Math.round(v.total);
    insert.run(v.areaId, v.plLine, v.region, monthly, monthly, monthly, monthly);
    inserted++;
  }

  console.log(`Baseline loaded: ${inserted} entries inserted.`);
}

module.exports = { loadBaseline };
