-- Allergènes des produits : liste JSON des 14 allergènes majeurs (règlement UE 1169/2011).
-- NULL = pas encore renseigné (rien n'est affiché sur le site), [] = vérifié, aucun des 14.
ALTER TABLE products ADD COLUMN allergens TEXT;

-- Exposition : photo reprise d'un burger de la planche (un burger de la semaine passé), une seule fois par burger.
ALTER TABLE exhibits ADD COLUMN cutout_id TEXT;
CREATE UNIQUE INDEX exhibits_cutout ON exhibits(cutout_id) WHERE cutout_id IS NOT NULL;

-- Compteur de visites maison : un total par jour et par mesure (visites, appels, itinéraires…),
-- sans cookie, sans adresse IP ni aucune donnée personnelle.
CREATE TABLE visit_stats (
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric)
);
