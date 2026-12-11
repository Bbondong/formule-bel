'use strict';

// Couche base de données :
//  - DATABASE_URL (ou POSTGRES_URL, ajouté par Vercel/Neon) → PostgreSQL (Vercel, serveurs multi-instances)
//  - sinon → SQLite local dans DATA_DIR (Dokploy / Docker avec volume)
// Les requêtes utilisent la syntaxe $1, $2… ; elle est convertie en ? pour SQLite.

const path = require('node:path');
const fs = require('node:fs');

const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');

const COLS = `
  nom           TEXT NOT NULL,
  prenom        TEXT DEFAULT '',
  sexe          TEXT DEFAULT '',
  telephone     TEXT NOT NULL,
  tel_norm      TEXT NOT NULL,
  email         TEXT NOT NULL,
  ville         TEXT DEFAULT '',
  profession    TEXT DEFAULT '',
  deja_anime    TEXT DEFAULT 'Non',
  evenement     TEXT DEFAULT '',
  source        TEXT DEFAULT '',
  observations  TEXT DEFAULT '',
  statut        TEXT NOT NULL DEFAULT 'en_attente',
  mail_controle INTEGER NOT NULL DEFAULT 0,
  present       INTEGER NOT NULL DEFAULT 0,
  paye          INTEGER NOT NULL DEFAULT 0,
  note_admin    TEXT DEFAULT '',
  origine       TEXT DEFAULT 'formulaire',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL`;

const INDEXES = [
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_email ON inscrits (lower(email))',
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_tel ON inscrits (tel_norm)',
];

let all;   // (sql, params) => lignes
let exec;  // (sql, params) => { changes }
let init;  // () => création des tables

if (DATABASE_URL) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: DATABASE_URL,
    max: 5,
    ssl: /localhost|127\.0\.0\.1/.test(DATABASE_URL) ? false : { rejectUnauthorized: true },
  });
  all = async (sql, params = []) => (await pool.query(sql, params)).rows;
  exec = async (sql, params = []) => ({ changes: (await pool.query(sql, params)).rowCount });
  init = async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS inscrits (id SERIAL PRIMARY KEY, ${COLS})`);
    for (const s of INDEXES) await pool.query(s);
  };
  exports.engine = 'postgres';
} else {
  if (process.env.VERCEL) {
    throw new Error('DATABASE_URL manquant : ajoutez une base Postgres (Neon) dans les variables Vercel.');
  }
  const { DatabaseSync } = require('node:sqlite');
  let db = null;
  const conv = (sql) => sql.replace(/\$\d+/g, '?');
  const open = () => {
    if (!db) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      db = new DatabaseSync(path.join(DATA_DIR, 'inscriptions.db'));
      db.exec('PRAGMA journal_mode = WAL;');
    }
    return db;
  };
  all = async (sql, params = []) => open().prepare(conv(sql)).all(...params);
  exec = async (sql, params = []) => ({ changes: Number(open().prepare(conv(sql)).run(...params).changes) });
  init = async () => {
    open().exec(`CREATE TABLE IF NOT EXISTS inscrits (id INTEGER PRIMARY KEY AUTOINCREMENT, ${COLS});`);
    for (const s of INDEXES) open().exec(s);
  };
  exports.engine = 'sqlite';
}

exports.all = all;
exports.exec = exec;
exports.init = init;
