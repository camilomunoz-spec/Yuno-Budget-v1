'use strict';
const { initSchema, seedAreas } = require('../db');

let initialized = false;

async function ensureInit() {
  if (initialized) return;
  await initSchema();
  await seedAreas();
  initialized = true;
}

const app = require('../server');

module.exports = async (req, res) => {
  await ensureInit();
  app(req, res);
};
