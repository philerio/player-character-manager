-- Keep completed review records and delivered mail. Only corrections need a player response.
DROP TRIGGER notice_decision;
CREATE TRIGGER notice_decision AFTER INSERT ON character_sheets
WHEN NEW.source='sheet.review' AND NEW.decision='correction'
BEGIN
 INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,payload)
 SELECT player_id,character_id,'review.correction',character_id,NEW.revision,'{}'
 FROM notice_owners WHERE character_id=NEW.character_id;
END;

DELETE FROM notice_events WHERE topic='review.approved' AND message_id IS NULL;
