'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const db = require('./db');
const { sendNotifications, mailEnabled } = require('./mailer');

// ---------- Configuration ----------
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_HOURS = Number(process.env.SESSION_HOURS) || 12;
const COOKIE = 'bo_admin';

if (!ADMIN_PASSWORD) {
  console.warn('[!] ADMIN_PASSWORD non défini : l’espace admin est désactivé tant qu’il n’est pas configuré.');
} else if (ADMIN_PASSWORD.length < 10) {
  console.warn('[!] ADMIN_PASSWORD est court (moins de 10 caractères). Choisissez un mot de passe plus long.');
}
if (!process.env.SESSION_SECRET) {
  console.warn('[i] SESSION_SECRET non défini : un secret temporaire est utilisé. Sur Vercel (plusieurs instances), définissez-le absolument.');
}

// Création des tables au premier appel (une seule fois par instance).
const initDb = () => db.init().then(() => console.log(`[db] ${db.engine} prête`));
let ready = initDb();
ready.catch(() => {}); // évite un arrêt du processus ; l'erreur est gérée à la requête
// Si l'initialisation échoue (base absente ou injoignable), elle est retentée à la requête suivante.
const ensureReady = () => ready.catch((e) => {
  console.error('[db] initialisation impossible :', e.message);
  ready = initDb();
  return ready;
});

// ---------- Validation ----------
const STATUTS = ['en_attente', 'confirme', 'refuse'];
const SEXES = ['', 'Homme', 'Femme'];
const SOURCES = ['', 'Affiche', 'WhatsApp', 'Facebook', 'Instagram', 'Bouche-à-oreille', 'Autre'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function clean(v, max = 200) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// Normalise un numéro RDC : 0990530518 / +243 990 530 518 / 243990530518 -> 243990530518
function normTel(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('0')) d = '243' + d.slice(1);
  if (d.length === 9) d = '243' + d;
  return d;
}

function validate(body, { partial = false } = {}) {
  const r = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const pick = (k, max) => { if (!partial || has(k)) r[k] = clean(body[k], max); };

  pick('nom', 120); pick('prenom', 120); pick('sexe', 10); pick('telephone', 30);
  pick('email', 160); pick('ville', 120); pick('profession', 160); pick('deja_anime', 3);
  pick('evenement', 200); pick('source', 40); pick('observations', 1000);

  if (r.email !== undefined) r.email = r.email.toLowerCase();
  if (r.sexe !== undefined && !SEXES.includes(r.sexe)) return { error: 'Sexe invalide.' };
  if (r.source !== undefined && !SOURCES.includes(r.source)) r.source = 'Autre';
  if (r.deja_anime !== undefined) r.deja_anime = r.deja_anime === 'Oui' ? 'Oui' : 'Non';
  if (r.deja_anime === 'Non') r.evenement = '';

  if (!partial || has('nom')) if (!r.nom || r.nom.length < 2) return { error: 'Le nom est obligatoire.' };
  if (!partial || has('email')) if (!EMAIL_RE.test(r.email || '')) return { error: 'Adresse e-mail invalide.' };
  if (!partial || has('telephone')) {
    const n = normTel(r.telephone);
    if (n.length < 9 || n.length > 15) return { error: 'Numéro de téléphone invalide.' };
    r.tel_norm = n;
  }
  return { data: r };
}

async function findDuplicate(email, telNorm, excludeId = 0) {
  const rows = await db.all(
    'SELECT id, email, tel_norm FROM inscrits WHERE id != $1 AND (lower(email) = $2 OR tel_norm = $3) LIMIT 1',
    [excludeId, email || '', telNorm || '']
  );
  return rows[0];
}

const isUniqueError = (e) => e && (e.code === '23505' || /UNIQUE constraint/i.test(e.message || ''));
const ref = (id) => 'BO-' + String(id).padStart(4, '0');
const now = () => new Date().toISOString();

function rowOut(x) {
  return { ...x, ref: ref(x.id), mail_controle: !!x.mail_controle, present: !!x.present, paye: !!x.paye };
}

// Relaie les erreurs des routes async vers le gestionnaire d'erreurs d'Express 4.
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Limitation simple des requêtes (anti-spam, par instance) ----------
function rateLimiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const k = req.ip;
    const t = Date.now();
    if (hits.size > 5000) hits.clear();
    let x = hits.get(k);
    if (!x || x.reset < t) { x = { n: 0, reset: t + windowMs }; hits.set(k, x); }
    if (++x.n > max) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
    next();
  };
}

