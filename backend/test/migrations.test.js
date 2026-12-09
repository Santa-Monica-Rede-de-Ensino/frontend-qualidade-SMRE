const { Client } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const { migrate } = require('../src/db/migrate');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'src', 'db', 'migrations');

function migrationFiles() {
  return fs.readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort();
}

function urlFor(databaseName) {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

describe('migrações', () => {
  const databaseName = `portal_migrate_${process.pid}_${Date.now()}`;
  const databaseUrl = urlFor(databaseName);
  let admin;

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${databaseName}`);
  });

  afterAll(async () => {
    await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    await admin.end();
  });

  it('cria o schema do zero em banco vazio e é idempotente', async () => {
    const firstRun = await migrate({ databaseUrl });
    expect(firstRun).toEqual(migrationFiles());

    const secondRun = await migrate({ databaseUrl });
    expect(secondRun).toEqual([]);

    const client = new Client({ connectionString: databaseUrl });
    await client.connect();
    try {
      const { rows } = await client.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'public' ORDER BY table_name`,
      );
      expect(rows.map((row) => row.table_name)).toEqual([
        'access_links',
        'audit_log',
        'cargos',
        'concessoes',
        'departamento_origens',
        'departamentos',
        'documento_versoes',
        'documentos',
        'login_attempts',
        'papeis',
        'papel_permissoes',
        'permissoes',
        'refresh_tokens',
        'regra_papeis',
        'regras_funcionais',
        'schema_migrations',
        'usuarios',
      ]);
    } finally {
      await client.end();
    }
  });
});
