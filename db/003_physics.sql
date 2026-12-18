-- Un seul catalogue par serveur. Garder la forme stricte de Rules pour les adaptateurs V2.
ALTER TABLE game_rules ADD COLUMN physics jsonb;
UPDATE game_rules SET physics = '{
  "version": 2, "fallHeights": 4, "waveMs": 180,
  "rocket": { "waveRadius": 14, "push": 10, "lift": 5 },
  "grenade": { "waveRadius": 11, "push": 7, "lift": 3 },
  "fuseMs": 3000, "pistol": { "recoil": 3 }
}'::jsonb WHERE version = 1;
