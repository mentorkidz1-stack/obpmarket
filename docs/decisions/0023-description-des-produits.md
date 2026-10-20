# 0023 — Description libre d'un produit

Date : 2026-10-20 · Statut : appliqué (à déployer : API puis site)

## Décision

- Un produit peut avoir une **description** de 1 000 caractères au plus (`Product.description`, colonne facultative ajoutée par la
  migration `20261021090000_product_description`, sans toucher aux données existantes).
- Elle se saisit dans **Catalogue → Modifier** (ou à la création), champ « Description », avec compteur de caractères.
- Les espaces autour sont retirés ; les retours à la ligne sont conservés. Une description vide, ou `null`, l'efface ; une
  modification qui ne l'envoie pas la conserve.
- **Fiche produit** : le texte s'affiche sous l'unité. **Aperçus** : les 160 premiers caractères servent de description pour Google
  et pour les partages ; sans description, le texte générique est conservé.
- La description est écrite en texte brut (pas de HTML) : aucun risque d'injection de contenu.

## Contrôles

`scripts/smoke-product-description.mjs` : création, lecture publique, limite de 1 000 caractères, modification, effacement,
conservation lors d'une modification partielle, droits.
