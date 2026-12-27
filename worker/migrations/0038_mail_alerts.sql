-- 05.10. One preference set per login. No addresses, device tokens or message text.
CREATE TABLE mail_alert_preferences (
 player_id TEXT PRIMARY KEY REFERENCES players(id),
 version INTEGER NOT NULL CHECK(version>0),
 banners INTEGER NOT NULL CHECK(banners IN (0,1)),
 topics INTEGER NOT NULL CHECK(topics BETWEEN 0 AND 255)
) STRICT;

-- Delivery order can differ from message order. Capture only the first
-- visible delivery, in the same transaction. Do not replay historical mail.
CREATE TABLE mail_alert_events (
 player_id TEXT NOT NULL REFERENCES mail_alert_preferences(player_id),
 seq INTEGER NOT NULL CHECK(seq>0),
 message_id INTEGER NOT NULL,
 pref_version INTEGER NOT NULL CHECK(pref_version>0),
 PRIMARY KEY(player_id,seq),
 UNIQUE(message_id,player_id),
 FOREIGN KEY(message_id,player_id) REFERENCES mail_deliveries(message_id,player_id)
) STRICT;
CREATE TRIGGER mail_alert_insert AFTER INSERT ON mail_deliveries
WHEN NEW.version=1
BEGIN
 INSERT INTO mail_alert_events(player_id,seq,message_id,pref_version)
 SELECT NEW.player_id,coalesce((SELECT max(seq) FROM mail_alert_events WHERE player_id=NEW.player_id),0)+1,NEW.message_id,p.version
 FROM mail_alert_preferences p WHERE p.player_id=NEW.player_id AND p.topics<>0;
END;
CREATE TRIGGER mail_alert_release AFTER UPDATE OF delivered_ms ON mail_deliveries
WHEN NEW.version=1 AND OLD.delivered_ms IS NULL
BEGIN
 INSERT INTO mail_alert_events(player_id,seq,message_id,pref_version)
 SELECT NEW.player_id,coalesce((SELECT max(seq) FROM mail_alert_events WHERE player_id=NEW.player_id),0)+1,NEW.message_id,p.version
 FROM mail_alert_preferences p WHERE p.player_id=NEW.player_id AND p.topics<>0;
END;