// ---------- Session admin (cookie signé, sans dépendance) ----------
function sign(v) { return crypto.createHmac('sha256', SESSION_SECRET).update(v).digest('base64url'); }
function makeToken() { const exp = String(Date.now() + SESSION_HOURS * 3600e3); return exp + '.' + sign('admin|' + exp); }
function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
function isAdmin(req) {
  const tok = readCookie(req, COOKIE);
  const [exp, sig] = tok.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const a = Buffer.from(sig), b = Buffer.from(sign('admin|' + exp));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(401).json({ error: 'Session expirée. Reconnectez-vous.' });
  next();
}
function passwordOk(p) {
  if (!ADMIN_PASSWORD) return false;
  const a = crypto.createHash('sha256').update(String(p || '')).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---------- Application ----------
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '50kb' }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
  });
  next();
});

// Toutes les écritures API exigent du JSON (bloque les formulaires d'autres sites).
app.use('/api', (req, res, next) => {
  if (['POST', 'PATCH', 'PUT'].includes(req.method) && !req.is('application/json')) {
    return res.status(415).json({ error: 'Format non supporté.' });
  }
  next();
});

app.get('/health', (req, res) => res.json({ ok: true }));

// Attend que la base soit prête avant toute route qui la touche.
app.use('/api', h(async (req, res, next) => { await ensureReady(); next(); }));

const INSERT = `INSERT INTO inscrits
  (nom, prenom, sexe, telephone, tel_norm, email, ville, profession, deja_anime, evenement, source, observations, origine, created_at, updated_at)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`;

// --- Public : inscription ---
app.post('/api/inscriptions', rateLimiter(40, 10 * 60e3), h(async (req, res) => {
  if (clean(req.body.website)) return res.json({ ok: true, ref: 'BO-0000' }); // pot de miel anti-robot
  const { data, error } = validate(req.body);
  if (error) return res.status(400).json({ error });

  if (await findDuplicate(data.email, data.tel_norm)) {
    return res.status(409).json({ error: 'Vous êtes déjà inscrit(e) avec cet e-mail ou ce numéro. Contactez le cabinet pour toute modification.' });
  }
  const t = now();
  let row;
  try {
    [row] = await db.all(INSERT, [data.nom, data.prenom, data.sexe, data.telephone, data.tel_norm, data.email,
      data.ville, data.profession, data.deja_anime, data.evenement, data.source, data.observations, 'formulaire', t, t]);
  } catch (e) {
    if (isUniqueError(e)) return res.status(409).json({ error: 'Vous êtes déjà inscrit(e) avec cet e-mail ou ce numéro.' });
    throw e;
  }
  row = rowOut(row);
  // Attendu (et non lancé en arrière-plan) : sur Vercel, la fonction peut être figée après la réponse.
  await sendNotifications(row).catch((e) => console.error('[mail]', e.message));
  res.status(201).json({ ok: true, ref: row.ref });
}));

