# Espace jury — DIWAA 2026

Application de notation du jury des DIGIEWOMEN Awards Africa 2026 (4ᵉ édition).
Next.js 16 · TypeScript · Tailwind 4 · PostgreSQL (Neon) · Drizzle · Vercel.

## Démarrage

```bash
cp .env.example .env.local   # puis renseigner DATABASE_URL, APP_URL, SEED_SUPERADMIN_*
npm install
npm run db:migrate           # applique drizzle/*.sql
npm run db:seed              # importe le référentiel + affiche le lien d'activation du Super Admin
npm run dev
```

| Commande | Rôle |
|---|---|
| `npm test` | Tests (calcul, référentiel, intégration SQL sur PGlite) |
| `npm run typecheck` | Vérification TypeScript |
| `npm run db:generate` | Nouvelle migration après modification de `lib/db/schema.ts` |
| `npm run db:import-dossiers -- <idDossierDrive>` | Importe ou met à jour les dossiers de candidature d'une grande famille |

> Windows : lancez les tests depuis un chemin commençant par `C:\` (majuscule).
> Avec `c:\`, Vitest charge deux fois son propre module et échoue (« failed to find the current suite »).

## Base de données

Projet Neon `diwa-jury-2026` (Frankfurt, PostgreSQL 18) :

- la branche `dev` sert au développement local (`.env.local`) ;
- la branche `main` est réservée à la production (variables Vercel).

`scripts/dev/test-sessions.ts` crée deux comptes de test (`@example.invalid`) sur la branche `dev`.
Il refuse de tourner sans la garde `DEV_DB_HOST_GUARD`.

## Dossiers de candidature (Google Drive)

Les fiches techniques et les pièces justificatives viennent du Drive de l'organisation, partagé par lien en lecture seule.
On importe une grande famille à la fois, en relançant la commande à chaque mise à jour du Drive :

```bash
npm run db:import-dossiers -- 1u7P8eVDvJfawYShOa0HrNAClz9uuWuno   # 02 — CATÉGORIES TECHNIQUES
```

L'import :

- rattache chaque dossier à une nomination officielle, sans jamais en créer ;
- reprend la famille, le code de nomination et la photo officielle ;
- synchronise exactement les pièces ;
- affiche un rapport : dossiers non rattachés, pièces manquantes, fiches incomplètes.

Les pièces s'ouvrent dans le Drive via `/api/dossiers/<nomination>/ouvrir`, qui vérifie les droits et trace la consultation.
Cette consultation est recommandée au jury, pas imposée.

## Organisation

| Dossier | Contenu |
|---|---|
| `data/nominations-2026.ts` | Référentiel officiel (23 catégories), recopié du PDF de l'organisation |
| `lib/scoring/` | Matrice officielle et calcul : **source unique**, partagée serveur / interface |
| `lib/auth/` | Sessions en base, hachage scrypt, permissions par rôle, limitation des tentatives |
| `lib/accounts.ts` | Création, activation, suspension, rôles, garde du dernier Super Admin |
| `lib/queries.ts` | Accès aux données : chaque fonction résout l'utilisateur et applique ses droits |
| `lib/referential.ts` | Import idempotent du référentiel |
| `lib/db/schema.ts` | Schéma PostgreSQL et contraintes ; migrations dans `drizzle/` |
| `components/` | Thème DIWA, visualisations en points, barre latérale |

## Règles de sécurité appliquées

- Les droits sont vérifiés côté serveur dans chaque page, Server Action et requête (`requireUser`, `requirePermission`).
  Le `proxy.ts` ne fait qu'une redirection optimiste.
- Les jetons de session et d'activation ne sont stockés que sous forme de hash SHA-256. Les cookies sont `httpOnly`,
  et préfixés `__Host-` en production.
- Le journal d'audit est en ajout seul : un déclencheur PostgreSQL refuse les UPDATE, DELETE et TRUNCATE.
- Notes 1–5, unicité d'une évaluation par juré et cohérence d'une évaluation soumise : ces règles sont garanties par
  des contraintes SQL.
