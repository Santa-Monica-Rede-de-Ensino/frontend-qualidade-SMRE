const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');
const { AppError } = require('../src/middleware/errors');
const { hashPassword } = require('../src/auth/passwords');
const { maskCpf } = require('../src/lib/cpf');
const { randomCpf } = require('./helpers/randomCpf');
const { createFakeAlterdata } = require('./helpers/fakeAlterdata');

const SENHA = 'senha-de-teste-bem-longa';

function refreshCookieFrom(res) {
  const header = res.headers['set-cookie'] || [];
  const line = header.find((value) => value.startsWith('refresh_token='));
  return line ? line.split(';')[0].split('=')[1] : null;
}

function setCookieLine(res) {
  return (res.headers['set-cookie'] || []).find((value) => value.startsWith('refresh_token=')) || '';
}

describe('login, refresh e logout', () => {
  let app;
  let database;
  let audit;
  let alterdata;

  beforeAll(() => {
    alterdata = createFakeAlterdata();
    app = createApp({ alterdata });
    database = app.locals.database;
    audit = app.locals.audit;
  });

  afterAll(async () => {
    await database.close();
  });

  async function criarUsuario({ cpf = randomCpf(), senha = SENHA, ativo = true } = {}) {
    const senhaHash = await hashPassword(senha);
    const [rows] = await database.query(
      'INSERT INTO usuarios (cpf, senha_hash, ativo) VALUES ($1, $2, $3) RETURNING id, session_version',
      { bind: [cpf, senhaHash, ativo] },
    );
    alterdata.setColaborador(cpf, { nome: 'Usuario Teste', email: `${cpf}@exemplo.test` });
    return { cpf, senha, id: rows[0].id, sessionVersion: rows[0].session_version };
  }

  async function login(agent, cpf, senha = SENHA) {
    return agent.post('/api/v1/auth/login').send({ cpf, senha });
  }

  it('autentica e entrega access token curto e refresh em cookie httpOnly', async () => {
    const usuario = await criarUsuario();
    const agent = request.agent(app);

    const res = await login(agent, usuario.cpf);

    expect(res.status).toBe(200);
    expect(res.body.tokenType).toBe('Bearer');
    expect(res.body.expiresIn).toBe(900);
    expect(res.body.refreshToken).toBeUndefined();

    const claims = jwt.decode(res.body.accessToken);
    expect(claims.sub).toBe(String(usuario.id));
    expect(claims.ver).toBe(usuario.sessionVersion);
    expect(claims.exp - claims.iat).toBe(900);

    const cookie = setCookieLine(res);
    expect(cookie).toMatch(/refresh_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/api\/v1/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(res.body)).not.toContain(refreshCookieFrom(res));

    const eventos = await audit.list({ event: 'login_sucesso', limit: 100 });
    expect(eventos.some((evento) => evento.actor === maskCpf(usuario.cpf))).toBe(true);
  });

  it('aceita CPF formatado', async () => {
    const usuario = await criarUsuario();
    const formatado = `${usuario.cpf.slice(0, 3)}.${usuario.cpf.slice(3, 6)}.${usuario.cpf.slice(6, 9)}-${usuario.cpf.slice(9)}`;

    const res = await login(request(app), formatado);

    expect(res.status).toBe(200);
  });

  it('recusa senha errada e CPF desconhecido com a mesma resposta', async () => {
    const usuario = await criarUsuario();

    const senhaErrada = await login(request(app), usuario.cpf, 'senha-errada-qualquer');
    const desconhecido = await login(request(app), randomCpf());

    expect(senhaErrada.status).toBe(401);
    expect(desconhecido.status).toBe(401);
    expect(senhaErrada.body).toEqual(desconhecido.body);
    expect(senhaErrada.body.error.code).toBe('CREDENCIAIS_INVALIDAS');
    expect(refreshCookieFrom(senhaErrada)).toBeNull();

    const eventos = await audit.list({ event: 'login_falha', limit: 100 });
    expect(eventos.some((evento) => evento.actor === maskCpf(usuario.cpf))).toBe(true);
  });

  it('recusa Usuario bloqueado', async () => {
    const usuario = await criarUsuario({ ativo: false });

    const res = await login(request(app), usuario.cpf);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('CREDENCIAIS_INVALIDAS');
    expect(refreshCookieFrom(res)).toBeNull();
  });

  it('bloqueia temporariamente após cinco tentativas erradas', async () => {
    const usuario = await criarUsuario();
    const agent = request.agent(app);

    for (let tentativa = 1; tentativa <= 5; tentativa += 1) {
      const res = await login(agent, usuario.cpf, 'senha-errada-qualquer');
      expect(res.status).toBe(401);
    }

    const bloqueado = await login(agent, usuario.cpf, SENHA);
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.body.error.code).toBe('MUITAS_TENTATIVAS');

    await database.query(
      "UPDATE login_attempts SET occurred_at = now() - interval '1 hour' WHERE cpf = $1",
      { bind: [usuario.cpf] },
    );

    const liberado = await login(agent, usuario.cpf, SENHA);
    expect(liberado.status).toBe(200);
  });

  it('rotaciona o refresh token e recusa o antigo', async () => {
    const usuario = await criarUsuario();
    const agent = request.agent(app);
    const entrada = await login(agent, usuario.cpf);
    const primeiroRefresh = refreshCookieFrom(entrada);

    const renovacao = await agent.post('/api/v1/auth/refresh');
    expect(renovacao.status).toBe(200);
    expect(renovacao.body.accessToken).toBeTruthy();
    const segundoRefresh = refreshCookieFrom(renovacao);
    expect(segundoRefresh).not.toBe(primeiroRefresh);

    const reuso = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `refresh_token=${primeiroRefresh}`);
    expect(reuso.status).toBe(401);
    expect(reuso.body.error.code).toBe('SESSAO_INVALIDA');
  });

  it('recusa refresh sem cookie', async () => {
    const res = await request(app).post('/api/v1/auth/refresh');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSAO_INVALIDA');
  });

  it('encerra a sessão no logout', async () => {
    const usuario = await criarUsuario();
    const agent = request.agent(app);
    await login(agent, usuario.cpf);

    const saida = await agent.post('/api/v1/auth/logout');
    expect(saida.status).toBe(200);
    expect(setCookieLine(saida)).toMatch(/refresh_token=;/);

    const tentativa = await agent.post('/api/v1/auth/refresh');
    expect(tentativa.status).toBe(401);
    expect(tentativa.body.error.code).toBe('SESSAO_INVALIDA');
  });

  it('invalida a sessão quando a versão do Usuario muda', async () => {
    const usuario = await criarUsuario();
    const agent = request.agent(app);
    await login(agent, usuario.cpf);

    await database.query('UPDATE usuarios SET session_version = session_version + 1 WHERE id = $1', {
      bind: [usuario.id],
    });

    const res = await agent.post('/api/v1/auth/refresh');
    expect(res.status).toBe(401);
  });

  it('invalida a sessão quando o Usuario é apagado', async () => {
    const usuario = await criarUsuario();
    const agent = request.agent(app);
    await login(agent, usuario.cpf);

    await database.query('DELETE FROM usuarios WHERE id = $1', { bind: [usuario.id] });

    const res = await agent.post('/api/v1/auth/refresh');
    expect(res.status).toBe(401);
  });

  it('recusa refresh token expirado', async () => {
    const usuario = await criarUsuario();
    const agent = request.agent(app);
    await login(agent, usuario.cpf);

    await database.query(
      "UPDATE refresh_tokens SET expires_at = now() - interval '1 minute' WHERE usuario_id = $1",
      { bind: [usuario.id] },
    );

    const res = await agent.post('/api/v1/auth/refresh');
    expect(res.status).toBe(401);
  });

  it('não registra senha nem token na auditoria', async () => {
    const usuario = await criarUsuario();
    const agent = request.agent(app);
    const res = await login(agent, usuario.cpf);
    const refresh = refreshCookieFrom(res);

    const eventos = await audit.list({ limit: 500 });
    const meus = eventos.filter((evento) => evento.actor === maskCpf(usuario.cpf));
    const serializado = JSON.stringify(meus);

    expect(meus.length).toBeGreaterThan(0);
    expect(serializado).not.toContain(SENHA);
    expect(serializado).not.toContain(refresh);
    expect(serializado).not.toContain(res.body.accessToken);
  });
});
