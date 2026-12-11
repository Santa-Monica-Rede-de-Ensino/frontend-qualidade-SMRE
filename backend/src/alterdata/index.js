const { AppError } = require('../middleware/errors');

const CPF_DIGITS = "regexp_replace(nrcpf, '\\D', '', 'g')";

function unavailable() {
  return Promise.reject(
    new AppError(503, 'ALTERDATA_UNAVAILABLE', 'Fonte de dados funcionais indisponível.'),
  );
}

function toIsoDate(value) {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function normalizarNome(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// A view hardcodeia '0001'/'00002'...; as tabelas por Filial são f00001, f00002...
function tabelaFilial(empresa) {
  const digitos = String(empresa || '').replace(/\D/g, '');
  if (!digitos || digitos.length > 5) {
    return null;
  }
  return `f${digitos.padStart(5, '0')}`;
}

function createAlterdataClient({ connectionString }) {
  if (!connectionString) {
    return {
      findColaboradorByCpf: unavailable,
      emailSharedWithOtherCpf: unavailable,
      listarFiliais: unavailable,
      listarCargos: unavailable,
      obterCargoPorId: unavailable,
      listarDepartamentosOrigem: unavailable,
      close: async () => {},
    };
  }

  const { Pool } = require('pg');
  const pool = new Pool({ connectionString, max: 5, application_name: 'portal-colaborador' });

  async function query(sql, params) {
    try {
      const { rows } = await pool.query(sql, params);
      return rows;
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', code: 'ALTERDATA_QUERY_FAILED', message: err.message }));
      throw new AppError(503, 'ALTERDATA_UNAVAILABLE', 'Fonte de dados funcionais indisponível.');
    }
  }

  async function codigosDoVinculo(cpf, empresa, referencia) {
    const tabela = tabelaFilial(empresa);
    if (!tabela) {
      return null;
    }

    const rows = await query(
      `SELECT f.idfuncao,
              f.iddepartamento,
              fb.cdchamada,
              fb.nmfuncao,
              d.nmdepartamento
         FROM wdp.${tabela} f
         LEFT JOIN wdp.funcoesb fb ON fb.idfuncao::text = f.idfuncao::text
         LEFT JOIN wdp.depto d ON d.iddepartamento::text = f.iddepartamento::text
        WHERE regexp_replace(f.nrcpf, '\\D', '', 'g') = $1
          AND f.dtdemissao IS NULL`,
      [cpf],
    );

    if (rows.length === 0) {
      return null;
    }
    if (rows.length === 1) {
      return rows[0];
    }

    const cargo = normalizarNome(referencia.nmfuncao);
    const departamento = normalizarNome(referencia.nmdepartamento);
    return (
      rows.find(
        (row) =>
          normalizarNome(row.nmfuncao) === cargo &&
          normalizarNome(row.nmdepartamento) === departamento,
      ) || rows[0]
    );
  }

  return {
    async findColaboradorByCpf(cpf) {
      const rows = await query(
        `SELECT empresa,
                nomeempresa,
                nmfuncionario,
                usuarioswmail,
                nmdepartamento,
                nmfuncao,
                dtadmissao,
                dtnascimento
           FROM wdp.vw_funcionariossmrede
          WHERE ${CPF_DIGITS} = $1
          ORDER BY empresa`,
        [cpf],
      );

      if (rows.length === 0) {
        return null;
      }

      const primeiroEmail = rows
        .map((row) => (row.usuarioswmail || '').trim())
        .find((email) => email.length > 0);

      const vinculos = [];
      for (const row of rows) {
        const codigos = await codigosDoVinculo(cpf, row.empresa, row);
        vinculos.push({
          empresa: String(row.empresa).trim(),
          nomeFilial: row.nomeempresa,
          cargoNome: row.nmfuncao || (codigos && codigos.nmfuncao) || '',
          cargoId: (codigos && codigos.idfuncao) || null,
          cargoCodigo: (codigos && codigos.cdchamada) || null,
          departamentoNome: row.nmdepartamento || (codigos && codigos.nmdepartamento) || '',
          departamentoIdAlterdata: (codigos && codigos.iddepartamento) || null,
          admissao: toIsoDate(row.dtadmissao),
        });
      }

      return {
        cpf,
        nome: rows[0].nmfuncionario,
        email: primeiroEmail || '',
        // Uso interno (aniversário do dia). Não vai para as respostas da API.
        nascimento: toIsoDate(rows[0].dtnascimento),
        vinculos,
      };
    },

    async emailSharedWithOtherCpf(email, cpf) {
      const rows = await query(
        `SELECT count(DISTINCT ${CPF_DIGITS}) AS total
           FROM wdp.vw_funcionariossmrede
          WHERE lower(trim(usuarioswmail)) = lower(trim($1))
            AND ${CPF_DIGITS} <> $2`,
        [email, cpf],
      );

      return Number(rows[0].total) > 0;
    },

    async listarFiliais() {
      const rows = await query(
        `SELECT DISTINCT empresa, nomeempresa
           FROM wdp.vw_funcionariossmrede
          ORDER BY empresa`,
      );

      return rows.map((row) => ({
        codigo: String(row.empresa).trim(),
        nome: row.nomeempresa,
      }));
    },

    async listarCargos({ incluirInativos = false } = {}) {
      const rows = await query(
        `SELECT idfuncao, cdchamada, nmfuncao, inativo
           FROM wdp.funcoesb
          WHERE ($1::boolean OR inativo IS NOT TRUE)
          ORDER BY cdchamada`,
        [Boolean(incluirInativos)],
      );

      return rows.map((row) => ({
        idfuncao: row.idfuncao,
        cdchamada: row.cdchamada,
        nome: row.nmfuncao,
        ativo: row.inativo !== true,
      }));
    },

    async obterCargoPorId(idfuncao) {
      const rows = await query(
        `SELECT idfuncao, cdchamada, nmfuncao, inativo
           FROM wdp.funcoesb
          WHERE idfuncao = $1`,
        [idfuncao],
      );

      if (rows.length === 0) {
        return null;
      }

      return {
        idfuncao: rows[0].idfuncao,
        cdchamada: rows[0].cdchamada,
        nome: rows[0].nmfuncao,
        ativo: rows[0].inativo !== true,
      };
    },

    async listarDepartamentosOrigem() {
      const rows = await query(
        `SELECT iddepartamento, nmdepartamento, idempresa, data_desativacao
           FROM wdp.depto
          ORDER BY nmdepartamento, idempresa`,
      );

      return rows.map((row) => ({
        iddepartamento: row.iddepartamento,
        nome: row.nmdepartamento,
        idempresa: row.idempresa,
        ativo: row.data_desativacao == null,
      }));
    },

    async close() {
      await pool.end();
    },
  };
}

module.exports = { createAlterdataClient };
