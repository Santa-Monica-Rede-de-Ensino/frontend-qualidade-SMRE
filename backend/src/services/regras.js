const { AppError } = require('../middleware/errors');
const { maskCpf } = require('../lib/cpf');

function normalizarIds(papeis) {
  if (papeis === undefined) {
    return [];
  }
  if (!Array.isArray(papeis)) {
    throw new AppError(400, 'PAPEIS_INVALIDOS', 'Envie os Papéis como uma lista de ids.');
  }

  const ids = [...new Set(papeis.map((id) => Number(id)))];
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new AppError(400, 'PAPEIS_INVALIDOS', 'Ids de Papel inválidos.');
  }
  return ids;
}

function idDepartamento(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, 'REGRA_INVALIDA', 'Informe um Departamento válido.');
  }
  return id;
}

function idCargo(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!id) {
    throw new AppError(400, 'REGRA_INVALIDA', 'Informe um Cargo válido.');
  }
  return id;
}

function createRegrasService({ database, audit, referencias }) {
  function ator(usuario) {
    return usuario && usuario.cpf ? maskCpf(usuario.cpf) : null;
  }

  async function papeisPorIds(ids) {
    if (ids.length === 0) {
      return [];
    }
    const [rows] = await database.query(
      'SELECT id, nome, administrativo FROM papeis WHERE id = ANY($1::bigint[])',
      { bind: [ids] },
    );
    const porId = new Map(rows.map((row) => [Number(row.id), row]));
    const faltando = ids.filter((id) => !porId.has(id));
    if (faltando.length > 0) {
      throw new AppError(400, 'PAPEL_NAO_ENCONTRADO', 'Papel inexistente.', {
        papeis: faltando,
      });
    }
    if (rows.some((row) => row.administrativo)) {
      throw new AppError(
        400,
        'PAPEL_ADMINISTRATIVO_NAO_PERMITIDO',
        'Regras Funcionais não podem conceder o Papel Administrativo.',
      );
    }
    return ids.map((id) => porId.get(id));
  }

  async function comPapeis(whereSql = '', bind = []) {
    const [regras] = await database.query(
      `SELECT r.id,
              r.departamento_id,
              d.nome AS departamento_nome,
              r.cargo_id,
              c.cdchamada AS cargo_codigo,
              c.nome AS cargo_nome
         FROM regras_funcionais r
         JOIN departamentos d ON d.id = r.departamento_id
         JOIN cargos c ON c.idfuncao = r.cargo_id
         ${whereSql}
        ORDER BY d.nome, c.cdchamada, r.id`,
      { bind },
    );

    if (regras.length === 0) {
      return regras;
    }

    const [vinculos] = await database.query(
      `SELECT rp.regra_id, p.id, p.nome
         FROM regra_papeis rp
         JOIN papeis p ON p.id = rp.papel_id
        WHERE rp.regra_id = ANY($1::bigint[])
        ORDER BY p.nome`,
      { bind: [regras.map((regra) => regra.id)] },
    );

    const porRegra = new Map();
    for (const vinculo of vinculos) {
      const chave = String(vinculo.regra_id);
      if (!porRegra.has(chave)) {
        porRegra.set(chave, []);
      }
      porRegra.get(chave).push({ id: vinculo.id, nome: vinculo.nome });
    }

    return regras.map((regra) => ({
      id: regra.id,
      departamento: { id: regra.departamento_id, nome: regra.departamento_nome },
      cargo: { id: regra.cargo_id, codigo: regra.cargo_codigo, nome: regra.cargo_nome },
      papeis: porRegra.get(String(regra.id)) || [],
    }));
  }

  async function listarRegras() {
    return { regras: await comPapeis() };
  }

  async function obterRegra(id) {
    const regras = await comPapeis('WHERE r.id = $1', [id]);
    if (regras.length === 0) {
      throw new AppError(404, 'REGRA_NAO_ENCONTRADA', 'Regra Funcional não encontrada.');
    }
    return regras[0];
  }

  async function criarRegra({ departamentoId, cargoId, papeis } = {}, usuario) {
    const departamento = await referencias.obterDepartamento(idDepartamento(departamentoId));
    const cargo = await referencias.obterCargo(idCargo(cargoId));
    const papeisValidos = await papeisPorIds(normalizarIds(papeis));

    const id = await database.transaction(async (transaction) => {
      const [inserida] = await database.query(
        `INSERT INTO regras_funcionais (departamento_id, cargo_id)
         VALUES ($1, $2)
         RETURNING id`,
        { bind: [departamento.id, cargo.id], transaction },
      );
      const regraId = inserida[0].id;

      for (const papel of papeisValidos) {
        await database.query(
          'INSERT INTO regra_papeis (regra_id, papel_id) VALUES ($1, $2)',
          { bind: [regraId, papel.id], transaction },
        );
      }

      await audit.record('regra_criada', {
        actor: ator(usuario),
        details: {
          departamento: departamento.nome,
          cargo: `${cargo.codigo} - ${cargo.nome}`,
          papeis: papeisValidos.map((p) => p.nome),
        },
        transaction,
      });

      return regraId;
    });

    return obterRegra(id);
  }

  async function atualizarRegra({ id, departamentoId, cargoId, papeis } = {}, usuario) {
    const atual = await obterRegra(id);
    const departamento = await referencias.obterDepartamento(
      departamentoId === undefined ? atual.departamento.id : idDepartamento(departamentoId),
    );
    const cargo = await referencias.obterCargo(
      cargoId === undefined ? atual.cargo.id : idCargo(cargoId),
    );

    const papeisValidos = papeis === undefined ? null : await papeisPorIds(normalizarIds(papeis));

    await database.transaction(async (transaction) => {
      await database.query(
        `UPDATE regras_funcionais
            SET departamento_id = $1, cargo_id = $2, updated_at = now()
          WHERE id = $3`,
        { bind: [departamento.id, cargo.id, id], transaction },
      );

      if (papeisValidos !== null) {
        await database.query('DELETE FROM regra_papeis WHERE regra_id = $1', {
          bind: [id],
          transaction,
        });
        for (const papel of papeisValidos) {
          await database.query(
            'INSERT INTO regra_papeis (regra_id, papel_id) VALUES ($1, $2)',
            { bind: [id, papel.id], transaction },
          );
        }
      }

      await audit.record('regra_atualizada', {
        actor: ator(usuario),
        details: {
          departamento: departamento.nome,
          cargo: `${cargo.codigo} - ${cargo.nome}`,
          papeis: papeisValidos
            ? papeisValidos.map((p) => p.nome)
            : atual.papeis.map((p) => p.nome),
        },
        transaction,
      });
    });

    return obterRegra(id);
  }

  async function removerRegra({ id } = {}, usuario) {
    const atual = await obterRegra(id);

    await database.transaction(async (transaction) => {
      await database.query('DELETE FROM regras_funcionais WHERE id = $1', {
        bind: [id],
        transaction,
      });
      await audit.record('regra_removida', {
        actor: ator(usuario),
        details: {
          departamento: atual.departamento.nome,
          cargo: `${atual.cargo.codigo} - ${atual.cargo.nome}`,
        },
        transaction,
      });
    });
  }

  async function papeisDesejados(departamentoId, cargoId, transaction) {
    const [rows] = await database.query(
      `SELECT DISTINCT p.id, p.nome
         FROM regras_funcionais r
         JOIN regra_papeis rp ON rp.regra_id = r.id
         JOIN papeis p ON p.id = rp.papel_id
        WHERE r.departamento_id = $1
          AND r.cargo_id = $2
          AND p.administrativo = false`,
      { bind: [departamentoId, cargoId], transaction },
    );
    return rows;
  }

  // Recalcula as Concessões AUTOMATICA do Usuario. Sem filial, percorre todos
  // os Vínculos; com filial, apenas aquele. Concessões MANUAL nunca são tocadas.
  async function recalcular({ usuario, colaborador, filial = null } = {}) {
    const vinculos = (colaborador.vinculos || []).filter((vinculo) => {
      if (filial !== null && filial !== undefined) {
        return String(vinculo.empresa) === String(filial);
      }
      return true;
    });

    let concedidas = 0;
    let revogadas = 0;

    for (const vinculo of vinculos) {
      if (!vinculo.cargoId) {
        continue;
      }

      const departamento = await referencias.mapearVinculo(vinculo);
      if (!departamento) {
        continue;
      }

      await database.transaction(async (transaction) => {
        const desejados = await papeisDesejados(departamento.id, vinculo.cargoId, transaction);

        const [atuais] = await database.query(
          `SELECT c.papel_id, p.nome
             FROM concessoes c
             JOIN papeis p ON p.id = c.papel_id
            WHERE c.usuario_id = $1
              AND c.origem = 'AUTOMATICA'
              AND c.filial = $2`,
          { bind: [usuario.id, String(vinculo.empresa)], transaction },
        );

        const desejadosIds = new Set(desejados.map((papel) => Number(papel.id)));
        const atuaisIds = new Set(atuais.map((papel) => Number(papel.papel_id)));

        for (const papel of desejados) {
          if (atuaisIds.has(Number(papel.id))) {
            continue;
          }
          const [inserida] = await database.query(
            `INSERT INTO concessoes (usuario_id, papel_id, origem, filial)
             VALUES ($1, $2, 'AUTOMATICA', $3)
             ON CONFLICT (usuario_id, papel_id, filial) WHERE origem = 'AUTOMATICA' DO NOTHING
             RETURNING id`,
            { bind: [usuario.id, papel.id, String(vinculo.empresa)], transaction },
          );
          if (inserida.length > 0) {
            concedidas += 1;
            await audit.record('concessao_automatica_criada', {
              actor: ator(usuario),
              filial: String(vinculo.empresa),
              details: { papel: papel.nome },
              transaction,
            });
          }
        }

        for (const papel of atuais) {
          if (desejadosIds.has(Number(papel.papel_id))) {
            continue;
          }
          const [removida] = await database.query(
            `DELETE FROM concessoes
              WHERE usuario_id = $1
                AND papel_id = $2
                AND origem = 'AUTOMATICA'
                AND filial = $3
              RETURNING id`,
            { bind: [usuario.id, papel.papel_id, String(vinculo.empresa)], transaction },
          );
          if (removida.length > 0) {
            revogadas += 1;
            await audit.record('concessao_automatica_removida', {
              actor: ator(usuario),
              filial: String(vinculo.empresa),
              details: { papel: papel.nome },
              transaction,
            });
          }
        }
      });
    }

    return { concedidas, revogadas };
  }

  return {
    listarRegras,
    obterRegra,
    criarRegra,
    atualizarRegra,
    removerRegra,
    recalcular,
  };
}

module.exports = { createRegrasService };
