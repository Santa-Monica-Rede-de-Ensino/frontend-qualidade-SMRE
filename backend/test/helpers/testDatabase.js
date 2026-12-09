const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const INFO_FILE = path.join(os.tmpdir(), 'portal-colaborador-test-db.json');

function readTestDatabase() {
  if (!fs.existsSync(INFO_FILE)) {
    throw new Error(`Banco de teste não inicializado: ${INFO_FILE}`);
  }
  return JSON.parse(fs.readFileSync(INFO_FILE, 'utf8'));
}

module.exports = { INFO_FILE, readTestDatabase };
