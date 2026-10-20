# Guide du back-office OBP Market

Connexion du personnel : `/connexion-interne` (e-mail + mot de passe).
Agents de terrain : `/agent` (numéro de téléphone + mot de passe provisoire remis par l'administrateur).
Chaque personne change son mot de passe provisoire dans **Mon compte**.

## Que fait chaque écran ?

- **Tableau de bord** : tâches en attente selon votre rôle, chiffre d'affaires, panier moyen, ventes sur
  14 jours, stock faible, prix à actualiser, produits les plus vendus.
- **Relevés à valider** : relevés écartés par le contrôle automatique (écart de prix, hors zone, sans GPS).
- **Marchés et agents** : créer un marché (coordonnées + rayon), affecter ou retirer des agents.
- **Catalogue** : produits (nom, catégorie, unité, périssable, géré en stock, **description** de 1 000 caractères au plus affichée
  sur la fiche du produit et dans l'aperçu Google) et catégories.
- **Photos des produits** : images affichées dans la boutique.
- **Commandes** : recherche, filtre par statut, détail, export CSV pour Excel.
- **Paiements à vérifier** : confirmer ou rejeter un paiement Mobile Money déclaré.
- **Retrait en magasin** : saisir le code du client, vérifier les articles, confirmer la remise.
- **Stock** : fixer le nouveau total d'un produit avec un motif (réception, casse, inventaire).
- **Dépôts et livraison** : créez les magasins et dépôts OBP (adresse, téléphone) et les zones de livraison
  à domicile avec leurs frais. À la réception d'une annonce vendeur, on choisit le dépôt qui a reçu la marchandise.
- **Livraisons à domicile** : commandes payées à livrer. Cliquez « Commande préparée », « Partie en livraison », puis
  « Remise au client » en saisissant le code à 6 chiffres que le client donne au livreur.
- **Retraits à verser** : demandes de retrait des vendeurs. Envoyez l'argent par Mobile Money au numéro indiqué,
  puis cliquez « J'ai versé les fonds » avec la référence ; ou refusez avec un motif (le montant est recrédité).
- **Demandes de liquidité**, **Clients** : export CSV, numéro vérifié ou non, désactivation et **réinitialisation du mot de passe**
  (administrateur). Un client qui a oublié son mot de passe en reçoit un provisoire. Avant son premier retrait d'argent, son numéro
  doit être **vérifié** : bouton « Marquer le numéro vérifié », après l'avoir appelé.
- **Invitations vendeurs** : le compte vendeur ne s'ouvre que sur invitation. Créez une invitation (mémo, et téléphone si
  vous voulez la réserver à un numéro), puis envoyez le lien en message direct avec « Envoyer par WhatsApp » ou
  « Copier le lien ». Le lien est à usage unique et expire ; vous pouvez l'annuler tant qu'il n'est pas utilisé.
- **Vendeurs et annonces**, **Immobilier**, **Bannières**, **Messages**.
- **Réglages commerciaux** (administrateur) : majoration appliquée au prix moyen des marchés (7,5 % par défaut), TVA
  (activée ou non, taux par défaut 18 %, affichage TTC ou HT proposé à l'arrivée), durée gratuite et frais de stockage.
  La TVA propre à un produit (exonéré ou taux particulier) se règle dans le Catalogue.
- **Équipe et accès** (administrateur) : créer un compte, changer un rôle, désactiver, réinitialiser un
  mot de passe.
- **Journal d'activité** (administrateur) : qui a fait quoi et quand, filtrable, export CSV.

## Confidentialité de la méthode de prix

Le public ne voit que le prix de vente. La moyenne des relevés, le nombre de relevés et de marchés, et la liste des marchés
suivis restent réservés au personnel et aux agents : ne les citez pas dans une bannière, un message ou une publication.
Les textes du site présentent OBP Market comme une boutique à prix accessibles.

## Parcours à tester

1. Administrateur : tableau de bord → Équipe (créer un compte de test) → se connecter avec ce compte.
2. Prix : Marchés (affecter l'agent) → `/agent` en tant qu'agent : relever un prix → Relevés.
3. Ventes : passer une commande côté boutique → Paiements (confirmer) → Retrait (saisir le code).
4. Stock : ajuster un produit → vérifier l'entrée dans le Journal.
5. Sécurité : désactiver le compte de test et constater qu'il est refusé en moins d'une minute.
