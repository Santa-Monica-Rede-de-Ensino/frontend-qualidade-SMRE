const { readConfig } = require('./config');
const { createApp } = require('./app');

async function main() {
  const config = readConfig();
  const app = createApp({ config });
  const database = app.locals.database;

  const server = app.listen(config.port, () => {
    console.log(JSON.stringify({ level: 'info', message: 'API iniciada', port: config.port }));
  });

  async function shutdown(signal) {
    console.log(JSON.stringify({ level: 'info', message: 'Encerrando', signal }));
    server.close(async () => {
      await database.close();
      await app.locals.alterdata.close();
      app.locals.mailer.close();
      process.exit(0);
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(JSON.stringify({ level: 'fatal', message: err.message }));
  process.exit(1);
});
