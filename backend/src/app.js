const express = require('express');
const cors = require('cors');
const { readConfig } = require('./config');
const { createDatabase } = require('./db');
const { createAuditLog } = require('./audit');
const { createAlterdataClient } = require('./alterdata');
const { createSmtpMailer } = require('./mailer');
const { createFirstAccessService } = require('./services/firstAccess');
const { createPasswordRecoveryService } = require('./services/passwordRecovery');
const { createAuthService } = require('./services/auth');
const { createColaboradorService } = require('./services/colaborador');
const { createRbacService } = require('./services/rbac');
const { createRegrasService } = require('./services/regras');
const { createReferenciasService } = require('./services/referencias');
const { createConcessoesService } = require('./services/concessoes');
const { createUsuariosService } = require('./services/usuarios');
const { createDocumentosService } = require('./services/documentos');
const { createAuditoriaService } = require('./services/auditoria');
const { createAuthenticate } = require('./middleware/authenticate');
const { errorHandler, notFound } = require('./middleware/errors');
const { healthRouter } = require('./routes/health');
const { authRouter } = require('./routes/auth');
const { colaboradorRouter } = require('./routes/colaborador');
const { rbacRouter } = require('./routes/rbac');
const { regrasRouter } = require('./routes/regras');
const { referenciasRouter } = require('./routes/referencias');
const { usuariosRouter } = require('./routes/usuarios');
const { documentosRouter } = require('./routes/documentos');
const { docsRouter } = require('./routes/docs');
const { auditoriaRouter } = require('./routes/auditoria');

function createApp({
  config = readConfig(),
  database = createDatabase(config),
  alterdata = createAlterdataClient({ connectionString: config.alterdataDatabaseUrl }),
  mailer = createSmtpMailer(config),
  audit = createAuditLog({ database }),
  now,
} = {}) {
  const app = express();
  const referencias = createReferenciasService({ database, alterdata });
  const regras = createRegrasService({ database, audit, referencias });
  const firstAccess = createFirstAccessService({ database, alterdata, mailer, audit, config, now });
  const recovery = createPasswordRecoveryService({ database, alterdata, mailer, audit, config, now });
  const auth = createAuthService({ database, alterdata, regras, audit, config, now });
  const colaborador = createColaboradorService({ database, alterdata, regras, referencias, config });
  const rbac = createRbacService({ database, audit });
  const concessoes = createConcessoesService({ database, audit });
  const usuarios = createUsuariosService({ database, audit });
  const documentos = createDocumentosService({ database, alterdata, referencias, audit });
  const auditoria = createAuditoriaService({ database });
  const authenticate = createAuthenticate({ database, config });

  app.disable('x-powered-by');
  if (config.trustProxy !== false) {
    // Atrás de proxy, sem isso req.ip seria o IP do proxy.
    app.set('trust proxy', config.trustProxy);
  }
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          return callback(null, false);
        }
        return callback(null, config.corsOrigins.includes(origin));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/v1', healthRouter({ database }));
  app.use('/api/v1', authRouter({ firstAccess, recovery, auth, config }));
  app.use('/api/v1', colaboradorRouter({ colaborador, authenticate }));
  app.use('/api/v1', rbacRouter({ rbac, authenticate, database }));
  app.use('/api/v1', regrasRouter({ regras, authenticate, database }));
  app.use('/api/v1', referenciasRouter({ referencias, authenticate, database }));
  app.use('/api/v1', usuariosRouter({ usuarios, concessoes, authenticate, database }));
  app.use('/api/v1', documentosRouter({ documentos, authenticate, database }));
  app.use('/api/v1', docsRouter({ config, audit }));
  app.use('/api/v1', auditoriaRouter({ auditoria, authenticate, database }));

  app.use(notFound);
  app.use(errorHandler);

  app.locals.config = config;
  app.locals.database = database;
  app.locals.alterdata = alterdata;
  app.locals.mailer = mailer;
  app.locals.audit = audit;
  return app;
}

module.exports = { createApp };
