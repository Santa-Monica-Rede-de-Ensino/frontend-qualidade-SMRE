#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { readConfig } = require('../config');

const LOCK_ID = 727001;

async function migrate({ databaseUrl = readConfig().databaseUrl, migrationsDir } = {}) {
  const dir = migrationsDir || path.join(__dirname, 'migrations');
  const client = new Client({ connectionString: databaseUrl });
  const appliedNow = [];

  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await client.query('SELECT version FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.version));
    const files = fs
      .readdirSync(dir)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) {
        continue;
      }

      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        appliedNow.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Falha na migração ${file}: ${err.message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    await client.end();
  }

  return appliedNow;
}

if (require.main === module) {
  migrate()
    .then((appliedNow) => {
      console.log(JSON.stringify({ level: 'info', message: 'Migrações aplicadas', applied: appliedNow }));
    })
    .catch((err) => {
      console.error(JSON.stringify({ level: 'fatal', message: err.message }));
      process.exit(1);
    });
}

module.exports = { migrate };
