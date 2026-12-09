const { AppError } = require('../middleware/errors');

const MIN_LENGTH = 10;

// Lista curta de senhas comuns; bloqueio principal é o tamanho mínimo.
const COMMON_PASSWORDS = new Set([
  '123456789',
  '1234567890',
  '0123456789',
  'senha12345',
  'senha123456',
  'password123',
  'password1234',
  'qwertyuiop',
  'qwerty12345',
  'administrador',
  'administrador1',
  'brasil12345',
  'mudar123456',
  'portal12345',
  'colaborador',
  'corporativo',
  'abcd123456',
  'abcdefghij',
  '1111111111',
  '0000000000',
  'aaaaaaaaaa',
  '1q2w3e4r5t',
  '1qaz2wsx3e',
  'zaq12wsxcde',
  'smrede12345',
  'riodejaneiro',
  'flamengo123',
]);

function validatePassword(password) {
  const problems = [];

  if (typeof password !== 'string' || password.length < MIN_LENGTH) {
    problems.push({ field: 'senha', rule: 'minLength', min: MIN_LENGTH });
  }

  if (typeof password === 'string' && COMMON_PASSWORDS.has(password.trim().toLowerCase())) {
    problems.push({ field: 'senha', rule: 'senhaComum' });
  }

  if (problems.length > 0) {
    throw new AppError(400, 'SENHA_FRACA', 'A senha não atende à política mínima.', problems);
  }
}

module.exports = { validatePassword, MIN_LENGTH };
