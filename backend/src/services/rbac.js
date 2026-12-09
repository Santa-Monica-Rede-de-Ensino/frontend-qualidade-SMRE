const { AppError } = require('../middleware/errors');
const { maskCpf } = require('../lib/cpf');
const { CORE_PERMISSIONS } = require('../auth/permissions');

const ADMIN_PAPEL = 'Administrativo';
const NOME_PERMISSAO = /^[a-z][a-z0-9_]*$/;

function normalizarNome(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function ehViolacaoUnica(err) {
  return (
    err &&
    (err.name === 'SequelizeUniqueConstraintError' ||
      (err.parent && err.parent.code === '23505') ||
      err.code === '23505')
  );
}

function createRbacService({ database, audit }) {
  function ator(usuario) {
    return usuario && usuario.cpf ? maskCpf(usuario.cpf) : null;
  }

  async function resolverPermissoes(permissoes, transaction) {
    const nomes = [...new Set((permissoes || []).map(normalizarNome).filter(Boolean))];

    if (nomes.length === 0) {
      return [];
    }

    const [existentes] = await database.query(
      'SELECT id, nome FROM permissoes WHERE nome = ANY($1::text[])',
      { bind: [nomes], transaction },
    );

    const encontrados = new Set(existentes.map((row) => row.nome));
    const faltando = nomes.filter((nome) => !encontrados.has(nome));

    if (faltando.length > 0) {
      throw new AppError(400, 'PERMISSAO_DESCONHECIDA', 'Permissão inexistente.', {
        permissoes: faltando,
      });
    }

    return existentes;
  }

  async function papeisComPermissoes() {
    const [rows] = await database.query(
      `SELECT p.id,
              p.nome,
              p.administrativo,
              COALESCE(
                array_agg(perm.nome ORDER BY perm.nome) FILTER (WHERE perm.nome IS NOT NULL),
                '{}'
              ) AS permissoes
         FROM papeis p
         LEFT JOIN papel_permissoes pp ON pp.papel_id = p.id
         LEFT JOIN permissoes perm ON perm.id = pp.permissao_id
        GROUP BY p.id
        ORDER BY p.nome`,
    );

    return rows;
  }

  async function listarPapeis() {
    return { papeis: await papeisComPermissoes() };
  }

  async function obterPapel(id) {
    const [rows] = await database.query(
      `SELECT p.id,
              p.nome,
              p.administrativo,
              COALESCE(
                array_agg(perm.nome ORDER BY perm.nome) FILTER (WHERE perm.nome IS NOT NULL),
                '{}'
              ) AS permissoes
         FROM papeis p
         LEFT JOIN papel_permissoes pp ON pp.papel_id = p.id
         LEFT JOIN permissoes perm ON perm.id = pp.permissao_id
        WHERE p.id = $1
        GROUP BY p.id`,
      { bind: [id] },
    );

    if (rows.length === 0) {
      throw new AppError(404, 'PAPEL_NAO_ENCONTRADO', 'Papel não encontrado.');
    }

    return rows[0];
  }

  async function criarPapel({ nome, permissoes } = {}, usuario) {
    const nomeLimpo = normalizarNome(nome);
    if (!nomeLimpo) {
      throw new AppError(400, 'NOME_INVALIDO', 'Informe o nome do Papel.');
    }

    const papel = await database.transaction(async (transaction) => {
      let inserido;
      try {
        [inserido] = await database.query(
          'INSERT INTO papeis (nome, administrativo) VALUES ($1, false) RETURNING id',
          { bind: [nomeLimpo], transaction },
        );
      } catch (err) {
        if (ehViolacaoUnica(err)) {
          throw new AppError(409, 'PAPEL_JA_EXISTE', 'Já existe um Papel com esse nome.');
        }
        throw err;
      }

      const papelId = inserido[0].id;
      const permissoesValidas = await resolverPermissoes(permissoes, transaction);

      for (const permissao of permissoesValidas) {
        await database.query(
          'INSERT INTO papel_permissoes (papel_id, permissao_id) VALUES ($1, $2)',
          { bind: [papelId, permissao.id], transaction },
        );
      }

      await audit.record(
        'papel_criado',
        {
          actor: ator(usuario),
          details: {
            papel: nomeLimpo,
            permissoes: permissoesValidas.map((row) => row.nome).sort(),
          },
          transaction,
        },
      );

      return papelId;
    });

    return obterPapel(papel);
  }

  async function atualizarPapel({ id, nome, permissoes } = {}, usuario) {
    const atual = await obterPapel(id);

    if (atual.administrativo) {
      throw new AppError(
        400,
        'PAPEL_ADMINISTRATIVO_PROTEGIDO',
        'O Papel Administrativo não pode ser editado.',
      );
    }

    await database.transaction(async (transaction) => {
      const nomeLimpo = nome === undefined ? undefined : normalizarNome(nome);
      if (nomeLimpo !== undefined) {
        if (!nomeLimpo) {
          throw new AppError(400, 'NOME_INVALIDO', 'Informe o nome do Papel.');
        }
        try {
          await database.query('UPDATE papeis SET nome = $1 WHERE id = $2', {
            bind: [nomeLimpo, id],
            transaction,
          });
        } catch (err) {
          if (ehViolacaoUnica(err)) {
            throw new AppError(409, 'PAPEL_JA_EXISTE', 'Já existe um Papel com esse nome.');
          }
          throw err;
        }
      }

      if (permissoes !== undefined) {
        const permissoesValidas = await resolverPermissoes(permissoes, transaction);
        await database.query('DELETE FROM papel_permissoes WHERE papel_id = $1', {
          bind: [id],
          transaction,
        });
        for (const permissao of permissoesValidas) {
          await database.query(
            'INSERT INTO papel_permissoes (papel_id, permissao_id) VALUES ($1, $2)',
            { bind: [id, permissao.id], transaction },
          );
        }
      }

      await audit.record('papel_atualizado', {
        actor: ator(usuario),
        details: {
          papel: nomeLimpo ?? atual.nome,
          permissoes: permissoes === undefined ? atual.permissoes : permissoes,
        },
        transaction,
      });
    });

    return obterPapel(id);
  }

  async function removerPapel({ id } = {}, usuario) {
    const atual = await obterPapel(id);

    if (atual.administrativo) {
      throw new AppError(
        400,
        'PAPEL_ADMINISTRATIVO_PROTEGIDO',
        'O Papel Administrativo não pode ser removido.',
      );
    }

    await database.transaction(async (transaction) => {
      await database.query('DELETE FROM papeis WHERE id = $1', { bind: [id], transaction });
      await audit.record('papel_removido', {
        actor: ator(usuario),
        details: { papel: atual.nome },
        transaction,
      });
    });
  }

  async function listarPermissoes() {
    const [rows] = await database.query('SELECT id, nome FROM permissoes ORDER BY nome');
    return { permissoes: rows };
  }

  async function obterPermissao(id) {
    const [rows] = await database.query('SELECT id, nome FROM permissoes WHERE id = $1', {
      bind: [id],
    });

    if (rows.length === 0) {
      throw new AppError(404, 'PERMISSAO_NAO_ENCONTRADA', 'Permissão não encontrada.');
    }

    return rows[0];
  }

  async function criarPermissao({ nome } = {}, usuario) {
    const nomeLimpo = normalizarNome(nome);
    if (!NOME_PERMISSAO.test(nomeLimpo)) {
      throw new AppError(
        400,
        'NOME_INVALIDO',
        'Use apenas letras minúsculas, números e _ no nome da Permissão.',
      );
    }

    const permissao = await database.transaction(async (transaction) => {
      let inserida;
      try {
        [inserida] = await database.query(
          'INSERT INTO permissoes (nome) VALUES ($1) RETURNING id, nome',
          { bind: [nomeLimpo], transaction },
        );
      } catch (err) {
        if (ehViolacaoUnica(err)) {
          throw new AppError(409, 'PERMISSAO_JA_EXISTE', 'Já existe essa Permissão.');
        }
        throw err;
      }

      // O Papel Administrativo concentra todas as Permissões.
      await database.query(
        `INSERT INTO papel_permissoes (papel_id, permissao_id)
         SELECT id, $1 FROM papeis WHERE nome = $2
         ON CONFLICT (papel_id, permissao_id) DO NOTHING`,
        { bind: [inserida[0].id, ADMIN_PAPEL], transaction },
      );

      await audit.record('permissao_criada', {
        actor: ator(usuario),
        details: { permissao: nomeLimpo },
        transaction,
      });

      return inserida[0];
    });

    return permissao;
  }

  async function atualizarPermissao({ id, nome } = {}, usuario) {
    const atual = await obterPermissao(id);

    if (CORE_PERMISSIONS.includes(atual.nome)) {
      throw new AppError(
        400,
        'PERMISSAO_PROTEGIDA',
        'As Permissões dos recursos iniciais não podem ser alteradas.',
      );
    }

    const nomeLimpo = normalizarNome(nome);
    if (!NOME_PERMISSAO.test(nomeLimpo)) {
      throw new AppError(
        400,
        'NOME_INVALIDO',
        'Use apenas letras minúsculas, números e _ no nome da Permissão.',
      );
    }

    await database.transaction(async (transaction) => {
      try {
        await database.query('UPDATE permissoes SET nome = $1 WHERE id = $2', {
          bind: [nomeLimpo, id],
          transaction,
        });
      } catch (err) {
        if (ehViolacaoUnica(err)) {
          throw new AppError(409, 'PERMISSAO_JA_EXISTE', 'Já existe essa Permissão.');
        }
        throw err;
      }

      await audit.record('permissao_atualizada', {
        actor: ator(usuario),
        details: { de: atual.nome, para: nomeLimpo },
        transaction,
      });
    });

    return obterPermissao(id);
  }

  async function removerPermissao({ id } = {}, usuario) {
    const atual = await obterPermissao(id);

    if (CORE_PERMISSIONS.includes(atual.nome)) {
      throw new AppError(
        400,
        'PERMISSAO_PROTEGIDA',
        'As Permissões dos recursos iniciais não podem ser removidas.',
      );
    }

    await database.transaction(async (transaction) => {
      await database.query('DELETE FROM permissoes WHERE id = $1', { bind: [id], transaction });
      await audit.record('permissao_removida', {
        actor: ator(usuario),
        details: { permissao: atual.nome },
        transaction,
      });
    });
  }

  return {
    listarPapeis,
    obterPapel,
    criarPapel,
    atualizarPapel,
    removerPapel,
    listarPermissoes,
    obterPermissao,
    criarPermissao,
    atualizarPermissao,
    removerPermissao,
  };
}

module.exports = { createRbacService };
