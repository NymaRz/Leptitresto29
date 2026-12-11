-- Photo facultative pour chaque produit de la carte (déposée par l'administrateur).
ALTER TABLE products ADD COLUMN image TEXT;
ALTER TABLE products ADD COLUMN object_key TEXT;
