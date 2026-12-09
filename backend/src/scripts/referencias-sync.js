require('dotenv').config();

const { createDatabase } = require('../db');
const { createAlterdataClient } = require('../alterdata');
const { createReferenciasService } = require('../services/referencias');

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL é obrigatória.');
    process.exit(2);
  }
  if (!process.env.ALTERDATA_DATABASE_URL) {
    console.error('ALTERDATA_DATABASE_URL é obrigatória.');
    process.exit(2);
  }

  const database = createDatabase({ databaseUrl: process.env.DATABASE_URL });
  const alterdata = createAlterdataClient({
    connectionString: process.env.ALTERDATA_DATABASE_URL,
  });

  try {
    const referencias = createReferenciasService({ database, alterdata });
    const resultado = await referencias.sincronizarTudo();
    console.log(JSON.stringify({ ok: true, ...resultado }));
  } finally {
    await database.close();
    await alterdata.close();
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, code: err.code || err.name, message: err.message }));
  process.exit(1);
});
