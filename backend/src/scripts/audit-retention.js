require('dotenv').config();

const { createDatabase } = require('../db');
const { createAuditoriaService, RETENCAO_MESES } = require('../services/auditoria');

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL é obrigatória.');
    process.exit(2);
  }

  const database = createDatabase({ databaseUrl: process.env.DATABASE_URL });

  try {
    const auditoria = createAuditoriaService({ database });
    const meses = Number(process.env.AUDIT_RETENTION_MONTHS || RETENCAO_MESES);
    const resultado = await auditoria.purgarAntigos({ meses });
    console.log(
      JSON.stringify({ ok: true, retencaoMeses: meses, removidos: resultado.removidos }),
    );
  } finally {
    await database.close();
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, code: err.code || err.name, message: err.message }));
  process.exit(1);
});
