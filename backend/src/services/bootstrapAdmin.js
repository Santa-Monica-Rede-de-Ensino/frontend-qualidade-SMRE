const { AppError } = require('../middleware/errors');
const { normalizeCpf, isValidCpfFormat, maskCpf } = require('../lib/cpf');
const { CORE_PERMISSIONS } = require('../auth/permissions');

const ADMIN_PAPEL = 'Administrativo';

// As seis Permissões do Papel Administrativo, uma por recurso do Portal.
const ADMIN_PERMISSOES = CORE_PERMISSIONS;

function createBootstrapAdminService({ database }) {
  async function bootstrapAdmin({ cpf: rawCpf, actor = 'bootstrap' } = {}) {
    const cpf = normalizeCpf(rawCpf);
    if (!isValidCpfFormat(cpf)) {
      throw new AppError(400, 'CPF_INVALIDO', 'Informe um CPF com 11 dígitos.');
    }

    return database.transaction(async (transaction) => {
      const [permissoes] = await database.query(
        `INSERT INTO permissoes (nome)
         SELECT unnest($1::text[])
         ON CONFLICT (nome) DO NOTHING
         RETURNING nome`,
        { bind: [ADMIN_PERMISSOES], transaction },
      );

      const [papeis] = await database.query(
        `INSERT INTO papeis (nome, administrativo)
         VALUES ($1, true)
         ON CONFLICT (nome) DO UPDATE SET administrativo = true
         RETURNING id, (xmax = 0) AS criado`,
        { bind: [ADMIN_PAPEL], transaction },
      );
      const papelId = papeis[0].id;
      const papelCriado = papeis[0].criado;

      const [vinculos] = await database.query(
        `INSERT INTO papel_permissoes (papel_id, permissao_id)
         SELECT $1, id FROM permissoes WHERE nome = ANY($2::text[])
         ON CONFLICT (papel_id, permissao_id) DO NOTHING
         RETURNING permissao_id`,
        { bind: [papelId, ADMIN_PERMISSOES], transaction },
      );

      const [novoUsuario] = await database.query(
        `INSERT INTO usuarios (cpf)
         VALUES ($1)
         ON CONFLICT (cpf) DO NOTHING
         RETURNING id`,
        { bind: [cpf], transaction },
      );
      let usuarioId;
      let usuarioCriado = false;
      if (novoUsuario.length > 0) {
        usuarioId = novoUsuario[0].id;
        usuarioCriado = true;
      } else {
        const [existente] = await database.query('SELECT id FROM usuarios WHERE cpf = $1', {
          bind: [cpf],
          transaction,
        });
        usuarioId = existente[0].id;
      }

      const [concessoes] = await database.query(
        `INSERT INTO concessoes (usuario_id, papel_id, origem, filial)
         VALUES ($1, $2, 'MANUAL', NULL)
         ON CONFLICT (usuario_id, papel_id) WHERE origem = 'MANUAL' DO NOTHING
         RETURNING id`,
        { bind: [usuarioId, papelId], transaction },
      );
      const concessaoCriada = concessoes.length > 0;

      await database.query(
        `INSERT INTO audit_log (event, actor, details)
         VALUES ('bootstrap_admin', $1, $2)`,
        {
          bind: [
            actor,
            {
              cpf: maskCpf(cpf),
              papel: ADMIN_PAPEL,
              usuario_criado: usuarioCriado,
              papel_criado: papelCriado,
              permissoes_novas: permissoes.map((row) => row.nome),
              papel_permissoes_novas: vinculos.length,
              concessao_criada: concessaoCriada,
            },
          ],
          transaction,
        },
      );

      return {
        cpf: maskCpf(cpf),
        papel: ADMIN_PAPEL,
        usuarioCriado,
        papelCriado,
        permissoesNovas: permissoes.map((row) => row.nome),
        concessaoCriada,
      };
    });
  }

  return { bootstrapAdmin };
}

module.exports = { createBootstrapAdminService, ADMIN_PAPEL, ADMIN_PERMISSOES };
