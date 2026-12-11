# Bel'Orateur — Inscriptions à la séance d'information

Application web du **Cabinet de Communication Bel'Orateur** pour enregistrer les inscriptions à la séance d'information sur le métier de maître de cérémonie (20 décembre 2026, 12h30–14h30, Espace WORKSPACE, Lingwala).

- **Page publique** `/` : affiche, programme, infos pratiques et formulaire d'inscription (mobile d'abord).
- **Espace admin** `/admin` : protégé par mot de passe, pour contrôler chaque inscription.
- **Base de données** : SQLite (fichier `data/inscriptions.db`) sur Dokploy, PostgreSQL sur Vercel (détecté automatiquement via `DATABASE_URL`).
- **E-mails** (optionnel) : alerte au cabinet à chaque inscription + confirmation à l'inscrit.

## Espace admin

Pour chaque inscrit :

- statut **Confirmé / En attente / Refusé** ;
- **Mail OK** (adresse vérifiée), **5 $ payés**, **Présent** (pointage le jour J) ;
- note interne, modification de la fiche, suppression ;
- liens directs Appel / WhatsApp / e-mail.

Plus : compteurs, recherche, filtres, ajout manuel d'un inscrit (ex. inscription par téléphone) et **export Excel (CSV)**.

Protections : doublons refusés (même e-mail ou même numéro, `0990…` = `+243 990…`), anti-robot, limitation des tentatives, session admin par cookie sécurisé.

## Lancer en local

Node.js 22.13 ou plus récent est requis (SQLite intégré).

```bash
npm install
ADMIN_PASSWORD="un-mot-de-passe-long" npm start
# → http://localhost:3000  et  http://localhost:3000/admin
```

## Déployer sur Vercel

Vercel ne conserve pas les fichiers : il faut une base PostgreSQL.

1. Importer le dépôt `Bbondong/formule-bel` dans Vercel (framework : *Other*, aucun build).
2. Dans le projet : **Storage → Create → Neon (Postgres)** et le connecter au projet. Cela ajoute `DATABASE_URL` automatiquement.
   Sinon, coller l'URL Postgres dans la variable `DATABASE_URL`.
3. Variables d'environnement (Settings → Environment Variables) :
   - `ADMIN_PASSWORD` : mot de passe de l'admin ;
   - `SESSION_SECRET` : **obligatoire** sur Vercel (`openssl rand -hex 32`), sinon la connexion admin ne tient pas d'une requête à l'autre ;
   - éventuellement `SMTP_USER`, `SMTP_PASS` pour les e-mails.
4. Redéployer. Les tables sont créées automatiquement au premier accès.

Le formulaire est sur la page d'accueil du domaine, l'admin sur `/admin`.

## Déployer sur Dokploy

1. Nouvelle application → source GitHub `Bbondong/formule-bel`, build type **Dockerfile**.
2. Variables d'environnement (voir `.env.example`) — au minimum :
   - `ADMIN_PASSWORD` : mot de passe de l'espace admin (long) ;
   - `SESSION_SECRET` : chaîne aléatoire (`openssl rand -hex 32`).
3. **Volume** : monter un volume persistant sur `/app/data` (sinon les inscriptions sont perdues à chaque redéploiement).
4. Domaine : port **3000**, HTTPS activé.

## Activer les e-mails (Gmail)

1. Sur le compte `cabinetbelorateurs@gmail.com`, activer la validation en 2 étapes.
2. Créer un **mot de passe d'application** (Compte Google → Sécurité → Mots de passe des applications).
3. Renseigner `SMTP_USER=cabinetbelorateurs@gmail.com` et `SMTP_PASS=<mot de passe d'application>`.

Sans ces variables, l'application fonctionne normalement, simplement sans envoi d'e-mails.

## Sauvegarde

Sur Dokploy, toutes les données sont dans `/app/data/inscriptions.db`. Sur Vercel, elles sont dans la base Neon (sauvegardes gérées par Neon). Télécharger régulièrement l'export CSV depuis l'admin suffit comme copie de sécurité simple.

---
Réalisé par [Ben-Tech](https://ben-tech.vercel.app).
