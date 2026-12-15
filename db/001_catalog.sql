CREATE TABLE IF NOT EXISTS game_rules (
  version integer PRIMARY KEY,
  config jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS items (
  kind text PRIMARY KEY,
  config jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS maps (
  size text PRIMARY KEY,
  width integer NOT NULL,
  height integer NOT NULL,
  CHECK (width BETWEEN 160 AND 480 AND height BETWEEN 90 AND 270)
);

INSERT INTO game_rules VALUES (1, '{
  "palette": ["red","blue","green","white","black","yellow","orange"],
  "theme":"Le bureau", "turnMs":60000, "heartbeatMs":5000, "absenceMs":15000,
  "emptyMs":600000, "suddenDeathMs":1800000, "suddenDeathDamage":5,
  "width":7, "height":8, "hp":100, "maxSteps":8, "climb":3, "fallDamage":5, "maxWind":8
}') ON CONFLICT DO NOTHING;
INSERT INTO items VALUES
 ('pistol','{"stock":null,"damage":40}'),
 ('rocket','{"stock":3,"damage":65,"minPower":10,"maxPower":100,"radius":18,"crater":11}')
ON CONFLICT DO NOTHING;
INSERT INTO maps VALUES
 ('small',160,90), ('medium',240,135), ('large',320,180), ('giant',480,270)
ON CONFLICT DO NOTHING;
