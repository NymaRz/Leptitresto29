-- Fermetures manuelles (journée entière si time est NULL) et remplissage transmis par la caisse.

CREATE TABLE slot_blocks (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  time TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('all', 'reservation', 'pickup')),
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX slot_blocks_date ON slot_blocks(date);

CREATE TABLE caisse_load (
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  reservations INTEGER NOT NULL DEFAULT 0,
  covers INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, time)
);
