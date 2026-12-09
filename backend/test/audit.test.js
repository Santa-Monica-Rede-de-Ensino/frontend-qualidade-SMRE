const { createApp } = require('../src/app');
const { createAuditLog } = require('../src/audit');

describe('registro de auditoria', () => {
  let app;
  let database;
  let audit;

  beforeAll(() => {
    app = createApp();
    database = app.locals.database;
    audit = createAuditLog({ database });
  });

  afterAll(async () => {
    await database.close();
  });

  it('grava e lê um evento', async () => {
    const created = await audit.record('login_sucesso', {
      actor: '***.123.456-**',
      filial: '0001',
      details: { canal: 'web' },
    });

    expect(created.id).toBeDefined();
    expect(created.occurred_at).toBeInstanceOf(Date);

    const events = await audit.list({ event: 'login_sucesso' });
    const found = events.find((row) => row.id === created.id);

    expect(found).toBeDefined();
    expect(found.filial).toBe('0001');
    expect(found.details).toEqual({ canal: 'web' });
  });

  it('não permite alterar um evento', async () => {
    const events = await audit.list({ event: 'login_sucesso' });

    await expect(
      database.query('UPDATE audit_log SET event = $1 WHERE id = $2', {
        bind: ['adulterado', events[0].id],
      }),
    ).rejects.toThrow(/append-only/);
  });

  it('não permite apagar um evento', async () => {
    const events = await audit.list({ event: 'login_sucesso' });

    await expect(
      database.query('DELETE FROM audit_log WHERE id = $1', { bind: [events[0].id] }),
    ).rejects.toThrow(/append-only/);
  });
});
