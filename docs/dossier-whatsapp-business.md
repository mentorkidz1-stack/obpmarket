# Dossier de mise en service WhatsApp Business (code de connexion et notifications)

Objectif : envoyer le code de connexion et les notifications par WhatsApp, sans passer par un intermédiaire payant.
Le code d'envoi est déjà dans l'API (`apps/api/src/notifications/whatsapp.service.ts`) : il ne manque que les démarches Meta
et deux variables d'environnement.

## 1. Ce qu'il faut avoir sous la main

- Les documents de la société **ONE BUILD PLUS GROUPE** : attestation d'IFU, RCCM ou équivalent, avec le **même nom** que
  celui saisi chez Meta (une différence est la première cause de refus).
- Un **justificatif d'adresse ou un relevé** au nom de la société (facture d'électricité, d'eau, relevé bancaire).
- Le **site** : https://obpmarket.vercel.app (puis le futur domaine) avec les mentions légales, qui nomment la société.
- Un **numéro dédié** : une carte SIM (MTN ou Moov) qui ne sert **pas** dans l'application WhatsApp. Il recevra un code
  par SMS ou par appel pour confirmer le numéro. Une fois enregistré, il ne peut plus servir dans l'application.
- Une **carte bancaire** avec paiement international activé (3D Secure) pour la facturation Meta.

## 2. Les étapes, dans l'ordre

| # | Étape | Où | Remarque |
|---|---|---|---|
| 1 | Créer le compte **Meta Business** | business.facebook.com | Utilisez le nom exact de la société |
| 2 | Lancer la **vérification de l'entreprise** | Paramètres de l'entreprise → Centre de sécurité | 1 à 3 semaines ; c'est l'étape longue |
| 3 | Créer une **application** de type Business | developers.facebook.com → Mes applications | Ajouter le produit « WhatsApp » |
| 4 | Ajouter et vérifier le **numéro dédié** | WhatsApp → Configuration de l'API | Code par SMS ou appel |
| 5 | Choisir le **nom affiché** : « OBP Market » | Gestionnaire WhatsApp | Doit correspondre au site |
| 6 | Créer les **2 modèles** de message | Gestionnaire WhatsApp → Modèles | Textes ci-dessous |
| 7 | Créer un **utilisateur système** et un **jeton permanent** | Paramètres de l'entreprise → Utilisateurs système | Droit « whatsapp_business_messaging » ; le jeton temporaire expire en 24 h |
| 8 | Ajouter la **carte** de facturation | Gestionnaire WhatsApp → Facturation | Facturation à l'envoi, sans abonnement |
| 9 | Renseigner les variables sur le serveur | Render → Environment | Voir plus bas |

## 3. Les deux modèles à créer (langue : français)

### Modèle 1 — code de connexion : `obp_otp`

- **Catégorie** : Authentification
- **Contenu** : Meta impose le texte (« {{1}} est votre code de vérification. »). Cochez les options :
  « Ajouter une recommandation de sécurité » et « Durée de validité du code » (5 minutes).
- **Bouton** : « Copier le code » (le code est transmis par l'API, rien à écrire).

### Modèle 2 — notifications : `obp_notification`

- **Catégorie** : Utilitaire
- **Corps** (Meta refuse une variable au début ou à la fin du texte, d'où la phrase autour) :

```
Bonjour, une mise à jour sur votre compte OBP Market : {{1}} Retrouvez le détail sur obpmarket.vercel.app.
```

- **Exemple de valeur pour {{1}}** (demandé à la soumission) : `Votre commande est payée. Présentez votre bon de retrait au magasin.`
- Le code envoie le texte de la notification dans `{{1}}`, sans retour à la ligne.

## 4. Variables à renseigner sur le serveur (Render → Environment)

| Variable | Valeur |
|---|---|
| `WHATSAPP_TOKEN` | le jeton permanent de l'utilisateur système |
| `WHATSAPP_PHONE_NUMBER_ID` | l'identifiant du numéro (Configuration de l'API) |
| `WHATSAPP_TEMPLATE` | `obp_notification` |
| `WHATSAPP_OTP_TEMPLATE` | `obp_otp` |
| `WHATSAPP_LANG` | `fr` |
| `OTP_CHANNELS` | `whatsapp,sms` (WhatsApp d'abord, SMS en secours) |

Ne mettez **jamais** ces valeurs dans le chat, ni dans un fichier commité.

## 5. Coût

- Facturation par message livré, selon le pays du destinataire (« Rest of Africa » pour le Bénin d'après les guides) :
  authentification et utilitaire environ 0,004 $ (≈ 2,5 FCFA), marketing environ 0,0225 $.
- Pas d'abonnement ni de frais d'installation. Vérifiez la grille officielle dans votre compte Meta Business.

## 6. Essai avant la vérification de l'entreprise

Meta fournit un **numéro de test** avec un jeton temporaire (24 h) et permet d'envoyer à 5 numéros vérifiés au plus. C'est
suffisant pour contrôler le fonctionnement avant la fin de la vérification.

## 7. Quand tout est prêt

1. Envoyer un code de connexion à un numéro MTN (réception, délai).
2. Passer `OTP_DEV_MODE=false` sur Render.
3. Prévenir les agents de terrain : leur connexion passe aussi par le code.
