# OBP Market — dossier de livraison (version de recette)

Document destiné à ONE BUILD PLUS GROUPE. Il décrit ce qui est livré, comment le tester, ce qui reste à finaliser et les
décisions attendues. Aucun mot de passe n'y figure : les accès sont transmis séparément.

## 1. Adresses

| Élément | Adresse |
|---|---|
| Site | https://www.obpmarket.com (aussi https://obpmarket.vercel.app) |
| Connexion du personnel | /connexion-interne |
| Application des agents de terrain | /agent |
| Espace vendeur (sur invitation) | /vendeur |
| API | https://obpmarket-1.onrender.com (passage prévu sur api.obpmarket.com) |

## Accès et mots de passe

Les accès du personnel sont transmis séparément, avec des **mots de passe provisoires**. C'est à la société de les
modifier, dès la première connexion :

1. Se connecter sur `/connexion-interne` avec l'adresse e-mail et le mot de passe provisoire reçus.
2. Ouvrir **Mon compte**, puis **Changer mon mot de passe**, et choisir un mot de passe personnel.
3. Pour chaque nouvelle personne, l'administrateur crée un compte nommé (menu **Équipe et accès**) plutôt que de partager
   un accès commun ; il peut aussi désactiver un compte ou réinitialiser un mot de passe.
4. Les comptes de démonstration ne doivent pas être conservés au lancement : les désactiver depuis **Équipe et accès**.

## 2. Ce qui est livré

- **Boutique** : catalogue par catégories, fiche produit, panier, commande, retrait au magasin ou livraison à domicile
  (zones et frais), paiement Mobile Money ou carte, bon de retrait à code.
- **Prix** : prix de vente affiché au public, avec affichage TTC / HT au choix du client, TVA par produit.
  Le détail du calcul est réservé au personnel et aux agents (décision 0020).
- **Immobilier** : parcelles, maisons, chambres et guest houses proposés par OBP, fiches avec carte et demande de rappel.
- **Stock du client** : dépôt au magasin, revente, offre de rachat, portefeuille et retrait vers Mobile Money, frais de
  stockage après la durée gratuite.
- **Vendeurs partenaires** : compte ouvert uniquement sur invitation, annonces vérifiées, boutique publique partageable.
- **Back-office** : tableau de bord, catalogue, stock, commandes, paiements, retraits, livraisons, dépôts, invitations
  vendeurs, réglages commerciaux, équipe et accès, journal d'activité.
- **Sécurité** : rôles et droits par profil, limitation des tentatives de connexion, journal d'audit.

## 3. Comment tester (parcours conseillés)

1. **Client** : ouvrir le site, se connecter avec un numéro de téléphone, ajouter un produit au panier, commander en
   retrait puis en livraison, vérifier le bon de retrait.
2. **Personnel** : se connecter à `/connexion-interne`, confirmer un paiement, saisir le code de retrait, ajuster un stock.
3. **Vendeur** : créer une invitation (Invitations vendeurs), ouvrir le lien, publier une annonce, la valider côté
   modération.
4. **Immobilier** : ouvrir une fiche, demander à être rappelé, retrouver la demande dans le back-office.
5. **Réglages** : modifier la TVA, la majoration ou les frais de stockage et constater l'effet sur les prix.

Le guide d'utilisation du back-office est dans `docs/guide-backoffice.md`.

## 4. Points à connaître avant d'ouvrir au public

| Sujet | État | Action |
|---|---|---|
| Code de connexion | **Mode démonstration** : le code s'affiche à l'écran | Passer à l'envoi par SMS (voir 5) |
| SMS | Compte Unimatrix vérifié, expéditeur « OBPMarket » et modèle en attente d'approbation | Attendre l'approbation, puis essai sur MTN, Moov, Celtiis |
| WhatsApp Business | Code prêt, vérification de l'entreprise à lancer | Suivre `docs/dossier-whatsapp-business.md` |
| Données | Jeu de données de **démonstration** | Repartir d'une base neuve au lancement |
| Base de données | Offre gratuite d'hébergement, durée limitée | Base payante ou serveur avant le lancement |
| Hébergement du site | Offre gratuite réservée à un usage non commercial | Plan professionnel ou serveur au lancement |
| Domaine | `obpmarket.com` acheté et actif | Brancher l'API sur `api.obpmarket.com` |
| Paiement en ligne | Intégré ; paiement Mobile Money manuel en secours | Confirmer l'activation des clés de production |

## 5. Mise en service des codes par SMS

Le SMS direct est exigé par la société. Les routes internationales livrent mal vers MTN Bénin : l'expéditeur
« OBPMarket » validé et le modèle approuvé sont donc nécessaires, et un accès SMS auprès d'un opérateur local reste
recommandé à terme (MTN Business, Moov Africa, Celtiis). Tant qu'une livraison réelle vers MTN n'est pas constatée, le mode
démonstration reste actif (décision 0021).

## 6. Décisions attendues de la société

1. La **TVA** s'applique-t-elle au prix déjà relevé par les agents, ou s'ajoute-t-elle à ce prix ?
2. **Frais de stockage** : par mois entamé ou en une seule fois ?
3. Les frais de stockage s'appliquent-ils aussi aux ventes en **liquidité** ?
4. Faut-il **bloquer un retrait d'argent** tant que les frais de stockage ne sont pas payés ?
5. **À quel moment** un vendeur peut-il retirer ses gains (dès le paiement, ou après remise de la commande) ?
6. Hébergement final : **serveur dédié** (environ 3 600 FCFA par mois) ou **offres gérées** (environ 13 $ par mois).

## 7. Budget indicatif

| Poste | Montant |
|---|---|
| Domaine `.com` | environ 10 à 12 $ par an |
| Serveur (site, API, base) | environ 5,5 € par mois, sauvegardes comprises |
| WhatsApp (code ou notification) | environ 0,004 $ par message |
| SMS vers le Bénin | de 8 FCFA (opérateur local, volume) à 0,09 $ (international) par message |

## 8. Documentation jointe

- `docs/guide-backoffice.md` — utilisation du back-office
- `docs/decisions/` — décisions techniques et métier, numérotées
- `docs/dossier-whatsapp-business.md` — mise en service de WhatsApp Business
- `docs/Cahier_des_charges_OBP_Market.docx` — cahier des charges
