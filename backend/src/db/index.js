const { Sequelize } = require('sequelize');
const { readConfig } = require('../config');

function createDatabase(config = readConfig()) {
  return new Sequelize(config.databaseUrl, {
    dialect: 'postgres',
    logging: false,
    pool: { max: 5, min: 0, idle: 10000 },
  });
}

module.exports = { createDatabase };
