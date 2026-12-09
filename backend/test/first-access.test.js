const request = require('supertest');
const { createApp } = require('../src/app');
const { AppError } = require('../src/middleware/errors');
const { maskCpf } = require('../src/lib/cpf');
const { verifyPassword } = require('../src/auth/passwords');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createMemoryMailer } = require('./helpers/memoryMailer');

const GENERIC_MESSAGE =
  'Se os dados estiverem corretos, enviaremos um link de acesso ao e-mail cadastrado.';

function randomCpf() {
  return String(10000000000 + Math.floor(Math.random() * 89999999999));
}

function extractToken(link) {
  const match = /[?&]token=([A-Za-z0-9_-]+)/.exec(link);
  return match ? match[1] : null;
}

function emailFor(cpf) {
  return `${cpf}@exemplo.test`;
}

describe('primeiro acesso por link de uso único', () => {
  let app;
  let database;
  let alterdata;
  let mailer;
  let audit;

  beforeAll(() => {
    alterdata = createFakeAlterdata();
    mailer = createMemoryMailer();
    app = createApp({ alterdata, mailer });
    database = app.locals.database;
    audit = app.locals.audit;
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(() => {
    mailer.messages.length = 0;
    alterdata.resetFailure();
    mailer.resetFailure();
  });

  async function bloqueiosDo(cpf) {
    const events = await audit.list({ event: 'primeiro_acesso_bloqueado', limit: 500 });
    return events.filter((event) => event.actor === maskCpf(cpf)).map((event) => event.details.motivo);
  }

  async function solicitar(cpf) {
    return request(app).post('/api/v1/auth/primeiro-acesso').send({ cpf });
  }

  async function definirSenha(token, senha) {
    return request(app).post('/api/v1/auth/primeiro-acesso/senha').send({ token, senha });
  }

  it('envia link, define a senha e cria um único Usuario', async () => {
    const cpf = randomCpf();
    const email = emailFor(cpf);
    alterdata.setColaborador(cpf, { nome: 'Maria Teste', email });

    const pedido = await solicitar(cpf);
    expect(pedido.status).toBe(202);
    expect(pedido.body).toEqual({ message: GENERIC_MESSAGE });
    expect(mailer.messages).toHaveLength(1);
    expect(mailer.messages[0].to).toBe(email);
    expect(mailer.messages[0].nome).toBe('Maria Teste');

    const token = extractToken(mailer.messages[0].link);
    expect(token).toBeTruthy();

    const definicao = await definirSenha(token, 'uma-senha-bem-longa');
    expect(definicao.status).toBe(201);

    const [usuarios] = await database.query('SELECT id, cpf, senha_hash FROM usuarios WHERE cpf = $1', {
      bind: [cpf],
    });
    expect(usuarios).toHaveLength(1);
    expect(usuarios[0].senha_hash).toMatch(/^scrypt\$/);
    expect(await verifyPassword('uma-senha-bem-longa', usuarios[0].senha_hash)).toBe(true);
    expect(await verifyPassword('outra-senha', usuarios[0].senha_hash)).toBe(false);

    const reuso = await definirSenha(token, 'outra-senha-bem-longa');
    expect(reuso.status).toBe(400);
    expect(reuso.body.error.code).toBe('LINK_INVALIDO');
  });

  it('bloqueia e-mail ausente sem enviar link e audita o motivo', async () => {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Sem Email', email: '' });

    const res = await solicitar(cpf);

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
    expect(mailer.messages).toHaveLength(0);
    expect(await bloqueiosDo(cpf)).toContain('EMAIL_AUSENTE');
  });

  it('bloqueia e-mail em formato inválido', async () => {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Email Ruim', email: 'sem-arroba' });

    const res = await solicitar(cpf);

    expect(res.status).toBe(202);
    expect(mailer.messages).toHaveLength(0);
    expect(await bloqueiosDo(cpf)).toContain('EMAIL_INVALIDO');
  });

  it('bloqueia e-mail compartilhado com outro CPF sem expor o e-mail', async () => {
    const cpf = randomCpf();
    const outroCpf = randomCpf();
    const email = 'compartilhado@exemplo.test';
    alterdata.setColaborador(cpf, { nome: 'Um', email });
    alterdata.setColaborador(outroCpf, { nome: 'Dois', email });

    const res = await solicitar(cpf);

    expect(res.status).toBe(202);
    expect(mailer.messages).toHaveLength(0);
    expect(await bloqueiosDo(cpf)).toContain('EMAIL_COMPARTILHADO');

    const events = await audit.list({ limit: 500 });
    const meus = events.filter((event) => event.actor === maskCpf(cpf));
    expect(meus.length).toBeGreaterThan(0);
    expect(JSON.stringify(meus)).not.toContain(email);
  });

  it('aceita CPF com vários vínculos na mesma Filial e o mesmo e-mail', async () => {
    const cpf = randomCpf();
    const email = emailFor(cpf);
    alterdata.setColaborador(cpf, { nome: 'Professor', email });

    const res = await solicitar(cpf);

    expect(res.status).toBe(202);
    expect(mailer.messages).toHaveLength(1);
    expect(mailer.messages[0].to).toBe(email);
  });

  it('responde igual para CPF desconhecido e CPF inválido', async () => {
    const desconhecido = randomCpf();
    const resDesconhecido = await solicitar(desconhecido);
    expect(resDesconhecido.status).toBe(202);
    expect(resDesconhecido.body).toEqual({ message: GENERIC_MESSAGE });
    expect(await bloqueiosDo(desconhecido)).toContain('CPF_NAO_ENCONTRADO');

    const resInvalido = await solicitar('123');
    expect(resInvalido.status).toBe(202);
    expect(resInvalido.body).toEqual({ message: GENERIC_MESSAGE });
    expect(mailer.messages).toHaveLength(0);
  });

  it('recusa senha fraca sem consumir o link', async () => {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Senha Fraca', email: emailFor(cpf) });
    await solicitar(cpf);
    const token = extractToken(mailer.messages[0].link);

    const curta = await definirSenha(token, '123');
    expect(curta.status).toBe(400);
    expect(curta.body.error.code).toBe('SENHA_FRACA');
    expect(curta.body.error.details).toEqual([{ field: 'senha', rule: 'minLength', min: 10 }]);

    const comum = await definirSenha(token, '1234567890');
    expect(comum.status).toBe(400);
    expect(comum.body.error.code).toBe('SENHA_FRACA');

    const valida = await definirSenha(token, 'uma-senha-bem-longa');
    expect(valida.status).toBe(201);
  });

  it('recusa link expirado', async () => {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Expira', email: emailFor(cpf) });
    await solicitar(cpf);
    const token = extractToken(mailer.messages[0].link);

    await database.query(
      "UPDATE access_links SET expires_at = now() - interval '1 second' WHERE cpf = $1",
      { bind: [cpf] },
    );

    const res = await definirSenha(token, 'uma-senha-bem-longa');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('LINK_INVALIDO');
  });

  it('invalida o link anterior quando um novo é pedido', async () => {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Dois Links', email: emailFor(cpf) });

    await solicitar(cpf);
    const primeiro = extractToken(mailer.messages[0].link);
    await solicitar(cpf);
    const segundo = extractToken(mailer.messages[1].link);
    expect(segundo).not.toBe(primeiro);

    const antigo = await definirSenha(primeiro, 'uma-senha-bem-longa');
    expect(antigo.status).toBe(400);

    const atual = await definirSenha(segundo, 'uma-senha-bem-longa');
    expect(atual.status).toBe(201);
  });

  it('não envia novo link para quem já definiu senha', async () => {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Já Cadastrado', email: emailFor(cpf) });
    await solicitar(cpf);
    await definirSenha(extractToken(mailer.messages[0].link), 'uma-senha-bem-longa');

    mailer.messages.length = 0;
    const res = await solicitar(cpf);

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
    expect(mailer.messages).toHaveLength(0);
  });

  it('falha fechado quando o Alterdata está indisponível', async () => {
    const cpf = randomCpf();
    alterdata.failWith(
      new AppError(503, 'ALTERDATA_UNAVAILABLE', 'Fonte de dados funcionais indisponível.'),
    );

    const res = await solicitar(cpf);

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ALTERDATA_UNAVAILABLE');
    expect(mailer.messages).toHaveLength(0);
  });
});
