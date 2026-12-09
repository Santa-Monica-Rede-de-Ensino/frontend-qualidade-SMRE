const { AppError } = require('../middleware/errors');
const { maskCpf } = require('../lib/cpf');

const PER_PAGE_PADRAO = 20;
const PER_PAGE_MAX = 100;
const MOTIVOS_EMAIL = ['EMAIL_AUSENTE', 'EMAIL_INVALIDO', 'EMAIL_COMPARTILHADO'];

function inteiroPositivo(value, padrao) {
  const numero = Number.parseInt(value, 10);
  return Number.isInteger(numero) && numero > 0 ? numero : padrao;
}

function createUsuariosService({ database, audit }) {
  function ator(usuario) {
    return usuario && usuario.cpf ? maskCpf(usuario.cpf) : null;
  }

  function mascarado(row) {
    return {
      id: row.id,
      cpf: maskCpf(row.cpf),
      ativo: row.ativo,
      createdAt: row.created_at,
    };
  }

  async function obterLinha(id, { forUpdate = false, transaction } = {}) {
    const [rows] = await database.query(
      `SELECT id, cpf, ativo, created_at FROM usuarios WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
      { bind: [id], transaction },
    );
    if (rows.length === 0) {
      throw new AppError(404, 'USUARIO_NAO_ENCONTRADO', 'Usuario não encontrado.');
    }
    return rows[0];
  }

  async function listar({ page, perPage } = {}) {
    const pagina = inteiroPositivo(page, 1);
    const tamanho = Math.min(inteiroPositivo(perPage, PER_PAGE_PADRAO), PER_PAGE_MAX);

    const [contagem] = await database.query('SELECT count(*)::int AS total FROM usuarios');
    const total = contagem[0].total;

    const [rows] = await database.query(
      `SELECT id, cpf, ativo, created_at
         FROM usuarios
        ORDER BY id DESC
        LIMIT $1 OFFSET $2`,
      { bind: [tamanho, (pagina - 1) * tamanho] },
    );

    return {
      page: pagina,
      perPage: tamanho,
      total,
      usuarios: rows.map(mascarado),
    };
  }

  async function obter({ id } = {}) {
    return mascarado(await obterLinha(id));
  }

  async function bloquear({ id } = {}, usuario) {
    const alvo = await database.transaction(async (transaction) => {
      const linha = await obterLinha(id, { forUpdate: true, transaction });

      await database.query(
        `UPDATE usuarios
            SET ativo = false,
                session_version = session_version + 1,
                updated_at = now()
          WHERE id = $1`,
        { bind: [id], transaction },
      );
      await database.query(
        'UPDATE refresh_tokens SET revoked_at = now() WHERE usuario_id = $1 AND revoked_at IS NULL',
        { bind: [id], transaction },
      );

      await audit.record('usuario_bloqueado', {
        actor: ator(usuario),
        details: { cpf: maskCpf(linha.cpf) },
        transaction,
      });

      return linha;
    });

    return { id: alvo.id, cpf: maskCpf(alvo.cpf), ativo: false };
  }

  async function desbloquear({ id } = {}, usuario) {
    const alvo = await database.transaction(async (transaction) => {
      const linha = await obterLinha(id, { forUpdate: true, transaction });

      await database.query('UPDATE usuarios SET ativo = true, updated_at = now() WHERE id = $1', {
        bind: [id],
        transaction,
      });

      await audit.record('usuario_desbloqueado', {
        actor: ator(usuario),
        details: { cpf: maskCpf(linha.cpf) },
        transaction,
      });

      return linha;
    });

    return { id: alvo.id, cpf: maskCpf(alvo.cpf), ativo: true };
  }

  // Exclusão LGPD: remove Concessões, sessões, vínculos por CPF e a auditoria
  // associada, mantendo o evento mínimo da própria exclusão.
  async function apagar({ id } = {}, usuario) {
    if (usuario && Number(usuario.id) === Number(id)) {
      throw new AppError(400, 'NAO_PODE_APAGAR_SE', 'Não é possível apagar o próprio Usuario.');
    }

    await database.transaction(async (transaction) => {
      const linha = await obterLinha(id, { forUpdate: true, transaction });
      const masked = maskCpf(linha.cpf);

      await database.query('DELETE FROM access_links WHERE cpf = $1', {
        bind: [linha.cpf],
        transaction,
      });
      await database.query('DELETE FROM login_attempts WHERE cpf = $1', {
        bind: [linha.cpf],
        transaction,
      });
      await database.query('DELETE FROM usuarios WHERE id = $1', { bind: [id], transaction });

      await database.query("SET LOCAL portal.audit_lgpd = 'on'", { transaction });
      await database.query('DELETE FROM audit_log WHERE actor = $1', {
        bind: [masked],
        transaction,
      });

      await audit.record('usuario_apagado', {
        actor: ator(usuario),
        details: { cpf: masked },
        transaction,
      });
    });

    return { message: 'Usuario apagado.' };
  }

  async function bloqueiosEmail() {
    const [rows] = await database.query(
      `WITH bloqueios AS (
         SELECT actor,
                details->>'motivo' AS motivo,
                occurred_at,
                row_number() OVER (
                  PARTITION BY actor ORDER BY occurred_at DESC, id DESC
                ) AS ordem
           FROM audit_log
          WHERE event IN ('primeiro_acesso_bloqueado', 'recuperacao_bloqueada')
            AND details->>'motivo' = ANY($1::text[])
       )
       SELECT actor AS cpf, motivo, occurred_at
         FROM bloqueios
        WHERE ordem = 1
        ORDER BY occurred_at DESC`,
      { bind: [MOTIVOS_EMAIL] },
    );

    return {
      bloqueios: rows.map((row) => ({
        cpf: row.cpf,
        motivo: row.motivo,
        ocorridoEm: row.occurred_at,
      })),
    };
  }

  return { listar, obter, bloquear, desbloquear, apagar, bloqueiosEmail };
}

module.exports = { createUsuariosService };
