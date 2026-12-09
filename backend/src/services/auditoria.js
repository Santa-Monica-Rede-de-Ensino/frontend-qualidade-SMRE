const { AppError } = require('../middleware/errors');
const { normalizeCpf, maskCpf } = require('../lib/cpf');

const PER_PAGE_PADRAO = 20;
const PER_PAGE_MAX = 100;
const RETENCAO_MESES = 12;

function inteiroPositivo(value, padrao) {
  const numero = Number.parseInt(value, 10);
  return Number.isInteger(numero) && numero > 0 ? numero : padrao;
}

function dataFiltro(value, campo) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const data = new Date(value);
  if (Number.isNaN(data.getTime())) {
    throw new AppError(400, 'FILTRO_INVALIDO', `Data inválida para o filtro "${campo}".`);
  }
  return data;
}

function actorFiltro(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const digitos = normalizeCpf(value);
  return digitos.length === 11 ? maskCpf(digitos) : String(value).trim();
}

function createAuditoriaService({ database }) {
  async function consultar({
    page,
    perPage,
    de,
    ate,
    usuario,
    evento,
    filial,
  } = {}) {
    const pagina = inteiroPositivo(page, 1);
    const tamanho = Math.min(inteiroPositivo(perPage, PER_PAGE_PADRAO), PER_PAGE_MAX);
    const inicio = dataFiltro(de, 'de');
    const fim = dataFiltro(ate, 'ate');
    const actor = actorFiltro(usuario);
    const acao = evento === undefined ? null : String(evento).trim() || null;
    const filialFiltro = filial === undefined ? null : String(filial).trim() || null;

    const condicoes = [];
    const binds = [];

    if (inicio) {
      binds.push(inicio);
      condicoes.push(`occurred_at >= $${binds.length}`);
    }
    if (fim) {
      binds.push(fim);
      condicoes.push(`occurred_at <= $${binds.length}`);
    }
    if (actor) {
      binds.push(actor);
      condicoes.push(`actor = $${binds.length}`);
    }
    if (acao) {
      binds.push(acao);
      condicoes.push(`event = $${binds.length}`);
    }
    if (filialFiltro) {
      binds.push(filialFiltro);
      condicoes.push(`filial = $${binds.length}`);
    }

    const where = condicoes.length > 0 ? `WHERE ${condicoes.join(' AND ')}` : '';

    const [contagem] = await database.query(
      `SELECT count(*)::int AS total FROM audit_log ${where}`,
      { bind: binds },
    );
    const total = contagem[0].total;

    const offset = (pagina - 1) * tamanho;
    const [eventos] = await database.query(
      `SELECT id, occurred_at, event, actor, filial, details
         FROM audit_log
         ${where}
        ORDER BY occurred_at DESC, id DESC
        LIMIT $${binds.length + 1} OFFSET $${binds.length + 2}`,
      { bind: [...binds, tamanho, offset] },
    );

    const eventosMapeados = eventos.map((row) => ({
      id: row.id,
      occurredAt: row.occurred_at,
      event: row.event,
      actor: row.actor,
      filial: row.filial,
      details: row.details,
    }));

    return { page: pagina, perPage: tamanho, total, eventos: eventosMapeados };
  }

  // Descarta eventos além da retenção legal. O DELETE é permitido apenas
  // dentro desta purga explícita (ver trigger de audit_log).
  async function purgarAntigos({ meses = RETENCAO_MESES } = {}) {
    return database.transaction(async (transaction) => {
      await database.query("SET LOCAL portal.audit_retention = 'on'", { transaction });
      const [removidos] = await database.query(
        `DELETE FROM audit_log
          WHERE occurred_at < now() - make_interval(months => $1)
          RETURNING id`,
        { bind: [meses], transaction },
      );
      return { removidos: removidos.length };
    });
  }

  return { consultar, purgarAntigos };
}

module.exports = { createAuditoriaService, RETENCAO_MESES };
