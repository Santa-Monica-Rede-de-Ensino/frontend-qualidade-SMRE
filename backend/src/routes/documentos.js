const { Router } = require('express');
const multer = require('multer');
const { asyncHandler } = require('../middleware/asyncHandler');
const { requirePermission, requireAdministrativo } = require('../middleware/authorize');
const { AppError } = require('../middleware/errors');
const { MAX_BYTES } = require('../lib/fileTypes');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });

function enviarArquivo(req, res, next) {
  upload.single('arquivo')(req, res, (err) => {
    if (!err) {
      return next();
    }
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError(400, 'ARQUIVO_MUITO_GRANDE', 'O arquivo passa do limite de 20 MB.'));
    }
    return next(new AppError(400, 'UPLOAD_INVALIDO', 'Não foi possível ler o arquivo enviado.'));
  });
}

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(404, 'NAO_ENCONTRADO', 'Recurso não encontrado.');
  }
  return id;
}

function documentosRouter({ documentos, authenticate, database }) {
  const router = Router();
  const guardaDocumentos = [authenticate, requirePermission('documentos', { database })];
  const guardaAdmin = [authenticate, requireAdministrativo({ database })];

  router.get(
    '/documentos',
    guardaDocumentos,
    asyncHandler(async (req, res) => {
      res.status(200).json(await documentos.listar({ usuario: req.usuario }));
    }),
  );

  router.get(
    '/documentos/:id/download',
    guardaDocumentos,
    asyncHandler(async (req, res) => {
      const resultado = await documentos.baixar({
        documentoId: parseId(req.params.id),
        usuario: req.usuario,
      });
      res.setHeader('Content-Type', resultado.contentType);
      res.setHeader('Content-Length', resultado.bytes.length);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${String(resultado.filename).replace(/"/g, '')}"`,
      );
      res.status(200).send(resultado.bytes);
    }),
  );

  router.get(
    '/documentos/:id/versoes',
    guardaAdmin,
    asyncHandler(async (req, res) => {
      res.status(200).json(await documentos.historico({ documentoId: parseId(req.params.id) }));
    }),
  );

  router.post(
    '/documentos',
    guardaAdmin,
    enviarArquivo,
    asyncHandler(async (req, res) => {
      if (!req.file) {
        throw new AppError(400, 'ARQUIVO_OBRIGATORIO', 'Envie o arquivo no campo "arquivo".');
      }
      const body = req.body || {};
      const documento = await documentos.publicar(
        {
          titulo: body.titulo,
          departamentoId: body.departamentoId,
          filial: body.filial,
          arquivo: req.file,
        },
        req.usuario,
      );
      res.status(201).json(documento);
    }),
  );

  router.post(
    '/documentos/:id/versoes',
    guardaAdmin,
    enviarArquivo,
    asyncHandler(async (req, res) => {
      if (!req.file) {
        throw new AppError(400, 'ARQUIVO_OBRIGATORIO', 'Envie o arquivo no campo "arquivo".');
      }
      const documento = await documentos.novaVersao(
        { documentoId: parseId(req.params.id), arquivo: req.file },
        req.usuario,
      );
      res.status(201).json(documento);
    }),
  );

  return router;
}

module.exports = { documentosRouter };
