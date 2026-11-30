# 0024 — FedaPay remplace Nyole pour le paiement en ligne

Date : 2026-11-30 · Statut : appliqué (à déployer : API puis site ; clés FedaPay à saisir)

## Décision

- Le paiement en ligne (Mobile Money et carte) passe désormais par **FedaPay**. Nyole (0008) n'est plus utilisé ; la valeur
  `NYOLE` et la colonne `nyoleSessionId` restent en base pour l'historique des anciennes commandes.
- Le paiement manuel Mobile Money (0007) reste le flux de secours, inchangé.

## Fonctionnement

1. « Payer en ligne » (`POST /orders/:id/pay-online`) crée une transaction FedaPay (`POST /v1/transactions`, montant entier en
   XOF, `custom_metadata.order_id`), puis son jeton (`POST /v1/transactions/:id/token`) : le client est envoyé sur la page
   FedaPay. L'identifiant est gardé dans `Order.fedapayTransactionId` (migration `20261130090000_fedapay`).
2. FedaPay ramène le client sur `/commandes/:id?paiement=succes` (il y ajoute `id` et `status`) ; la page appelle
   `POST /orders/:id/reconcile-payment`, qui **relit la transaction chez FedaPay**.
3. FedaPay prévient aussi l'API par webhook : `POST /webhooks/fedapay`, en-tête `X-FEDAPAY-SIGNATURE: t=…,s=…`
   (HMAC-SHA256 de `t.corps_brut` avec le secret `wh_…`, 5 minutes de tolérance). Sans secret configuré, tout est refusé.

Le contenu du webhook et les paramètres de retour ne servent qu'à savoir quelle transaction relire : seul `GET /v1/transactions/:id`
fait foi. La commande n'est confirmée que si le statut est `approved` ou `transferred` **et** que le montant couvre le total ;
sinon un événement « Paiement FedaPay incomplet » est inscrit au journal. `declined` et `canceled` ne ferment pas la commande :
chez FedaPay ce ne sont pas des états définitifs, le client peut réessayer.

## Double confirmation

FedaPay renvoie un webhook jusqu'à 9 fois, et le retour du client peut arriver en même temps. `confirmPayment` et
`rejectPayment` commencent donc par une réservation atomique du statut de la commande (`updateMany` conditionné au statut) :
une seule opération passe, l'autre reçoit un conflit. Avant ce changement, deux confirmations simultanées pouvaient créditer
deux fois les vendeurs.

## Réglages

`FEDAPAY_ENV` (`sandbox` ou `live`), `FEDAPAY_SECRET_KEY`, `FEDAPAY_WEBHOOK_SECRET`. Adresse de webhook à déclarer dans le
tableau de bord FedaPay : `{adresse de l'API}/webhooks/fedapay`, événements `transaction.*`.

## Points à vérifier en bac à sable

La documentation FedaPay ne précise pas la forme exacte des webhooks ni l'enveloppe des réponses (`v1/transaction`) :
le code accepte les deux formes connues. Faire un paiement test complet avant de passer en `live`.
