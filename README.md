# Bel'Orateur — Inscriptions à la séance d'information

Application web du **Cabinet de Communication Bel'Orateur** pour enregistrer les inscriptions à la séance d'information sur le métier de maître de cérémonie (20 décembre 2026, 12h30–14h30, Espace WORKSPACE, Lingwala).

- **Page publique** `/` : affiche, programme, infos pratiques et formulaire d'inscription (mobile d'abord).
- **Espace admin** `/admin` : protégé par mot de passe, pour contrôler chaque inscription.
- **Base de données** : PostgreSQL externe (ex. Neon), renseignée par `DATABASE_URL`. Les tables se créent automatiquement.
- **E-mails** (optionnel) : alerte au cabinet à chaque inscription + confirmation à l'inscrit.

## Espace admin

Pour chaque inscrit :

- statut **Confirmé / En attente / Refusé** ;
- **Mail OK** (adresse vérifiée), **5 $ payés**, **Présent** (pointage le jour J) ;
- note interne, modification de la fiche, suppression ;
- liens directs Appel / WhatsApp / e-mail.

Plus : compteurs, recherche, filtres, ajout manuel d'un inscrit (ex. inscription par téléphone) et **export Excel (CSV)**.

Protections : doublons refusés (même e-mail ou même numéro, `0990…` = `+243 990…`), anti-robot, limitation des tentatives, session admin par cookie sécurisé.

## Variables d'environnement

Voir `.env.example`. Au minimum :

- `DATABASE_URL` : URL de la base PostgreSQL (obligatoire) ;
- `ADMIN_PASSWORD` : mot de passe de l'espace admin ;
- `SESSION_SECRET` : chaîne aléatoire (`openssl rand -hex 32`), pour que la connexion admin tienne entre les requêtes.

## Lancer en local

Node.js 22.13 ou plus récent et une base PostgreSQL sont requis.

```bash
npm install
DATABASE_URL="postgres://..." ADMIN_PASSWORD="un-mot-de-passe-long" SESSION_SECRET="$(openssl rand -hex 32)" npm start
# → http://localhost:3000  et  http://localhost:3000/admin
```

## Créer la base (Neon, par exemple)

1. Créer un projet sur neon.tech et copier la chaîne de connexion (`postgres://…?sslmode=require`).
2. La mettre dans `DATABASE_URL`. Les tables sont créées au premier démarrage.

## Déployer sur Vercel

1. Importer le dépôt `Bbondong/formule-bel` dans Vercel (framework : *Other*, aucun build).
2. Ajouter les variables `DATABASE_URL`, `ADMIN_PASSWORD` et `SESSION_SECRET` dans *Settings → Environment Variables*.
3. Redéployer.

Le formulaire est sur la page d'accueil du domaine, l'admin sur `/admin`.

## Déployer sur Dokploy

1. Nouvelle application → source GitHub `Bbondong/formule-bel`, branche `main`, build type **Dockerfile**.
2. Variables d'environnement : `DATABASE_URL`, `ADMIN_PASSWORD`, `SESSION_SECRET`.
3. Domaine : port **3000**, HTTPS activé. Aucun volume n'est nécessaire, les données sont dans la base externe.

## Activer les e-mails (Gmail)

1. Sur le compte `cabinetbelorateurs@gmail.com`, activer la validation en 2 étapes.
2. Créer un **mot de passe d'application** (Compte Google → Sécurité → Mots de passe des applications).
3. Renseigner `SMTP_USER=cabinetbelorateurs@gmail.com` et `SMTP_PASS=<mot de passe d'application>`.

Sans ces variables, l'application fonctionne normalement, simplement sans envoi d'e-mails.

## Sauvegarde

Les sauvegardes dépendent de votre fournisseur de base (Neon fait des sauvegardes automatiques). Télécharger aussi régulièrement l'export CSV depuis l'admin reste une bonne copie de sécurité.

---
Réalisé par [Ben-Tech](https://ben-tech.vercel.app).
