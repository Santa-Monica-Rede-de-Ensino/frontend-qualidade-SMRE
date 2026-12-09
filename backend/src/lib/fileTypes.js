const { AppError } = require('../middleware/errors');

const MAX_BYTES = 20 * 1024 * 1024;

const TIPOS = new Map([
  ['application/pdf', { ext: 'pdf', familia: 'pdf' }],
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    { ext: 'docx', familia: 'zip' },
  ],
  [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    { ext: 'xlsx', familia: 'zip' },
  ],
  ['image/png', { ext: 'png', familia: 'png' }],
  ['image/jpeg', { ext: 'jpeg', familia: 'jpeg' }],
]);

function magicConfere(familia, buffer) {
  if (!buffer || buffer.length < 4) {
    return false;
  }
  switch (familia) {
    case 'pdf':
      return buffer.slice(0, 4).toString('ascii') === '%PDF';
    case 'png':
      return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    case 'jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'zip':
      return buffer[0] === 0x50 && buffer[1] === 0x4b;
    default:
      return false;
  }
}

function validarArquivo({ mimetype, buffer, size } = {}) {
  const tipo = TIPOS.get(mimetype);
  if (!tipo) {
    throw new AppError(
      400,
      'TIPO_NAO_PERMITIDO',
      'Tipo de arquivo não permitido. Use PDF, DOCX, XLSX, PNG ou JPEG.',
    );
  }

  const tamanho = buffer ? buffer.length : size;
  if (!tamanho || tamanho <= 0) {
    throw new AppError(400, 'ARQUIVO_VAZIO', 'Envie um arquivo.');
  }
  if (tamanho > MAX_BYTES) {
    throw new AppError(400, 'ARQUIVO_MUITO_GRANDE', 'O arquivo passa do limite de 20 MB.');
  }
  if (!magicConfere(tipo.familia, buffer)) {
    throw new AppError(
      400,
      'ARQUIVO_INVALIDO',
      'O conteúdo do arquivo não corresponde ao tipo informado.',
    );
  }

  return { contentType: mimetype, ext: tipo.ext };
}

module.exports = { validarArquivo, MAX_BYTES };
