-- Planche des burgers (accueil) : galerie des burgers détourés, réutilisables.
-- Un burger est posé sur la planche quand board_position vaut 1 à 6 (ordre d'affichage), sinon il reste en galerie.

CREATE TABLE burger_cutouts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'Burger de la semaine',
  description TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  price_cents INTEGER,
  product_id TEXT,
  image TEXT NOT NULL,
  object_key TEXT,
  width INTEGER,
  height INTEGER,
  board_position INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX burger_cutouts_board ON burger_cutouts(board_position);
