const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { INFO_FILE, readTestDatabase } = require('./helpers/testDatabase');

module.exports = async () => {
  if (!fs.existsSync(INFO_FILE)) {
    return;
  }

  const { containerName } = readTestDatabase();
  try {
    execFileSync('docker', ['rm', '-f', containerName], { stdio: 'ignore' });
  } catch (err) {
    // container já removido
  }
  fs.rmSync(INFO_FILE, { force: true });
};
