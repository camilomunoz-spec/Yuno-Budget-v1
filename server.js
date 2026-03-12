'use strict';
require('dotenv').config();
const express = require('express');
const path = require('path');
const { pool, initSchema, seedAreas } = require('./db');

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

// Export app for Vercel serverless (no listen)
module.exports = app;

// ── Local dev startup (only when run directly) ──────────────────────────────
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'yuno-finance-2q26';

  (async () => {
    await initSchema();
    await seedAreas();

    if (process.argv.includes('--seed-baseline')) {
      const { loadBaseline } = require('./lib/baseline');
      const xlsxPath = path.resolve(__dirname, process.env.BASELINE_FILE || '../Yuno Monthly Financials Jan2026.xlsx');
      await loadBaseline(xlsxPath);
    }

    app.listen(PORT, async () => {
      const { rows: areas } = await pool.query('SELECT id, name, token, status FROM areas ORDER BY id');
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
  })().catch(err => {
    console.error('Failed to start:', err);
    process.exit(1);
  });
}
