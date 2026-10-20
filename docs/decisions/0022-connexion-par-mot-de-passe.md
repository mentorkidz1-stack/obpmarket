# 0022 — Connexion des clients et des agents par numéro et mot de passe

Date : 2026-10-20 · Statut : appliqué (à déployer : API puis site)

## Contexte

Les codes de connexion par SMS n'arrivent pas de façon fiable chez les abonnés MTN Bénin (décision 0021), et WhatsApp exige une
vérification d'entreprise de plusieurs semaines. Tant que le code est affiché à l'écran (`OTP_DEV_MODE=true`), n'importe qui peut
ouvrir le compte de n'importe qui. Pour lancer sans dépendre de l'envoi des codes, les clients et les agents de terrain se
connectent avec un mot de passe.

## Décision

- **Inscription** (`POST /auth/register`) : nom, numéro, mot de passe. **Connexion** (`POST /auth/login`) : numéro + mot de passe,
  pour les clients et les agents de terrain. Le personnel garde l'e-mail + mot de passe (`/connexion-interne`).
- **Mots de passe** : 8 caractères au moins pour un client ou un agent, 10 pour le personnel ; refus des mots de passe trop courants
  (`123456789`, `password`, suites de chiffres, numéro de téléphone…) ; 72 octets au plus (limite de bcrypt).
- **Protections** : 5 échecs par numéro et par appareil, 15 par numéro, 40 par appareil, sur 10 minutes ; même message d'erreur et même
  temps de calcul que le numéro existe ou non ; 10 créations de compte par appareil et par 10 minutes ; un compte du personnel ne se
  connecte jamais par cette route.
- **Numéros** : un numéro béninois s'écrit sur 10 chiffres (`+22901…`) depuis fin 2024. Les nouveaux comptes sont enregistrés sous cette
  forme ; un compte existant est retrouvé sous ses deux écritures (8 ou 10 chiffres), sans doublon possible.
- **Numéro vérifié** (`User.phoneVerifiedAt`) : exigé pour **demander un retrait d'argent** (clients et vendeurs). Il s'obtient par un code
  réellement reçu (SMS ou WhatsApp, quand le canal marche) ou par un administrateur / gestionnaire liquidité qui a appelé la personne
  (page Clients, « Marquer le numéro vérifié »). Acheter ne l'exige pas. Les comptes existants et les comptes créés par un administrateur
  sont considérés comme vérifiés.
- **Mot de passe oublié** : par code reçu quand le canal réel marche ; sinon, un administrateur réinitialise depuis la page Clients et donne
  un mot de passe provisoire (journalisé). Un compte créé avant les mots de passe peut en définir un par le même chemin.
- **Agents de terrain** : numéro + mot de passe provisoire généré à la création (page Équipe et accès), réinitialisable.
- **Mode démonstration** : tant que `OTP_DEV_MODE=true`, le code affiché ne prouve rien. On refuse alors d'ouvrir par code, ou de
  réinitialiser par code, un compte déjà protégé par un mot de passe.

## Mise en service

1. Appliquer la migration `20261020090000_client_passwords` (ajout du champ, sans suppression) — déjà appliquée à la base partagée.
2. Déployer l'API (Render) puis le site (Vercel).
3. Passer **`OTP_DEV_MODE=false`** : le code n'est plus affiché, la connexion par mot de passe suffit pour acheter et se connecter.
4. Prévenir les agents de terrain : leur mot de passe provisoire leur est remis par l'administrateur.

## Conséquences

- Les retraits d'argent restent bloqués tant que le numéro n'est pas vérifié : un administrateur le fait après un appel, jusqu'à ce que
  WhatsApp ou le SMS livre les codes.
- Les scripts de test : `smoke-client-auth.mjs` couvre l'inscription, la connexion, les anciens numéros, le blocage et le retrait ;
  `smoke-payouts.mjs` vérifie aussi le refus d'un retrait sur un numéro non vérifié.
