function createFakeAlterdata() {
  const colaboradores = new Map();
  const sharedEmails = [];
  let cargos = [];
  let departamentos = [];
  let filiais = [];
  let failure = null;

  return {
    setColaborador(cpf, dados) {
      colaboradores.set(cpf, dados);
    },

    removeColaborador(cpf) {
      colaboradores.delete(cpf);
    },

    shareEmail(email, cpf) {
      sharedEmails.push({ email: String(email).trim().toLowerCase(), cpf });
    },

    setCargos(lista) {
      cargos = lista.map((item) => ({
        idfuncao: String(item.idfuncao),
        cdchamada: String(item.cdchamada),
        nome: String(item.nome),
        ativo: item.ativo !== false,
      }));
    },

    setDepartamentosOrigem(lista) {
      departamentos = lista.map((item) => ({
        iddepartamento: String(item.iddepartamento),
        nome: String(item.nome),
        idempresa: String(item.idempresa),
        ativo: item.ativo !== false,
      }));
    },

    setFiliais(lista) {
      filiais = lista.map((item) => ({
        codigo: String(item.codigo),
        nome: String(item.nome),
      }));
    },

    failWith(err) {
      failure = err;
    },

    resetFailure() {
      failure = null;
    },

    async findColaboradorByCpf(cpf) {
      if (failure) {
        throw failure;
      }
      const colaborador = colaboradores.get(cpf);
      return colaborador ? { vinculos: [], ...colaborador } : null;
    },

    async emailSharedWithOtherCpf(email, cpf) {
      if (failure) {
        throw failure;
      }

      const normalized = String(email).trim().toLowerCase();
      const explicit = sharedEmails.some((entry) => entry.email === normalized && entry.cpf !== cpf);
      if (explicit) {
        return true;
      }

      return [...colaboradores.entries()].some(
        ([otherCpf, dados]) =>
          otherCpf !== cpf && String(dados.email || '').trim().toLowerCase() === normalized,
      );
    },

    async listarCargos({ incluirInativos = false } = {}) {
      if (failure) {
        throw failure;
      }
      const lista = incluirInativos ? cargos : cargos.filter((cargo) => cargo.ativo);
      return lista.map((cargo) => ({ ...cargo }));
    },

    async obterCargoPorId(idfuncao) {
      if (failure) {
        throw failure;
      }
      const cargo = cargos.find((item) => item.idfuncao === String(idfuncao));
      return cargo ? { ...cargo } : null;
    },

    async listarDepartamentosOrigem() {
      if (failure) {
        throw failure;
      }
      return departamentos.map((departamento) => ({ ...departamento }));
    },

    async listarFiliais() {
      if (failure) {
        throw failure;
      }
      return filiais.map((filial) => ({ ...filial }));
    },

    async close() {},
  };
}

module.exports = { createFakeAlterdata };
