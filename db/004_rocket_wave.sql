-- Reprendre uniquement l’ancien rayon par défaut. Conserver les autres réglages.
UPDATE game_rules
SET physics = jsonb_set(physics, '{rocket,waveRadius}', '9'::jsonb)
WHERE version = 1 AND physics #> '{rocket,waveRadius}' = '14'::jsonb;
