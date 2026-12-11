'use strict';

// Base de données PostgreSQL externe (Neon, Supabase, Vercel Postgres, etc.).
// Obligatoire : DATABASE_URL (ou POSTGRES_URL, ajouté par l'intégration Vercel/Neon).

const { Pool } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
if (!DATABASE_URL) {
  throw new Error('DATABASE_URL manquant : renseignez l’URL de votre base PostgreSQL externe.');
}

const isLocal = /localhost|127\.0\.0\.1/.test(DATABASE_URL);
const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 5,
  ssl: isLocal ? false : { rejectUnauthorized: true },
});

const TABLE = `
  CREATE TABLE IF NOT EXISTS inscrits (
    id            SERIAL PRIMARY KEY,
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
    updated_at    TEXT NOT NULL
  )`;

async function init() {
  await pool.query(TABLE);
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_email ON inscrits (lower(email))');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS ux_tel ON inscrits (tel_norm)');
}

// Requête qui renvoie les lignes (SELECT, INSERT/UPDATE … RETURNING).
async function all(sql, params = []) {
  return (await pool.query(sql, params)).rows;
}

// Requête qui renvoie le nombre de lignes modifiées (DELETE).
async function exec(sql, params = []) {
  return { changes: (await pool.query(sql, params)).rowCount };
}

module.exports = { all, exec, init, engine: 'postgres' };
