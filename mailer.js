'use strict';

// Notifications e-mail (optionnelles).
// Activées seulement si SMTP_USER et SMTP_PASS sont définis.
// Pour Gmail : SMTP_USER = cabinetbelorateurs@gmail.com et SMTP_PASS = un « mot de passe d'application »
// (Compte Google > Sécurité > Validation en 2 étapes > Mots de passe des applications).

const nodemailer = require('nodemailer');

const NOTIFY_EMAIL = process.env.NOTIFY_EMAIL || 'cabinetbelorateurs@gmail.com';
const SEND_CONFIRMATION = (process.env.SEND_CONFIRMATION || 'true') !== 'false';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');

let transporter = null;
if (process.env.SMTP_USER && process.env.SMTP_PASS) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT) || 465,
    secure: (process.env.SMTP_PORT || '465') === '465',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
  });
  console.log(`[mail] Notifications actives → ${NOTIFY_EMAIL}`);
} else {
  console.log('[mail] SMTP non configuré : pas d’e-mails envoyés (les inscriptions restent enregistrées).');
}

const mailEnabled = () => !!transporter;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FROM = () => `"Cabinet Bel'Orateur" <${process.env.SMTP_USER}>`;

async function sendNotifications(r) {
  if (!transporter) return;
  const lignes = [
    ['Référence', r.ref], ['Nom', `${r.nom} ${r.prenom}`.trim()], ['Sexe', r.sexe], ['Téléphone', r.telephone],
    ['E-mail', r.email], ['Commune / Ville', r.ville], ['Profession', r.profession],
    ['A déjà animé', r.deja_anime + (r.evenement ? ` (${r.evenement})` : '')], ['Source', r.source], ['Observations', r.observations],
  ].filter(([, v]) => v);

  const table = lignes.map(([k, v]) => `<tr><td style="padding:4px 10px;color:#5b6b80">${esc(k)}</td><td style="padding:4px 10px"><b>${esc(v)}</b></td></tr>`).join('');
  const lien = PUBLIC_URL ? `<p><a href="${PUBLIC_URL}/admin">Ouvrir l’espace admin</a> pour contrôler cette inscription.</p>` : '';

  const jobs = [
    transporter.sendMail({
      from: FROM(),
      to: NOTIFY_EMAIL,
      replyTo: r.email,
      subject: `Nouvelle inscription ${r.ref} — ${r.nom} ${r.prenom}`.trim(),
      html: `<h2 style="color:#12408a">Nouvelle inscription à la séance d’information</h2><table>${table}</table>${lien}`,
    }),
  ];

  if (SEND_CONFIRMATION) {
    jobs.push(transporter.sendMail({
      from: FROM(),
      to: r.email,
      replyTo: NOTIFY_EMAIL,
      subject: `Votre inscription est bien reçue (${r.ref}) — Cabinet Bel'Orateur`,
      html: `
        <p>Bonjour ${esc(r.prenom || r.nom)},</p>
        <p>Votre inscription à la <b>séance d’information</b> du Cabinet Bel’Orateur est bien enregistrée.
        Votre référence : <b>${esc(r.ref)}</b>.</p>
        <p><b>Date :</b> 20 décembre 2026<br>
        <b>Heure :</b> 12h30 – 14h30<br>
        <b>Lieu :</b> Espace WORKSPACE, Nyangwe 267, commune de Lingwala<br>
        (Réf. : Saut de Mouton ASSANEF, en diagonale de Kin-Marché)</p>
        <p>Inscription : 0 $ · Frais de participation : 5 $.</p>
        <p>L’équipe vous contactera pour confirmer votre place.<br>
        Contact : +243 813 487 491 · ${esc(NOTIFY_EMAIL)}</p>
        <p>À très bientôt,<br>Cabinet Bel’Orateur</p>`,
    }));
  }
  const out = await Promise.allSettled(jobs);
  out.filter((o) => o.status === 'rejected').forEach((o) => console.error('[mail] échec :', o.reason?.message));
}

module.exports = { sendNotifications, mailEnabled };
