class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function notFound(req, res, next) {
  next(new AppError(404, 'NAO_ENCONTRADO', 'Recurso não encontrado.', [{ path: req.originalUrl }]));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const isBodyParseError = err.type === 'entity.parse.failed';
  const status = isBodyParseError ? 400 : err.status || 500;
  const code = isBodyParseError ? 'INVALID_JSON' : err.code || 'INTERNAL_ERROR';
  const message = status >= 500 ? 'Erro interno do servidor.' : err.message;
  const details = isBodyParseError ? [] : err.details || [];

  if (status >= 500) {
    console.error(JSON.stringify({ level: 'error', code, message: err.message }));
  }

  res.status(status).json({ error: { code, message, details } });
}

module.exports = { AppError, notFound, errorHandler };
