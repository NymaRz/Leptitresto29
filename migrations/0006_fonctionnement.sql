-- Renforcement du fonctionnement :
-- * anti-doublon : un même envoi (request_id) ne crée jamais deux commandes ou deux réservations ;
-- * suivi : heure du dernier changement de statut d'une commande (vue Cuisine, suivi client).

ALTER TABLE orders ADD COLUMN request_id TEXT;
ALTER TABLE orders ADD COLUMN status_at TEXT;
ALTER TABLE reservations ADD COLUMN request_id TEXT;

CREATE UNIQUE INDEX orders_request ON orders(user_id, request_id) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX reservations_request ON reservations(user_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX orders_user_date ON orders(user_id, date);
