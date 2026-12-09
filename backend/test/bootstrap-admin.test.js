const { createApp } = require('../src/app');
const { AppError } = require('../src/middleware/errors');
const { verifyPassword } = require('../src/auth/passwords');
const { maskCpf } = require('../src/lib/cpf');
const { createBootstrapAdminService } = require('../src/services/bootstrapAdmin');
const { createUser } = require('./helpers/createUser');
const { randomCpf } = require('./helpers/randomCpf');

const SENHA = 'senha-de-teste-bem-longa';

describe('bootstrap do primeiro Administrador', () => {
  let app;
  let database;
  let service;

  beforeAll(async () => {
    app = createApp();
    database = app.locals.database;
    service = createBootstrapAdminService({ database });
  });

  afterAll(async () => {
    await database.close();
  });

  async function contar(sql, params = []) {
    const [rows] = await database.query(sql, { bind: params });
    return Number(rows[0].total);
  }

  it('cria Papel Administrativo, Permissões, Usuario e Concessão MANUAL', async () => {
    const cpf = randomCpf();

    const resultado = await service.bootstrapAdmin({ cpf });

    expect(resultado.papel).toBe('Administrativo');
    expect(resultado.usuarioCriado).toBe(true);
    expect(resultado.concessaoCriada).toBe(true);
    expect(Array.isArray(resultado.permissoesNovas)).toBe(true);

    const [papeis] = await database.query(
      "SELECT id, administrativo FROM papeis WHERE nome = 'Administrativo'",
    );
    expect(papeis).toHaveLength(1);
    expect(papeis[0].administrativo).toBe(true);

    const totalPermissoes = await contar(
      `SELECT count(*)::int AS total FROM papel_permissoes WHERE papel_id = $1`,
      [papeis[0].id],
    );
    expect(totalPermissoes).toBe(6);

    const [usuarios] = await database.query('SELECT id, senha_hash FROM usuarios WHERE cpf = $1', {
      bind: [cpf],
    });
    expect(usuarios).toHaveLength(1);
    expect(usuarios[0].senha_hash).toBeNull();

    const [concessoes] = await database.query(
      'SELECT origem, filial FROM concessoes WHERE usuario_id = $1',
      { bind: [usuarios[0].id] },
    );
    expect(concessoes).toEqual([{ origem: 'MANUAL', filial: null }]);

    const [auditoria] = await database.query(
      "SELECT details FROM audit_log WHERE event = 'bootstrap_admin' ORDER BY id DESC LIMIT 1",
    );
    expect(auditoria[0].details.cpf).toBe(maskCpf(cpf));
    expect(auditoria[0].details).not.toHaveProperty('senha');
  });

  it('não duplica nada quando executado de novo para o mesmo CPF', async () => {
    const cpf = randomCpf();
    await service.bootstrapAdmin({ cpf });

    const segunda = await service.bootstrapAdmin({ cpf });

    expect(segunda.usuarioCriado).toBe(false);
    expect(segunda.concessaoCriada).toBe(false);
    expect(segunda.permissoesNovas).toEqual([]);

    expect(await contar("SELECT count(*)::int AS total FROM papeis WHERE nome = 'Administrativo'")).toBe(1);
    expect(
      await contar(
        `SELECT count(*)::int AS total
           FROM papel_permissoes pp
           JOIN papeis p ON p.id = pp.papel_id
          WHERE p.nome = 'Administrativo'`,
      ),
    ).toBe(6);
    expect(
      await contar('SELECT count(*)::int AS total FROM concessoes c JOIN usuarios u ON u.id = c.usuario_id WHERE u.cpf = $1', [cpf]),
    ).toBe(1);
  });

  it('reaproveita Usuario já existente sem apagar a senha', async () => {
    const cpf = randomCpf();
    const usuario = await createUser({ database, cpf, senha: SENHA });

    const resultado = await service.bootstrapAdmin({ cpf });

    expect(resultado.usuarioCriado).toBe(false);
    const [rows] = await database.query('SELECT senha_hash FROM usuarios WHERE id = $1', {
      bind: [usuario.id],
    });
    expect(await verifyPassword(SENHA, rows[0].senha_hash)).toBe(true);
  });

  it('recusa CPF em formato inválido', async () => {
    await expect(service.bootstrapAdmin({ cpf: '123' })).rejects.toBeInstanceOf(AppError);
    await expect(service.bootstrapAdmin({ cpf: '123' })).rejects.toMatchObject({
      code: 'CPF_INVALIDO',
    });
  });
});
