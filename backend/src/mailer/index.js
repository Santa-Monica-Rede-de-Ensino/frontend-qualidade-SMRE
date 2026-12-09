const nodemailer = require('nodemailer');

function createSmtpMailer(config) {
  const smtp = config.smtp;
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
    ...(smtp.tlsRejectUnauthorized === false ? { tls: { rejectUnauthorized: false } } : {}),
  });

  return {
    verify() {
      return transport.verify();
    },

    async sendAccessLink({ to, nome, link, kind = 'PRIMEIRO_ACESSO' }) {
      const recuperacao = kind === 'RECUPERACAO';
      const assunto = recuperacao
        ? 'Portal do Colaborador — redefinição de senha'
        : 'Portal do Colaborador — definição de senha';

      const text = [
        `Olá, ${nome}.`,
        '',
        recuperacao
          ? 'Recebemos um pedido de redefinição da sua senha do Portal do Colaborador.'
          : 'Recebemos um pedido de acesso ao Portal do Colaborador.',
        'Use o link abaixo para definir sua senha:',
        '',
        link,
        '',
        'O link expira em pouco tempo e só pode ser usado uma vez.',
        'Se não foi você, ignore esta mensagem.',
      ].join('\n');

      return transport.sendMail({
        from: smtp.from,
        to,
        subject: assunto,
        text,
      });
    },

    close() {
      transport.close();
    },
  };
}

module.exports = { createSmtpMailer };
