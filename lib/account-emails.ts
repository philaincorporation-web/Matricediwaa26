/**
 * Textes des e-mails de compte (activation, nouveau mot de passe). Simples, sans image distante,
 * avec une version texte pour les messageries qui n'affichent pas le HTML.
 */
import type { Mail } from "./mailer";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function layout(title: string, paragraphs: string[], link: string, button: string, footer: string) {
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#f6f1e7;font-family:Arial,Helvetica,sans-serif;color:#021f22">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td>
<p style="margin:0 0 4px;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#a6802f;font-weight:bold">DIWAA 2026 · Jury</p>
<h1 style="margin:0 0 16px;font-size:22px">${escape(title)}</h1>
${paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.5">${escape(p)}</p>`).join("")}
<p style="margin:20px 0"><a href="${escape(link)}" style="display:inline-block;background:#021f22;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:bold">${escape(button)}</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#5f6b6c;line-height:1.5">Si le bouton ne marche pas, copiez cette adresse dans votre navigateur :<br><span style="word-break:break-all">${escape(link)}</span></p>
<p style="margin:16px 0 0;font-size:13px;color:#5f6b6c;line-height:1.5">${escape(footer)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

export function passwordResetMail(to: string, name: string, link: string): Mail {
  const intro = `Bonjour ${name},`;
  const body = "Voici le lien pour choisir un nouveau mot de passe sur l'espace du jury DIWAA 2026. Il ne sert qu'une fois et reste valable 24 heures.";
  const footer = "Vous n'avez rien demandé ? Ignorez ce message : votre mot de passe actuel reste valable.";
  return {
    to,
    subject: "Votre nouveau mot de passe · Jury DIWAA 2026",
    text: `${intro}\n\n${body}\n\n${link}\n\n${footer}`,
    html: layout("Nouveau mot de passe", [intro, body], link, "Choisir mon mot de passe", footer),
  };
}

export function activationMail(to: string, name: string, link: string): Mail {
  const intro = `Bonjour ${name},`;
  const body = "Votre accès à l'espace du jury DIWAA 2026 est prêt. Ouvrez ce lien pour choisir votre mot de passe. Il ne sert qu'une fois et reste valable 72 heures.";
  const footer = "Ce message vous est envoyé par l'organisation des DIWAA. En cas de doute, contactez-la directement.";
  return {
    to,
    subject: "Votre accès au jury DIWAA 2026",
    text: `${intro}\n\n${body}\n\n${link}\n\n${footer}`,
    html: layout("Votre accès au jury", [intro, body], link, "Activer mon compte", footer),
  };
}

export function reminderMail(to: string, name: string, missing: number, link: string, closesAt: Date | null): Mail {
  const intro = `Bonjour ${name},`;
  const until = closesAt
    ? ` avant le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" }).format(closesAt)}`
    : " avant la clôture du vote";
  const body = `Il vous reste ${missing} évaluation${missing > 1 ? "s" : ""} à soumettre sur l'espace du jury DIWAA 2026. Merci de les compléter${until} : chaque vote compte pour que les nominées soient classées.`;
  const footer = "Ce rappel vous est envoyé par l'organisation des DIWAA.";
  return {
    to,
    subject: `Rappel : ${missing} évaluation${missing > 1 ? "s" : ""} à soumettre · Jury DIWAA 2026`,
    text: `${intro}\n\n${body}\n\n${link}\n\n${footer}`,
    html: layout("Vos évaluations en attente", [intro, body], link, "Reprendre la notation", footer),
  };
}
