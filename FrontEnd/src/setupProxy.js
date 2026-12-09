const { createProxyMiddleware } = require("http-proxy-middleware");

// A API nova ainda não libera CORS para localhost. Com API_PORTAL_ALVO no .env, o servidor de
// desenvolvimento repassa /api/v1 e o navegador vê tudo como mesma origem (o cookie também).
module.exports = function (app) {
  const alvo = process.env.API_PORTAL_ALVO;
  if (alvo) {
    app.use("/api/v1", createProxyMiddleware({ target: alvo, changeOrigin: true }));
  }
};
