require('dotenv').config();

const REQUIRED = ['DATABASE_URL', 'JWT_SECRET'];

function readConfig(env = process.env) {
  const missing = REQUIRED.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(`Variáveis de ambiente obrigatórias ausentes: ${missing.join(', ')}`);
  }

  const nodeEnv = env.NODE_ENV || 'development';

  return {
    nodeEnv,
    port: Number(env.PORT || 3000),
    databaseUrl: env.DATABASE_URL,
    alterdataDatabaseUrl: env.ALTERDATA_DATABASE_URL || null,
    appBaseUrl: env.APP_BASE_URL || 'http://localhost:5173',
    publicApiUrl: (env.API_PUBLIC_URL || '').replace(/\/+$/, '') || null,
    accessLinkTtlMinutes: Number(env.ACCESS_LINK_TTL_MINUTES || 30),
    jwtSecret: env.JWT_SECRET,
    accessTokenTtlMinutes: Number(env.ACCESS_TOKEN_TTL_MINUTES || 15),
    refreshTokenTtlDays: Number(env.REFRESH_TOKEN_TTL_DAYS || 30),
    loginMaxAttempts: Number(env.LOGIN_MAX_ATTEMPTS || 5),
    loginWindowMinutes: Number(env.LOGIN_WINDOW_MINUTES || 15),
    cookieSecure: nodeEnv === 'production',
    docsEnabled: env.DOCS_ENABLED ? env.DOCS_ENABLED === 'true' : nodeEnv !== 'production',
    docsAccessLog: env.DOCS_ACCESS_LOG ? env.DOCS_ACCESS_LOG === 'true' : true,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    corsOrigins: parseOrigins(env.CORS_ORIGINS),
    smtp: {
      host: env.SMTP_HOST || 'smtp.smrede.rio.br',
      port: Number(env.SMTP_PORT || 8025),
      secure: env.SMTP_SECURE === 'true',
      user: env.SMTP_USER || null,
      password: env.SMTP_PASSWORD || null,
      from: env.SMTP_FROM || 'kyocera@smrede.rio.br',
      // Relay interno pode usar certificado self-signed; desligar só com opt-in explícito.
      tlsRejectUnauthorized: env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false',
    },
  };
}

function parseOrigins(value) {
  return (value || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

// Express aceita true, número de proxies ou lista de sub-redes confiáveis.
function parseTrustProxy(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === 'false' || raw === '0') {
    return false;
  }
  if (raw === 'true') {
    return true;
  }
  if (/^\d+$/.test(raw)) {
    return Number(raw);
  }
  return raw;
}

module.exports = { readConfig, parseOrigins, parseTrustProxy };
