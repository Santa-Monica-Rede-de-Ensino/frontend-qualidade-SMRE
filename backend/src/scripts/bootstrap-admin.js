require('dotenv').config();

const { createDatabase } = require('../db');
const { createBootstrapAdminService } = require('../services/bootstrapAdmin');

async function main() {
  const cpf = process.argv[2];

  if (!cpf) {
    console.error('Uso: npm run bootstrap:admin -- <CPF>');
    process.exit(2);
  }

  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL é obrigatória.');
    process.exit(2);
  }

  const database = createDatabase({ databaseUrl: process.env.DATABASE_URL });

  try {
    const service = createBootstrapAdminService({ database });
    const result = await service.bootstrapAdmin({ cpf });
    console.log(JSON.stringify({ ok: true, ...result }));
  } finally {
    await database.close();
  }
}

main().catch((err) => {
  console.error(
    JSON.stringify({ ok: false, code: err.code || err.name, message: err.message }),
  );
  process.exit(1);
});
