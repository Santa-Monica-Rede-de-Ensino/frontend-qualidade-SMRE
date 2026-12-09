const request = require('supertest');
const { createApp } = require('../src/app');
const { verifyPassword } = require('../src/auth/passwords');
const { maskCpf } = require('../src/lib/cpf');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');
const { createMemoryMailer } = require('./helpers/memoryMailer');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const GENERIC_MESSAGE =
  'Se os dados estiverem corretos, enviaremos um link de acesso ao e-mail cadastrado.';

const SENHA = 'senha-de-teste-bem-longa';
const NOVA_SENHA = 'outra-senha-bem-longa';

function extractToken(link) {
  const match = /[?&]token=([A-Za-z0-9_-]+)/.exec(link);
  return match ? match[1] : null;
}

describe('recuperação de senha', () => {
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

  async function usuarioComEmail({ email } = {}) {
    const cpf = randomCpf();
    const usuario = await createUser({ database, cpf, senha: SENHA });
    alterdata.setColaborador(cpf, { nome: 'Colaborador Teste', email: email ?? `${cpf}@exemplo.test` });
    return usuario;
  }

  async function pedirRecuperacao(cpf) {
    return request(app).post('/api/v1/auth/recuperacao').send({ cpf });
  }

  async function redefinir(token, senha) {
    return request(app).post('/api/v1/auth/recuperacao/senha').send({ token, senha });
  }

  async function motivos(cpf, evento = 'recuperacao_bloqueada') {
    const events = await audit.list({ event: evento, limit: 500 });
    return events.filter((event) => event.actor === maskCpf(cpf)).map((event) => event.details.motivo);
  }

  it('envia link, redefine a senha e troca o hash', async () => {
    const usuario = await usuarioComEmail();

    const pedido = await pedirRecuperacao(usuario.cpf);
    expect(pedido.status).toBe(202);
    expect(pedido.body).toEqual({ message: GENERIC_MESSAGE });
    expect(mailer.messages).toHaveLength(1);
    expect(mailer.messages[0].kind).toBe('RECUPERACAO');
    expect(mailer.messages[0].to).toBe(`${usuario.cpf}@exemplo.test`);

    const token = extractToken(mailer.messages[0].link);
    expect(token).toBeTruthy();

    const reset = await redefinir(token, NOVA_SENHA);
    expect(reset.status).toBe(200);

    const [usuarios] = await database.query('SELECT senha_hash FROM usuarios WHERE id = $1', {
      bind: [usuario.id],
    });
    expect(await verifyPassword(NOVA_SENHA, usuarios[0].senha_hash)).toBe(true);
    expect(await verifyPassword(SENHA, usuarios[0].senha_hash)).toBe(false);

    const loginNovo = await request(app)
      .post('/api/v1/auth/login')
      .send({ cpf: usuario.cpf, senha: NOVA_SENHA });
    expect(loginNovo.status).toBe(200);

    const loginAntigo = await request(app)
      .post('/api/v1/auth/login')
      .send({ cpf: usuario.cpf, senha: SENHA });
    expect(loginAntigo.status).toBe(401);

    expect(await motivos(usuario.cpf, 'recuperacao_solicitada')).toBeDefined();
    const eventos = await audit.list({ event: 'senha_redefinida', limit: 100 });
    expect(eventos.some((evento) => evento.actor === maskCpf(usuario.cpf))).toBe(true);
  });

  it('responde igual para CPF desconhecido, sem enviar e-mail', async () => {
    const cpf = randomCpf();

    const res = await pedirRecuperacao(cpf);

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
    expect(mailer.messages).toHaveLength(0);
    expect(await motivos(cpf)).toContain('CPF_NAO_ENCONTRADO');
  });

  it('não envia link para CPF que nunca concluiu o primeiro acesso', async () => {
    const cpf = randomCpf();
    alterdata.setColaborador(cpf, { nome: 'Sem Cadastro', email: `${cpf}@exemplo.test` });

    const res = await pedirRecuperacao(cpf);

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
    expect(mailer.messages).toHaveLength(0);
    expect(await motivos(cpf, 'recuperacao_ignorada')).toContain('USUARIO_NAO_CADASTRADO');
  });

  it('bloqueia e-mail ausente, inválido ou compartilhado', async () => {
    const semEmail = await usuarioComEmail({ email: '' });
    const emailRuim = await usuarioComEmail({ email: 'sem-arroba' });

    const compartilhado = await usuarioComEmail({ email: 'dividido@exemplo.test' });
    const outroCpf = randomCpf();
    alterdata.setColaborador(outroCpf, { nome: 'Outro', email: 'dividido@exemplo.test' });

    expect((await pedirRecuperacao(semEmail.cpf)).status).toBe(202);
    expect((await pedirRecuperacao(emailRuim.cpf)).status).toBe(202);
    expect((await pedirRecuperacao(compartilhado.cpf)).status).toBe(202);

    expect(mailer.messages).toHaveLength(0);
    expect(await motivos(semEmail.cpf)).toContain('EMAIL_AUSENTE');
    expect(await motivos(emailRuim.cpf)).toContain('EMAIL_INVALIDO');
    expect(await motivos(compartilhado.cpf)).toContain('EMAIL_COMPARTILHADO');
  });

  it('recusa link expirado', async () => {
    const usuario = await usuarioComEmail();
    await pedirRecuperacao(usuario.cpf);
    const token = extractToken(mailer.messages[0].link);

    await database.query(
      "UPDATE access_links SET expires_at = now() - interval '1 second' WHERE cpf = $1",
      { bind: [usuario.cpf] },
    );

    const res = await redefinir(token, NOVA_SENHA);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('LINK_INVALIDO');
  });

  it('recusa reutilização do link', async () => {
    const usuario = await usuarioComEmail();
    await pedirRecuperacao(usuario.cpf);
    const token = extractToken(mailer.messages[0].link);

    expect((await redefinir(token, NOVA_SENHA)).status).toBe(200);

    const reuso = await redefinir(token, 'mais-uma-senha-longa');
    expect(reuso.status).toBe(400);
    expect(reuso.body.error.code).toBe('LINK_INVALIDO');
  });

  it('recusa senha fraca sem consumir o link', async () => {
    const usuario = await usuarioComEmail();
    await pedirRecuperacao(usuario.cpf);
    const token = extractToken(mailer.messages[0].link);

    const fraca = await redefinir(token, '1234567890');
    expect(fraca.status).toBe(400);
    expect(fraca.body.error.code).toBe('SENHA_FRACA');

    const valida = await redefinir(token, NOVA_SENHA);
    expect(valida.status).toBe(200);
  });

  it('não aceita link de primeiro acesso na recuperação', async () => {
    const usuario = await usuarioComEmail();
    const cpfNovo = randomCpf();
    alterdata.setColaborador(cpfNovo, { nome: 'Novo', email: `${cpfNovo}@exemplo.test` });

    await request(app).post('/api/v1/auth/primeiro-acesso').send({ cpf: cpfNovo });
    const tokenPrimeiroAcesso = extractToken(mailer.messages[0].link);

    const res = await redefinir(tokenPrimeiroAcesso, NOVA_SENHA);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('LINK_INVALIDO');

    expect(usuario.cpf).not.toBe(cpfNovo);
  });

  it('derruba as sessões abertas antes da redefinição', async () => {
    const usuario = await usuarioComEmail();
    const agent = request.agent(app);

    const login = await agent
      .post('/api/v1/auth/login')
      .send({ cpf: usuario.cpf, senha: SENHA });
    expect(login.status).toBe(200);

    await pedirRecuperacao(usuario.cpf);
    const token = extractToken(mailer.messages[0].link);
    expect((await redefinir(token, NOVA_SENHA)).status).toBe(200);

    const refresh = await agent.post('/api/v1/auth/refresh');
    expect(refresh.status).toBe(401);
    expect(refresh.body.error.code).toBe('SESSAO_INVALIDA');
  });

  it('não grava senha nem token na auditoria', async () => {
    const usuario = await usuarioComEmail();
    await pedirRecuperacao(usuario.cpf);
    const token = extractToken(mailer.messages[0].link);
    await redefinir(token, NOVA_SENHA);

    const eventos = await audit.list({ limit: 500 });
    const meus = eventos.filter((evento) => evento.actor === maskCpf(usuario.cpf));
    const serializado = JSON.stringify(meus);

    expect(meus.length).toBeGreaterThan(0);
    expect(serializado).not.toContain(NOVA_SENHA);
    expect(serializado).not.toContain(token);
  });
});