// --- Admin : authentification ---
app.post('/api/admin/login', rateLimiter(10, 15 * 60e3), (req, res) => {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Espace admin non configuré (ADMIN_PASSWORD manquant sur le serveur).' });
  if (!passwordOk(req.body.password)) return res.status(401).json({ error: 'Mot de passe incorrect.' });
  const secure = req.secure ? '; Secure' : '';
  res.set('Set-Cookie', `${COOKIE}=${encodeURIComponent(makeToken())}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_HOURS * 3600}${secure}`);
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => {
  res.set('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  res.json({ ok: true });
});
app.get('/api/admin/me', (req, res) => res.json({ admin: isAdmin(req), mail: mailEnabled() }));

// --- Admin : gestion des inscrits ---
app.get('/api/admin/inscriptions', requireAdmin, h(async (req, res) => {
  const rows = (await db.all('SELECT * FROM inscrits ORDER BY id DESC')).map(rowOut);
  res.json({ inscrits: rows });
}));

app.post('/api/admin/inscriptions', requireAdmin, h(async (req, res) => {
  const { data, error } = validate(req.body);
  if (error) return res.status(400).json({ error });
  if (await findDuplicate(data.email, data.tel_norm)) return res.status(409).json({ error: 'Doublon : cet e-mail ou ce téléphone existe déjà.' });
  const t = now();
  let row;
  try {
    [row] = await db.all(INSERT, [data.nom, data.prenom, data.sexe, data.telephone, data.tel_norm, data.email,
      data.ville, data.profession, data.deja_anime, data.evenement, data.source, data.observations, 'admin', t, t]);
  } catch (e) {
    if (isUniqueError(e)) return res.status(409).json({ error: 'Doublon : cet e-mail ou ce téléphone existe déjà.' });
    throw e;
  }
  res.status(201).json({ inscrit: rowOut(row) });
}));

app.patch('/api/admin/inscriptions/:id', requireAdmin, h(async (req, res) => {
  const id = Number(req.params.id);
  const [cur] = await db.all('SELECT * FROM inscrits WHERE id = $1', [id]);
  if (!cur) return res.status(404).json({ error: 'Inscrit introuvable.' });

  const { data, error } = validate(req.body, { partial: true });
  if (error) return res.status(400).json({ error });

  if ('statut' in req.body) {
    if (!STATUTS.includes(req.body.statut)) return res.status(400).json({ error: 'Statut invalide.' });
    data.statut = req.body.statut;
  }
  for (const k of ['mail_controle', 'present', 'paye']) if (k in req.body) data[k] = req.body[k] ? 1 : 0;
  if ('note_admin' in req.body) data.note_admin = clean(req.body.note_admin, 1000);

  if (data.email || data.tel_norm) {
    if (await findDuplicate(data.email || cur.email, data.tel_norm || cur.tel_norm, id)) {
      return res.status(409).json({ error: 'Doublon : cet e-mail ou ce téléphone appartient à un autre inscrit.' });
    }
  }
  const cols = Object.keys(data);
  if (!cols.length) return res.json({ inscrit: rowOut(cur) });
  cols.push('updated_at');
  data.updated_at = now();
  const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
  let row;
  try {
    [row] = await db.all(`UPDATE inscrits SET ${sets} WHERE id = $${cols.length + 1} RETURNING *`, [...cols.map((c) => data[c]), id]);
  } catch (e) {
    if (isUniqueError(e)) return res.status(409).json({ error: 'Doublon : cet e-mail ou ce téléphone appartient à un autre inscrit.' });
    throw e;
  }
  res.json({ inscrit: rowOut(row) });
}));

app.delete('/api/admin/inscriptions/:id', requireAdmin, h(async (req, res) => {
  const info = await db.exec('DELETE FROM inscrits WHERE id = $1', [Number(req.params.id)]);
  if (!info.changes) return res.status(404).json({ error: 'Inscrit introuvable.' });
  res.json({ ok: true });
}));

app.get('/api/admin/export.csv', requireAdmin, h(async (req, res) => {
  const labels = { en_attente: 'En attente', confirme: 'Confirmé', refuse: 'Refusé' };
  const H = ['Réf', 'Nom', 'Prénom', 'Sexe', 'Téléphone', 'E-mail', 'Commune / Ville', 'Profession', 'A déjà animé',
    'Événement animé', 'Source', 'Observations', 'Statut', 'Mail contrôlé', 'Frais payés', 'Présent', 'Note admin', 'Origine', 'Date inscription'];
  const rows = (await db.all('SELECT * FROM inscrits ORDER BY id ASC')).map((x) => [
    ref(x.id), x.nom, x.prenom, x.sexe, x.telephone, x.email, x.ville, x.profession, x.deja_anime, x.evenement,
    x.source, x.observations, labels[x.statut] || x.statut, x.mail_controle ? 'Oui' : 'Non', x.paye ? 'Oui' : 'Non',
    x.present ? 'Oui' : 'Non', x.note_admin, x.origine, new Date(x.created_at).toLocaleString('fr-FR', { timeZone: 'Africa/Kinshasa' }),
  ]);
  // Neutralise les formules (=, +, -, @) pour éviter l'injection dans Excel.
  const cell = (c) => {
    let s = String(c ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const csv = '﻿' + [H, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
  const stamp = new Date().toISOString().slice(0, 10);
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="inscrits-belorateur-${stamp}.csv"`,
  });
  res.send(csv);
}));

// --- Pages ---
// Sur Vercel, public/** est servi par le CDN ; ces routes servent le même contenu en secours.
const PUBLIC = path.join(__dirname, 'public');
app.use(express.static(PUBLIC, { extensions: ['html'], maxAge: '1h' }));
app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(PUBLIC, 'admin', 'index.html')));
app.use('/api', (req, res) => res.status(404).json({ error: 'Route inconnue.' }));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC, 'index.html')));
app.use((err, req, res, next) => {
  console.error(err);
  if (/DATABASE_URL|ECONNREFUSED|ENOTFOUND|password authentication|does not exist/i.test(err.message || '')) {
    return res.status(503).json({ error: 'Base de données indisponible. Vérifiez la configuration DATABASE_URL.' });
  }
  res.status(err.status || 500).json({ error: err.type === 'entity.parse.failed' ? 'Requête invalide.' : 'Erreur serveur.' });
});

// Vercel importe l'app (export par défaut) ; en local/Docker, on écoute sur le port.
module.exports = app;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Bel'Orateur — inscriptions sur http://localhost:${PORT} (admin : /admin)`));
}
