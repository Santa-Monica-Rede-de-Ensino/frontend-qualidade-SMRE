const { hashPassword } = require('../../src/auth/passwords');

async function createUser({ database, cpf, senha = 'senha-de-teste-bem-longa', ativo = true }) {
  const senhaHash = await hashPassword(senha);
  const [rows] = await database.query(
    'INSERT INTO usuarios (cpf, senha_hash, ativo) VALUES ($1, $2, $3) RETURNING id, session_version',
    { bind: [cpf, senhaHash, ativo] },
  );

  return { id: rows[0].id, cpf, senha, sessionVersion: rows[0].session_version };
}

module.exports = { createUser };
