const nodemailer = require('nodemailer');
const dotenv = require('dotenv');
dotenv.config();

const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = process.env.SMTP_PORT;
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const NOTIFY_FROM = process.env.NOTIFY_FROM;
const NOTIFY_TO = process.env.NOTIFY_TO;

let transporter;
if (SMTP_HOST) {
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT || 587,
    secure: SMTP_PORT == 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });
}

async function sendEmail(subject, html, to) {
  if (!transporter) {
    console.warn('No SMTP configured, skipping email');
    return;
  }
  const info = await transporter.sendMail({
    from: NOTIFY_FROM,
    to: to || NOTIFY_TO,
    subject,
    html,
  });
  return info;
}

module.exports = { sendEmail };
