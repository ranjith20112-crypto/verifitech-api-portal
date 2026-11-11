import nodemailer from 'nodemailer';

// SMTP settings come from server/.env (or Render → Environment):
// SMTP_HOST, SMTP_PORT, SMTP_SECURE (true for port 465), SMTP_USER, SMTP_PASS, MAIL_FROM
let transport = null;

export function mailConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) || process.env.MAIL_TRANSPORT === 'json';
}
export const mailFrom = () => process.env.MAIL_FROM || process.env.SMTP_USER || '';

function getTransport() {
  if (transport) return transport;
  if (process.env.MAIL_TRANSPORT === 'json') {
    transport = nodemailer.createTransport({ jsonTransport: true }); // test mode: nothing is sent
  } else if (mailConfigured()) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transport;
}

export async function sendMail(msg) {
  const t = getTransport();
  if (!t) throw Object.assign(new Error('Email is not set up. Add SMTP_HOST, SMTP_USER, SMTP_PASS and MAIL_FROM to the server settings.'), { code: 'MAIL_NOT_CONFIGURED' });
  return t.sendMail({ from: mailFrom(), ...msg });
}
