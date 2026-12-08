import axios from "axios";
import { alignPropType } from "react-bootstrap/esm/types";
import AppRoutes from "../AppRoutes";

export const api = axios.create({
  baseURL: process.env.REACT_APP_BACKEND,
  strictSSL: false,
});

export const apiCEP = axios.create({
  baseURL: "https://viacep.com.br",
});

export const verificaCEP = async (N_cep) => {
  const cepValido = await apiCEP.get(`/ws/${N_cep}/json`);
  return cepValido;
};
export const createSession = async (cpf, chave) => {
  return api.post(
    "/logar",
    { cpf, chave },
    { headers: { "Access-Control-Allow-Origin": true } },
  );
};

export const permite_acesso = async (Npagina, Nunidade) => {
  const resultado = await api.post("/permite_acesso", {
    pagina: Npagina,
    unidade: Nunidade,
  });
  if (resultado.data === true) return true;
  else return false;
};

export const envia_CC = async (n_id) => {
  const resultado = await api.post("/sendCC", { id: n_id });
  return resultado;
};

export const lista_proventos = async (n_cpf) => {
  const resultado = await api.post("/lista_proventos", { cpf: n_cpf });
  return resultado.data;
};

export const busca_foto = async (n_cpf) => {
  const resultado = await api.post("/fotofunc", { cpf: n_cpf });
  return resultado;
};

export const lista_funcionarios = async () => {
  const resultado = await api.post("/lista_funcionarios");
  return resultado.data;
};

export const consulta_funcionario = async (n_cpf) => {
  const resultado = await api.post("/consulta_funcionario", { cpf: n_cpf });
  return resultado.data;
};

export const salva_funcionario = async (n_cpf) => {
  const resultado = await api.post("/salva_funcionario", { cpf: n_cpf });
  return resultado.data;
};

export const lista_matriculas = async (n_cpf) => {
  const resultado = await api.post("/lista_matricula", { cpf: n_cpf });
  return resultado.data;
};

export const adiciona_matricula = async (n_cpf, n_matricula) => {
  const resultado = await api.post("/adiciona_matricula", {
    cpf: n_cpf,
    matricula: n_matricula,
  });
  return resultado.data;
};

export const remove_matricula = async (n_cpf, n_matricula) => {
  const resultado = await api.post("/apaga_matricula", {
    cpf: n_cpf,
    matricula: n_matricula,
  });
  return resultado.data;
};

export const gravar_chave = async (Ntoken, Nchave) => {
  const resultado = await api.post("/grava_chave", {
    token: Ntoken,
    chave: Nchave,
  });
  return resultado;
};

export const validaToken = async (N_token) => {
  const resultado = await api.post("/valida_token", {
    token: N_token,
  });
  return resultado;
};

export const enviar_reset = async (Ncpf) => {
  const resultado = await api.post("/reset_senha", {
    cpf: Ncpf,
  });
};

export const uploadArq = async (Nmes, Nano, Ntipo, Narq) => {
  const restulado = await api.post("/upload_arq", {
    mes_ref: Nmes,
    ano_ref: Nano,
    tipo_doc: Ntipo,
    arquivo: Narq,
  });
};

export const contaDocs = async () => {
  const resultado = await api.get("/proventos_cadastrados");
  return resultado.data;
};

export const listaDocs = async (Nmes, Nano, Ntipo, Nnome) => {
  const resultado = await api.post("/proventos_usuarios", {
    mes_ref: Nmes,
    ano_ref: Nano,
    tipo_doc: Ntipo,
    nome: Nnome,
  });
  return resultado.data;
};
