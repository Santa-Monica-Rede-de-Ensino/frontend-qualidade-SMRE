const { AppError } = require('../middleware/errors');

function normalizarNome(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function createReferenciasService({ database, alterdata }) {
  async function sincronizarCargos() {
    const cargos = await alterdata.listarCargos({ incluirInativos: true });
    if (cargos.length === 0) {
      return { total: 0 };
    }

    await database.query(
      `INSERT INTO cargos (idfuncao, cdchamada, nome, ativo)
       SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::boolean[])
       ON CONFLICT (idfuncao) DO UPDATE
         SET cdchamada = EXCLUDED.cdchamada,
             nome = EXCLUDED.nome,
             ativo = EXCLUDED.ativo,
             updated_at = now()`,
      {
        bind: [
          cargos.map((cargo) => cargo.idfuncao),
          cargos.map((cargo) => cargo.cdchamada),
          cargos.map((cargo) => cargo.nome),
          cargos.map((cargo) => cargo.ativo),
        ],
      },
    );

    return { total: cargos.length };
  }

  async function garantirCargos() {
    const [rows] = await database.query('SELECT count(*)::int AS total FROM cargos');
    if (rows[0].total === 0) {
      await sincronizarCargos();
    }
  }

  async function reconciliarNome(departamentoId, transaction) {
    const [origens] = await database.query(
      `SELECT nome_origem FROM departamento_origens
        WHERE departamento_id = $1 AND nome_origem IS NOT NULL`,
      { bind: [departamentoId], transaction },
    );

    const normalizados = new Set(origens.map((origem) => normalizarNome(origem.nome_origem)));

    if (normalizados.size > 1) {
      await database.query(
        'UPDATE departamentos SET revisar = true, updated_at = now() WHERE id = $1',
        { bind: [departamentoId], transaction },
      );
      return;
    }
    if (normalizados.size === 0) {
      return;
    }

    const [atual] = await database.query(
      'SELECT nome_normalizado FROM departamentos WHERE id = $1',
      { bind: [departamentoId], transaction },
    );
    const normalizado = [...normalizados][0];

    if (!atual[0] || atual[0].nome_normalizado === normalizado) {
      return;
    }

    const [conflito] = await database.query(
      'SELECT id FROM departamentos WHERE nome_normalizado = $1 AND id <> $2',
      { bind: [normalizado, departamentoId], transaction },
    );

    if (conflito.length > 0) {
      await database.query(
        'UPDATE departamentos SET revisar = true, updated_at = now() WHERE id = $1',
        { bind: [departamentoId], transaction },
      );
      return;
    }

    const nome = origens[0].nome_origem;
    await database.query(
      `UPDATE departamentos
          SET nome = $1, nome_normalizado = $2, revisar = false, updated_at = now()
        WHERE id = $3`,
      { bind: [nome, normalizado, departamentoId], transaction },
    );
  }

  async function upsertOrigem(origem, transaction) {
    const { iddepartamento, nome, idempresa, ativo } = origem;
    const nomeNormalizado = normalizarNome(nome);

    const [existentes] = await database.query(
      'SELECT departamento_id FROM departamento_origens WHERE iddepartamento = $1',
      { bind: [iddepartamento], transaction },
    );

    let departamentoId;

    if (existentes.length > 0) {
      departamentoId = existentes[0].departamento_id;
      await database.query(
        `UPDATE departamento_origens
            SET nome_origem = $1, idempresa = $2, ativo = $3, updated_at = now()
          WHERE iddepartamento = $4`,
        { bind: [nome, idempresa, ativo, iddepartamento], transaction },
      );
    } else {
      const [porNome] = await database.query(
        'SELECT id FROM departamentos WHERE nome_normalizado = $1',
        { bind: [nomeNormalizado], transaction },
      );

      if (porNome.length > 0) {
        departamentoId = porNome[0].id;
      } else {
        const [criado] = await database.query(
          `INSERT INTO departamentos (nome, nome_normalizado, ativo, revisar)
           VALUES ($1, $2, $3, false)
           ON CONFLICT (nome_normalizado) DO UPDATE SET updated_at = now()
           RETURNING id`,
          { bind: [nome, nomeNormalizado, ativo], transaction },
        );
        departamentoId = criado[0].id;
      }

      await database.query(
        `INSERT INTO departamento_origens
           (iddepartamento, departamento_id, nome_origem, idempresa, ativo)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (iddepartamento) DO UPDATE
           SET departamento_id = EXCLUDED.departamento_id,
               nome_origem = EXCLUDED.nome_origem,
               idempresa = EXCLUDED.idempresa,
               ativo = EXCLUDED.ativo,
               updated_at = now()`,
        { bind: [iddepartamento, departamentoId, nome, idempresa, ativo], transaction },
      );
    }

    await reconciliarNome(departamentoId, transaction);
    return departamentoId;
  }

  async function sincronizarDepartamentos() {
    const origens = await alterdata.listarDepartamentosOrigem();
    if (origens.length === 0) {
      return { total: 0 };
    }

    await database.transaction(async (transaction) => {
      for (const origem of origens) {
        await upsertOrigem(origem, transaction);
      }

      await database.query(
        `UPDATE departamentos d
            SET ativo = EXISTS (
                  SELECT 1 FROM departamento_origens o
                   WHERE o.departamento_id = d.id AND o.ativo
                ),
                updated_at = now()`,
        { transaction },
      );
    });

    return { total: origens.length };
  }

  async function garantirDepartamentos() {
    const [rows] = await database.query('SELECT count(*)::int AS total FROM departamentos');
    if (rows[0].total === 0) {
      await sincronizarDepartamentos();
    }
  }

  async function mapearOrigem(origem) {
    return database.transaction(async (transaction) => {
      const departamentoId = await upsertOrigem(origem, transaction);
      const [rows] = await database.query('SELECT id, nome FROM departamentos WHERE id = $1', {
        bind: [departamentoId],
        transaction,
      });
      return rows[0];
    });
  }

  async function mapearPorNome(nome) {
    const nomeNormalizado = normalizarNome(nome);
    if (!nomeNormalizado) {
      return null;
    }

    return database.transaction(async (transaction) => {
      const [rows] = await database.query(
        'SELECT id, nome FROM departamentos WHERE nome_normalizado = $1',
        { bind: [nomeNormalizado], transaction },
      );
      if (rows.length > 0) {
        return rows[0];
      }

      const [criado] = await database.query(
        `INSERT INTO departamentos (nome, nome_normalizado, ativo, revisar)
         VALUES ($1, $2, true, true)
         ON CONFLICT (nome_normalizado) DO UPDATE SET updated_at = now()
         RETURNING id, nome`,
        { bind: [String(nome).trim(), nomeNormalizado], transaction },
      );
      return criado[0];
    });
  }

  // Garante o departamento canônico do vínculo (e a origem, quando houver id).
  async function mapearVinculo(vinculo) {
    if (!vinculo || !vinculo.departamentoNome) {
      return null;
    }

    if (vinculo.departamentoIdAlterdata) {
      return mapearOrigem({
        iddepartamento: vinculo.departamentoIdAlterdata,
        nome: vinculo.departamentoNome,
        idempresa: vinculo.empresa,
        ativo: true,
      });
    }

    return mapearPorNome(vinculo.departamentoNome);
  }

  async function listarDepartamentos({ incluirInativos = false } = {}) {
    await garantirDepartamentos();
    const [rows] = await database.query(
      `SELECT id, nome, ativo FROM departamentos
        WHERE ($1::boolean OR ativo)
        ORDER BY nome`,
      { bind: [Boolean(incluirInativos)] },
    );
    return { departamentos: rows };
  }

  async function listarCargos({ incluirInativos = false } = {}) {
    await garantirCargos();
    const [rows] = await database.query(
      `SELECT idfuncao AS id, cdchamada AS codigo, nome, ativo
         FROM cargos
        WHERE ($1::boolean OR ativo)
        ORDER BY codigo`,
      { bind: [Boolean(incluirInativos)] },
    );
    return { cargos: rows };
  }

  async function listarFiliais() {
    return { filiais: await alterdata.listarFiliais() };
  }

  async function listarTudo({ incluirInativos = false } = {}) {
    await garantirDepartamentos();
    await garantirCargos();

    const [departamentos] = await database.query(
      `SELECT id, nome, ativo FROM departamentos WHERE ($1::boolean OR ativo) ORDER BY nome`,
      { bind: [Boolean(incluirInativos)] },
    );
    const [cargos] = await database.query(
      `SELECT idfuncao AS id, cdchamada AS codigo, nome, ativo
         FROM cargos WHERE ($1::boolean OR ativo) ORDER BY codigo`,
      { bind: [Boolean(incluirInativos)] },
    );
    const filiais = await alterdata.listarFiliais();

    return { departamentos, cargos, filiais };
  }

  async function obterDepartamento(id) {
    await garantirDepartamentos();

    let [rows] = await database.query('SELECT id, nome, ativo FROM departamentos WHERE id = $1', {
      bind: [id],
    });

    if (rows.length === 0) {
      await sincronizarDepartamentos();
      [rows] = await database.query('SELECT id, nome, ativo FROM departamentos WHERE id = $1', {
        bind: [id],
      });
    }

    if (rows.length === 0) {
      throw new AppError(404, 'DEPARTAMENTO_NAO_ENCONTRADO', 'Departamento não encontrado.');
    }
    return rows[0];
  }

  async function salvarCargo(cargo) {
    await database.query(
      `INSERT INTO cargos (idfuncao, cdchamada, nome, ativo)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (idfuncao) DO UPDATE
         SET cdchamada = EXCLUDED.cdchamada,
             nome = EXCLUDED.nome,
             ativo = EXCLUDED.ativo,
             updated_at = now()`,
      { bind: [cargo.idfuncao, cargo.cdchamada, cargo.nome, cargo.ativo] },
    );
  }

  async function obterCargo(id) {
    await garantirCargos();

    let [rows] = await database.query(
      'SELECT idfuncao AS id, cdchamada AS codigo, nome, ativo FROM cargos WHERE idfuncao = $1',
      { bind: [id] },
    );

    // Fallback sob demanda: cargo criado no Alterdata depois do último sync.
    if (rows.length === 0) {
      const cargo = await alterdata.obterCargoPorId(id);
      if (cargo) {
        await salvarCargo(cargo);
        [rows] = await database.query(
          'SELECT idfuncao AS id, cdchamada AS codigo, nome, ativo FROM cargos WHERE idfuncao = $1',
          { bind: [id] },
        );
      }
    }

    if (rows.length === 0) {
      throw new AppError(404, 'CARGO_NAO_ENCONTRADO', 'Cargo não encontrado.');
    }
    return rows[0];
  }

  async function sincronizarTudo() {
    const cargos = await sincronizarCargos();
    const departamentos = await sincronizarDepartamentos();
    const [rows] = await database.query('SELECT count(*)::int AS total FROM departamentos');

    return {
      cargos: cargos.total,
      origensDepartamento: departamentos.total,
      departamentos: rows[0].total,
    };
  }

  return {
    sincronizarTudo,
    mapearVinculo,
    listarDepartamentos,
    listarCargos,
    listarFiliais,
    listarTudo,
    obterDepartamento,
    obterCargo,
  };
}

module.exports = { createReferenciasService, normalizarNome };
