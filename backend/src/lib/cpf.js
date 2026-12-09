function normalizeCpf(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/\D/g, '');
}

function isValidCpfFormat(cpf) {
  return typeof cpf === 'string' && /^\d{11}$/.test(cpf);
}

function maskCpf(cpf) {
  const digits = normalizeCpf(cpf);
  if (digits.length !== 11) {
    return '***';
  }
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

module.exports = { normalizeCpf, isValidCpfFormat, maskCpf };
