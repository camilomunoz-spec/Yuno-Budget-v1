'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const { nanoid } = require('nanoid');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

const DB_PATH = path.join(DATA_DIR, 'budget.db');
const db = new DatabaseSync(DB_PATH);

// ── Schema ────────────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS areas (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    type        TEXT NOT NULL CHECK(type IN ('global','regional')),
    leader_name TEXT,
    token       TEXT UNIQUE NOT NULL,
    fixed_region TEXT,
    status      TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','draft','submitted')),
    submitted_at TEXT
  );

  CREATE TABLE IF NOT EXISTS headcount (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    area_id        INTEGER NOT NULL REFERENCES areas(id),
    person_name    TEXT NOT NULL,
    role           TEXT,
    monthly_salary REAL,
    currency       TEXT DEFAULT 'USD',
    entry_type     TEXT NOT NULL DEFAULT 'existing' CHECK(entry_type IN ('existing','new_hire')),
    start_month    TEXT,
    region         TEXT,
    notes          TEXT,
    priority       INTEGER NOT NULL DEFAULT 1 CHECK(priority IN (1,2,3)),
    is_baseline    INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS opex (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    area_id       INTEGER NOT NULL REFERENCES areas(id),
    pl_category   TEXT NOT NULL,
    vendor        TEXT,
    description   TEXT,
    region        TEXT,
    frequency     TEXT NOT NULL DEFAULT 'monthly' CHECK(frequency IN ('monthly','quarterly','annual','one-time')),
    total_amount  REAL NOT NULL DEFAULT 0,
    apr           REAL NOT NULL DEFAULT 0,
    may           REAL NOT NULL DEFAULT 0,
    jun           REAL NOT NULL DEFAULT 0,
    currency      TEXT DEFAULT 'USD',
    priority      INTEGER NOT NULL DEFAULT 1 CHECK(priority IN (1,2,3)),
    is_baseline   INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT DEFAULT (datetime('now'))
  );
`);

// ── Migrations (safe: ignore if column already exists) ────────────────────────
for (const [tbl, col] of [['headcount','priority'],['opex','priority']]) {
  try { db.exec(`ALTER TABLE ${tbl} ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 1`); }
  catch (_) { /* column already exists */ }
}

// ── P&L Taxonomy (from Expenses & Payroll P&L.xlsx) ──────────────────────────
const PAYROLL_LINES = [
  'Account Managers - Cost',
  'Account Managers Benefits - Cost',
  'Business Development - CA',
  'Business Development Benefits - CA',
  'Finance - Benefits',
  'Legal - Benefits',
  'Marketing - CA',
  'Marketing Benefits - CA',
  'Partnership - Benefits',
  'People - Benefits',
  'Product',
  'Sales Engineer - CA',
  'Sales Engineer Benefits - CA',
  'Sales OPS - CA',
  'Sales OPS Benefits - CA',
  'SDR Benefits - CA',
  'Staff - Benefits',
  'Support',
  'Support - Benefits',
  'TAM - CA',
  'TAM - Cost',
  'TAM Benefits - CA',
  'TAM Benefits - Cost',
  'Tech - Benefits',
  'Partnerships',
  'Licences S&M',
];

const EXPENSE_LINES = [
  '3DS & Fraud - Cost',
  'Advertisement - CA',
  'Auth0 - Cost',
  'AWS (Prod & SBX) - Cost',
  'Business culture',
  'CA - Marketing Ads',
  'Consulting R&D',
  'D&A',
  'Events',
  'Events - CA',
  'Fees',
  'Financial Expenses',
  'Financial Income',
  'Licences G&A',
  'Licences R&D',
  'Merchant Fixed - Rev',
  'Miscellaneous Expenses',
  'OpsGenie - Cost',
  'Other Expenses',
  'Other income',
  'Other S&M - CA',
  'Other Services',
  'Partners Costs - Cost',
  'Product - Benefits',
  'Rent',
  'Sales Commissions - CA',
  'SDR - CA',
  'Taxes',
  'Tech',
  'Travel expenses G&A',
  'Travel Expenses - CA',
  'Travel expenses R&D',
];

// Combined list for backwards compatibility
const PL_CATEGORIES = [...PAYROLL_LINES, ...EXPENSE_LINES];

// ── Regions ───────────────────────────────────────────────────────────────────
const REGIONS = ['LATAM', 'BRA', 'APAC', 'EU', 'MENA', 'AME', 'US', 'HQA'];

// ── Seed 13 Areas ─────────────────────────────────────────────────────────────
const AREAS_SEED = [
  // Global teams
  { name: 'Tech & Prod',          type: 'global',   leader_name: 'Juan Manuel Rebull / Anirudh Narla', fixed_region: null },
  { name: 'People',               type: 'global',   leader_name: 'Angie (breakmarkhr)',                 fixed_region: null },
  { name: 'Finance',              type: 'global',   leader_name: 'Alonso Benavides',                    fixed_region: null },
  { name: 'AI',                   type: 'global',   leader_name: 'Simón Martínez',                      fixed_region: null },
  { name: 'Legal & Compliance',   type: 'global',   leader_name: 'Diego Alonso',                        fixed_region: null },
  { name: 'Marketing',            type: 'global',   leader_name: 'Yana Chalyovska',                     fixed_region: null },
  { name: 'Revenue',              type: 'global',   leader_name: 'Justo Benetti / Gian Carlo',          fixed_region: null },
  { name: 'CEO Office',           type: 'global',   leader_name: 'Anastasia Makeeva',                   fixed_region: null },
  { name: 'Customer Success',     type: 'global',   leader_name: 'Daniel Quaresma Rebelo',              fixed_region: null },
  // Regional teams
  { name: 'LATAM',                type: 'regional', leader_name: 'Walter Campos',                       fixed_region: 'LATAM' },
  { name: 'APAC',                 type: 'regional', leader_name: 'Sheue Chee Beh',                      fixed_region: 'APAC' },
  { name: 'EMEA',                 type: 'regional', leader_name: 'Justo Benetti',                       fixed_region: 'EU' },
  { name: 'North America',        type: 'regional', leader_name: 'Justo Benetti',                       fixed_region: 'AME' },
];

function seedAreas() {
  const existing = db.prepare('SELECT COUNT(*) as n FROM areas').get();
  if (existing.n > 0) return false;

  const insert = db.prepare(
    'INSERT INTO areas (name, type, leader_name, token, fixed_region) VALUES (?, ?, ?, ?, ?)'
  );
  for (const a of AREAS_SEED) {
    insert.run(a.name, a.type, a.leader_name, nanoid(12), a.fixed_region);
  }
  return true;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function computeMonthlyAmounts(total_amount, frequency) {
  switch (frequency) {
    case 'monthly':    return { apr: total_amount, may: total_amount, jun: total_amount };
    case 'quarterly':  return { apr: total_amount / 3, may: total_amount / 3, jun: total_amount / 3 };
    case 'annual':     return { apr: total_amount / 12, may: total_amount / 12, jun: total_amount / 12 };
    case 'one-time':   return { apr: total_amount, may: 0, jun: 0 };
    default:           return { apr: 0, may: 0, jun: 0 };
  }
}

module.exports = { db, seedAreas, PL_CATEGORIES, PAYROLL_LINES, EXPENSE_LINES, REGIONS, computeMonthlyAmounts };
