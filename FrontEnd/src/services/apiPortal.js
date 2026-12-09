import axios from "axios";

// Cliente da API nova do Portal (docs em /api/v1/docs). O refresh token viaja em cookie httpOnly,
// por isso withCredentials; o access token (15 min) fica só em memória, nunca em localStorage.
export const apiPortal = axios.create({
  baseURL: process.env.REACT_APP_API_PORTAL || "/api/v1",
  withCredentials: true,
});

let accessToken = null;
let aoPerderSessao = () => {};

export const definirAccessToken = (token) => {
  accessToken = token;
};

export const definirAoPerderSessao = (funcao) => {
  aoPerderSessao = funcao;
};

apiPortal.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

// O refresh rotaciona: duas chamadas ao mesmo tempo gastam o mesmo cookie e a segunda cai com 401.
// Todas as chamadas simultâneas compartilham a mesma promessa.
let renovando = null;

export const renovarSessao = () => {
  if (!renovando) {
    renovando = apiPortal
      .post("/auth/refresh")
      .then(({ data }) => {
        accessToken = data.accessToken;
        return data;
      })
      .finally(() => {
        renovando = null;
      });
  }
  return renovando;
};

// 401 com token vencido: renova uma vez e repete a chamada. Rotas /auth/* ficam de fora para
// um login errado não virar tentativa de renovação.
apiPortal.interceptors.response.use(undefined, async (error) => {
  const { config, response } = error;
  const ehAuth = config?.url?.startsWith("/auth/");
  if (response?.status !== 401 || ehAuth || config._repetida) throw error;

  config._repetida = true;
  try {
    await renovarSessao();
  } catch {
    accessToken = null;
    aoPerderSessao();
    throw error;
  }
  config.headers.Authorization = `Bearer ${accessToken}`;
  return apiPortal(config);
});

export const entrar = (cpf, senha) => apiPortal.post("/auth/login", { cpf, senha });
export const sair = () => apiPortal.post("/auth/logout");
export const pedirPrimeiroAcesso = (cpf) => apiPortal.post("/auth/primeiro-acesso", { cpf });
export const definirSenhaPrimeiroAcesso = (token, senha) =>
  apiPortal.post("/auth/primeiro-acesso/senha", { token, senha });
export const pedirRecuperacao = (cpf) => apiPortal.post("/auth/recuperacao", { cpf });
export const redefinirSenha = (token, senha) =>
  apiPortal.post("/auth/recuperacao/senha", { token, senha });

export const listarVinculos = () => apiPortal.get("/colaborador/vinculos");
export const escolherFilial = (empresa) => apiPortal.post("/colaborador/filial", { empresa });
export const dadosFuncionais = () => apiPortal.get("/colaborador/dados-funcionais");

const MENSAGENS = {
  CREDENCIAIS_INVALIDAS: "CPF ou senha inválidos.",
  MUITAS_TENTATIVAS: "Muitas tentativas. Tente de novo em alguns minutos.",
  ACESSO_ENCERRADO: "Seu acesso foi encerrado. Fale com o RH.",
  LINK_INVALIDO: "Link inválido ou expirado. Peça um novo.",
  SENHA_FRACA: "A senha não atende à política mínima.",
  SENHA_JA_DEFINIDA: "A senha já foi definida. Use \"Esqueci minha senha\".",
  CPF_INVALIDO: "CPF inválido. Confira os 11 números.",
  FILIAL_NAO_VINCULADA: "Você não tem vínculo ativo nessa unidade.",
  ALTERDATA_UNAVAILABLE: "Dados de funcionários indisponíveis agora. Tente em instantes.",
  EMAIL_ENVIO_FALHOU: "Não foi possível enviar o e-mail agora. Tente em instantes.",
};

// Decide pelo `code` do envelope de erro, nunca pelo texto, que pode mudar entre versões da API.
export const codigoDoErro = (error) => error?.response?.data?.error?.code;

export const mensagemDeErro = (error) => {
  if (!error?.response) return "Não foi possível conectar ao servidor. Verifique sua conexão.";
  const codigo = codigoDoErro(error);
  if (MENSAGENS[codigo]) return MENSAGENS[codigo];
  if (error.response.status >= 500) return "Erro no servidor. Tente de novo em instantes.";
  return error.response.data?.error?.message || "Algo deu errado. Tente de novo.";
};

// A spec documenta details como texto, mas a API devolve { field, rule, min }: aceita os dois.
export const detalhesDoErro = (error) => {
  const detalhes = error?.response?.data?.error?.details;
  if (!Array.isArray(detalhes)) return [];
  return detalhes
    .map((d) => {
      if (typeof d === "string") return d;
      if (d?.rule === "minLength") return `Mínimo de ${d.min} caracteres.`;
      return "";
    })
    .filter(Boolean);
};
