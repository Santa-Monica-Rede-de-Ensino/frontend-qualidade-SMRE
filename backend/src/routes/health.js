const { Router } = require('express');

function healthRouter({ database }) {
  const router = Router();

  router.get('/health', async (req, res) => {
    try {
      await database.query('SELECT 1');
      res.status(200).json({ status: 'ok', database: 'up' });
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', code: 'DATABASE_UNAVAILABLE', message: err.message }));
      res.status(503).json({
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Banco do Portal indisponível.',
          details: [],
        },
      });
    }
  });

  return router;
}

module.exports = { healthRouter };
