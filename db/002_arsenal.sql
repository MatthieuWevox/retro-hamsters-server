-- Conserver les réglages locaux de dégâts, de relief et de temps des installations existantes.
UPDATE game_rules
SET config = config || '{"defaultWeapon":"rocket","burrowChance":30,"jumpHeight":16,"jumpDistance":16}'::jsonb
WHERE version = 1;

UPDATE items SET config = config || '{"stock":null}'::jsonb WHERE kind = 'rocket';
UPDATE items SET config = config || '{"stock":10}'::jsonb WHERE kind = 'pistol';
INSERT INTO items (kind, config) VALUES
  ('grenade', '{"stock":null,"damage":55,"minPower":10,"maxPower":100,"radius":15,"bounces":2}');
