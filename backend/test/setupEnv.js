const { readTestDatabase } = require('./helpers/testDatabase');

const { databaseUrl } = readTestDatabase();

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = databaseUrl;
process.env.JWT_SECRET = 'segredo-de-teste-nao-usar-em-producao';
process.env.CORS_ORIGINS = 'http://permitido.test,http://outro-permitido.test';
