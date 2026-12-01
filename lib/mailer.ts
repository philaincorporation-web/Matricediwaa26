import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Envoi d'e-mails par SMTP (Nodemailer). Configuration par variables d'environnement :
 * SMTP_HOST, SMTP_PORT (465 = connexion chiffrée directe, sinon STARTTLS), SMTP_USER, SMTP_PASS, MAIL_FROM.
 * Sans configuration, aucun e-mail n'est envoyé : les liens restent à transmettre à la main.
 */
export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

let transporter: Transporter | null = null;

function transport() {
  if (!mailConfigured()) throw new Error("Envoi d'e-mails non configuré.");
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transporter;
}

export type Mail = { to: string; subject: string; text: string; html: string };

export async function sendMail(mail: Mail) {
  const from = process.env.MAIL_FROM || `DIWAA 2026 · Jury <${process.env.SMTP_USER}>`;
  await transport().sendMail({ from, ...mail });
}
