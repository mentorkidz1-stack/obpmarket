# 0021 — Code de connexion par SMS (Unimatrix), WhatsApp en secours

Date : 2026-10-14 · Statut : code prêt, à activer avec les clés Unimatrix

## Contexte

Pour tester la connexion en conditions réelles avec un petit budget, le SMS est le premier canal à brancher : WhatsApp
exige une vérification d'entreprise de 1 à 3 semaines. Le compte Unimatrix est créé ; le tarif Bénin annoncé est d'environ
0,0855 $ par SMS (MTN et Moov au même prix).

## Décision

- **`SmsService`** (`apps/api/src/notifications/sms.service.ts`) appelle l'API Unimatrix `otp.send` pour le code de
  connexion (et `sms.message.send` pour un texte libre), avec requête signée en HMAC-SHA256 si le secret est renseigné.
  Sans `UNIMTX_ACCESS_KEY_ID`, le canal est désactivé.
- **Ordre des canaux** : `OTP_CHANNELS` (par défaut `sms,whatsapp`). Le code part par le premier canal configuré qui livre ;
  le site propose « Recevoir le code par WhatsApp / par SMS » si l'autre canal existe. La réponse de `POST /auth/request-otp`
  indique `channel` et `availableChannels`.
- **Coût borné** : un seul SMS par code, plafond `SMS_DAILY_LIMIT` (300 par jour), et les limites déjà en place
  (3 codes / 10 min par numéro, 10 par IP). Les sessions client durent 30 jours : un code par mois et par appareil.
- **Aucun secret journalisé**. Un refus du fournisseur est signalé dans les journaux (code et message), jamais le secret.

## Constat de l'essai réel (2026-10-14)

- Compte en **mode simple** : seul l'identifiant (AccessKey ID) est nécessaire, pas de secret ni de signature.
- `sms.message.send` avec un texte libre vers le Bénin est **refusé** : `107141 SmsTemplateNotExists`. Il faudrait enregistrer
  un modèle (et sans doute un nom d'expéditeur) dans la console.
- `otp.send` avec notre propre code (`{ to, code, ttl }`) est **accepté** (pays BJ, 1 SMS) : c'est l'appel retenu pour le
  code de connexion. Le texte du SMS est celui du modèle intégré d'Unimatrix.

## Exigence de la société : SMS direct (2026-10-14)

La société veut que le code arrive **par SMS**, pas seulement par WhatsApp. Le SMS vers MTN Bénin passe mal par les routes
internationales (Unimatrix : « Delivered » mais non reçu ; BudgetSMS : paiement par carte impossible ; Twilio : expéditeur à
enregistrer, environ 3 semaines). Décision : brancher le SMS **par un accès opérateur ou agrégateur local**.

- `SmsService` accepte une **passerelle HTTP générique** (`SMS_PROVIDER=http`, `SMS_HTTP_URL`…) : tout fournisseur qui expose
  une adresse d'envoi se branche par configuration, sans développement.
- Démarches : MTN Business Bénin, Moov Africa Bénin (et Celtiis), avec RCCM et IFU, demande d'un **accès SMS API / SMPP**
  et d'un expéditeur « OBPMarket » enregistré (ARCEP).
- En attendant : vérification du compte Unimatrix (expéditeur personnalisé) et essai sur Moov / Celtiis.
- `OTP_DEV_MODE` reste à `true` tant qu'une livraison réelle vers MTN n'est pas constatée.

## Mise en service

1. Sur Render (API), ajouter `UNIMTX_ACCESS_KEY_ID` et `UNIMTX_ACCESS_KEY_SECRET` (et au besoin `UNIMTX_SIGNATURE`).
2. Créditer le compte Unimatrix d'une petite somme et demander l'activation du Bénin si besoin.
3. Essayer avec `node scripts/test-sms.mjs +229… +229… +229…` (un numéro MTN, un Moov, un Celtiis).
4. Quand les SMS arrivent : passer **`OTP_DEV_MODE=false`** sur Render. Tant qu'il vaut `true`, le code reste affiché à l'écran.

## Précautions

- Ne pas mettre les clés dans le `.env` local utilisé par les scripts de test : ils créent des comptes sur des numéros fictifs
  et enverraient de vrais SMS.
- Avec `OTP_DEV_MODE=false` et aucun canal qui livre, la connexion par code est refusée (503) : vérifier la livraison d'abord.
- Les agents de terrain se connectent aussi par code : prévenez-les avant de couper le mode démonstration.
- Les numéros MTN peuvent exiger la validation du nom d'expéditeur avant livraison fiable : la demande peut prendre
  plusieurs semaines. En attendant, l'expéditeur par défaut du fournisseur est utilisé.
