const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { INFO_FILE } = require('./helpers/testDatabase');

const CONTAINER_NAME = `portal-test-postgres-${process.pid}`;
const TEST_JWT_SECRET = 'segredo-de-teste-nao-usar-em-producao';

async function waitForPostgres(connectionString, attempts = 60) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const client = new Client({ connectionString });
    try {
      await client.connect();
      await client.end();
      return;
    } catch (err) {
      await client.end().catch(() => {});
      if (attempt === attempts) {
        throw new Error(`PostgreSQL de teste não respondeu: ${err.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

function removeContainer() {
  try {
    execFileSync('docker', ['rm', '-f', CONTAINER_NAME], { stdio: 'ignore' });
  } catch (err) {
    // container pode não existir; nada a fazer
  }
}

module.exports = async () => {
  removeContainer();

  execFileSync(
    'docker',
    [
      'run',
      '-d',
      '--rm',
      '--name',
      CONTAINER_NAME,
      '-e',
      'POSTGRES_USER=portal',
      '-e',
      'POSTGRES_PASSWORD=portal',
      '-e',
      'POSTGRES_DB=portal_test',
      '-p',
      '127.0.0.1::5432',
      'postgres:16-alpine',
    ],
    { stdio: 'pipe' },
  );

  try {
    const published = execFileSync('docker', ['port', CONTAINER_NAME, '5432'], { encoding: 'utf8' }).trim();
    const port = Number(published.split(':').pop());
    const databaseUrl = `postgres://portal:portal@127.0.0.1:${port}/portal_test`;

    await waitForPostgres(databaseUrl);

    fs.writeFileSync(INFO_FILE, JSON.stringify({ containerName: CONTAINER_NAME, port, databaseUrl }));

    execFileSync(process.execPath, [path.join(__dirname, '..', 'src', 'db', 'migrate.js')], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
        JWT_SECRET: TEST_JWT_SECRET,
      },
      stdio: 'pipe',
    });
  } catch (err) {
    removeContainer();
    throw err;
  }
};
