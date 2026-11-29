-- Exposition des burgers de la semaine passés, et photos du restaurant à la place de celles de l'ancien site.

CREATE TABLE exhibits (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  week_of TEXT,
  image TEXT NOT NULL,
  object_key TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX exhibits_week ON exhibits(week_of);

-- Visuels publiés par le restaurant sur Facebook (repris de la fiche de l'Office de tourisme de Fouesnant).
INSERT INTO exhibits (id, title, week_of, image, created_at) VALUES
  ('b7c1e2f0-0001-4a00-9000-000000000001', 'Le Blue Burger', NULL, '/exposition/blue-burger.webp', '2026-11-29T00:00:07Z'),
  ('b7c1e2f0-0001-4a00-9000-000000000002', 'Le Burger Raclette', NULL, '/exposition/burger-raclette.webp', '2026-11-29T00:00:06Z'),
  ('b7c1e2f0-0001-4a00-9000-000000000003', '', NULL, '/exposition/double-cheese-bacon.webp', '2026-11-29T00:00:05Z'),
  ('b7c1e2f0-0001-4a00-9000-000000000004', '', NULL, '/exposition/burger-bacon.webp', '2026-11-29T00:00:04Z'),
  ('b7c1e2f0-0001-4a00-9000-000000000005', '', NULL, '/exposition/burger-oignons.webp', '2026-11-29T00:00:03Z'),
  ('b7c1e2f0-0001-4a00-9000-000000000006', '', NULL, '/exposition/burgers-croustillants.webp', '2026-11-29T00:00:02Z'),
  ('b7c1e2f0-0001-4a00-9000-000000000007', '', NULL, '/exposition/burger-frites.webp', '2026-11-29T00:00:01Z');

-- Carrousel : plus aucune image de l'ancien site.
DELETE FROM slides WHERE object_key IS NULL AND image LIKE '/carousel/%';
INSERT INTO slides (id, title, image, object_key, sort_order) VALUES
  ('c3d4e5f6-0002-4b00-9000-000000000001', 'Burger maison & frites', '/photos/burger-frites.webp', NULL, 10),
  ('c3d4e5f6-0002-4b00-9000-000000000002', 'Le Blue Burger', '/photos/blue-burger.webp', NULL, 20),
  ('c3d4e5f6-0002-4b00-9000-000000000003', 'Le Burger Raclette', '/photos/burger-raclette.webp', NULL, 30);
