const { AppError } = require('../middleware/errors');
const { maskCpf } = require('../lib/cpf');

function createConcessoesService({ database, audit }) {
  function ator(usuario) {
    return usuario && usuario.cpf ? maskCpf(usuario.cpf) : null;
  }

  async function obterUsuario(usuarioId) {
    const [rows] = await database.query('SELECT id, cpf FROM usuarios WHERE id = $1', {
      bind: [usuarioId],
    });
    if (rows.length === 0) {
      throw new AppError(404, 'USUARIO_NAO_ENCONTRADO', 'Usuario não encontrado.');
    }
    return rows[0];
  }

  async function obterPapel(papelId) {
    const [rows] = await database.query('SELECT id, nome FROM papeis WHERE id = $1', {
      bind: [papelId],
    });
    if (rows.length === 0) {
      throw new AppError(404, 'PAPEL_NAO_ENCONTRADO', 'Papel não encontrado.');
    }
    return rows[0];
  }

  async function listarConcessoes({ usuarioId } = {}) {
    await obterUsuario(usuarioId);

    const [rows] = await database.query(
      `SELECT p.id AS papel_id,
              p.nome AS papel,
              p.administrativo,
              c.origem,
              c.filial
         FROM concessoes c
         JOIN papeis p ON p.id = c.papel_id
        WHERE c.usuario_id = $1
        ORDER BY c.origem, p.nome, c.filial`,
      { bind: [usuarioId] },
    );

    return {
      usuarioId,
      concessoes: rows.map((row) => ({
        papel: { id: row.papel_id, nome: row.papel, administrativo: row.administrativo },
        origem: row.origem,
        filial: row.filial,
      })),
    };
  }

  // Concessão manual é global (filial NULL) e nunca é tocada pelo recálculo.
  async function concederManual({ usuarioId, papelId } = {}, usuario) {
    const alvo = await obterUsuario(usuarioId);
    const papel = await obterPapel(papelId);

    const resultado = await database.transaction(async (transaction) => {
      const [inserida] = await database.query(
        `INSERT INTO concessoes (usuario_id, papel_id, origem, filial)
         VALUES ($1, $2, 'MANUAL', NULL)
         ON CONFLICT (usuario_id, papel_id) WHERE origem = 'MANUAL' DO NOTHING
         RETURNING id`,
        { bind: [usuarioId, papelId], transaction },
      );

      if (inserida.length === 0) {
        throw new AppError(409, 'CONCESSAO_JA_EXISTE', 'O Usuario já possui este Papel manualmente.');
      }

      await audit.record('concessao_manual_criada', {
        actor: ator(usuario),
        details: { cpf: maskCpf(alvo.cpf), papel: papel.nome },
        transaction,
      });

      return { usuarioId, papel, origem: 'MANUAL', filial: null };
    });

    return resultado;
  }

  async function revogarManual({ usuarioId, papelId } = {}, usuario) {
    const alvo = await obterUsuario(usuarioId);
    const papel = await obterPapel(papelId);

    await database.transaction(async (transaction) => {
      const [removida] = await database.query(
        `DELETE FROM concessoes
          WHERE usuario_id = $1 AND papel_id = $2 AND origem = 'MANUAL'
          RETURNING id`,
        { bind: [usuarioId, papelId], transaction },
      );

      if (removida.length === 0) {
        throw new AppError(404, 'CONCESSAO_NAO_ENCONTRADA', 'Concessão manual não encontrada.');
      }

      await audit.record('concessao_manual_removida', {
        actor: ator(usuario),
        details: { cpf: maskCpf(alvo.cpf), papel: papel.nome },
        transaction,
      });
    });

    return { message: 'Concessão manual revogada.' };
  }

  return { listarConcessoes, concederManual, revogarManual };
}

module.exports = { createConcessoesService };
