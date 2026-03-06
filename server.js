'use strict';
require('dotenv').config();
const express = require('express');
const path = require('path');
const { db, seedAreas } = require('./db');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Routes
app.use('/api', require('./routes/api'));
app.use('/admin', require('./routes/admin'));

// Director form route
app.get('/fill/:token', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'director.html'));
});

// Root redirect
app.get('/', (req, res) => {
  const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'yuno-finance-2q26';
  res.redirect(`/admin?token=${ADMIN_TOKEN}`);
});

// ── Startup ──────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'yuno-finance-2q26';

// Seed areas (only if DB is empty)
const wasSeeded = seedAreas();

if (process.argv.includes('--seed-baseline')) {
  const { loadBaseline } = require('./lib/baseline');
  const xlsxPath = path.resolve(__dirname, process.env.BASELINE_FILE || '../Yuno Monthly Financials Jan2026.xlsx');
  loadBaseline(xlsxPath);
}

app.listen(PORT, () => {
  const areas = db.prepare('SELECT id, name, token, status FROM areas ORDER BY id').all();
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`  Yuno Budget App Q2-26`);
  console.log(`${'─'.repeat(60)}`);
  console.log(`  Finance Admin: http://localhost:${PORT}/admin?token=${ADMIN_TOKEN}\n`);
  for (const a of areas) {
    const pad = a.name.padEnd(22);
    console.log(`  ${pad}  http://localhost:${PORT}/fill/${a.token}  [${a.status}]`);
  }
  console.log(`${'─'.repeat(60)}\n`);
});
