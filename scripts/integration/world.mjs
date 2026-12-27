import assert from "node:assert/strict";

// Each generated row belongs to a real character. Generate a busy world first,
// then grow just one character so the two costs can be measured separately.
const stamp = "'2026-10-14T12:00:00.000Z'";
const numbers = (n) =>
  "WITH RECURSIVE counts(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM counts WHERE n<=" +
  (n - 1) +
  ") ";
const rows = (sql, amount, target) =>
  numbers(amount) +
  sql +
  " FROM characters c CROSS JOIN counts WHERE " +
  target;
const records = (kind, idKey, body, amount, target) => {
  const key = "'" + kind + "-'||c.id||'-'||n";
  const base = kind === "hex" ? "'land-'||c.id" : "NULL";
  return rows(
    `INSERT INTO records(kind,id,character_id,territory_id,hex_key,updated_at,data)
 SELECT '${kind}',${key},c.id,${base},${kind === "hex" ? "CAST(n AS TEXT)" : "NULL"},${stamp},
 json_object('${idKey}',${key},'characterId',c.id,'createdAt',${stamp},'updatedAt',${stamp},${body})`,
    amount,
    target,
  );
};

export async function populate(db, busy = false) {
  const target = busy ? "c.id='player-character'" : "c.id<>'player-character'";
  const queries = busy
    ? []
    : [
        numbers(98) +
          `INSERT INTO players(id,email,role,active,password_salt,password_hash,data)
    SELECT 'user-'||n,'user-'||n||'@example.test','player',1,password_salt,password_hash,
    json_set(data,'$.playerId','user-'||n,'$.displayName','Guild member '||n,'$.email','user-'||n||'@example.test')
    FROM players CROSS JOIN counts WHERE id='player'`,
        numbers(497) +
          `INSERT INTO characters(id,player_id,active,data)
    SELECT 'world-'||n,'user-'||(1+((n-1)%98)),1,json_set(data,'$.characterId','world-'||n,'$.playerId','user-'||(1+((n-1)%98)),'$.name','Warrior '||n,
    '$.class',CASE WHEN n%10=0 THEN 'Cleric' ELSE 'Fighter' END)
    FROM characters CROSS JOIN counts WHERE id='other-character'`,
        `INSERT INTO territories(id,character_id,active,data)
    SELECT 'land-'||id,id,1,json_object('territoryId','land-'||id,'characterId',id,'name','Land '||id,'active',json('true'),'hexNumber','100','population',0,'createdAt',${stamp})
    FROM characters`,
        `INSERT INTO character_sheets(character_id,revision,name,fields,source,actor_id,actor_role,command_id)
          SELECT id,2,json_extract(data,'$.name'),json_object(
          'strength',16,'intelligence',12,'wisdom',13,'dexterity',14,'constitution',15,'charisma',10,
          'race','Human','alignment','Lawful Good','currentHp',7,'maximumHp',9,'armorClass',0,
          'secondarySkills','Forester','weaponProficiencies',CASE WHEN json_extract(data,'$.class')='Cleric' THEN 'Footman’s mace' ELSE 'Longsword' END),'sheet.update',player_id,'player','fixture-'||id FROM characters WHERE id LIKE 'world-%'`,
        `INSERT INTO character_classes SELECT character_id,2,slot,label,level,kind,xp FROM character_classes WHERE revision=1 AND character_id LIKE 'world-%'`,
        `INSERT INTO command_receipts SELECT actor_id,command_id,source,character_id,lower(hex(randomblob(32))),json_object('ok',json('true'),'characterId',character_id,'revision',2,'changes',json(fields)),saved_at FROM character_sheets WHERE revision=2 AND character_id LIKE 'world-%'`,
      ];
  queries.push(
    records(
      "journal",
      "entryId",
      `'playerId',c.player_id,'title','Log '||n,'category','Travel','notes','Report '||n||': '||replace(hex(zeroblob(4)),'0','The company has crossed the river and made camp. ')`,
      busy ? 500 : 20,
      target,
    ),
    records(
      "retainer",
      "retainerId",
      `'name','Guard '||n,'type','individual','role','Guard','level',1,'wageGp',5,'wageFrequency','monthly','costCoin','gp','active',json('true'),'status','active'`,
      busy ? 150 : 10,
      target,
    ),
    records(
      "hex",
      "hexId",
      `'territoryId','land-'||c.id,'hexNumber',CAST(n AS TEXT),'title','Hill '||n,'mapX',n%90+1,'mapY',n%80+1,'contents','Public trail','dmOnlyInformation','Private trail','dmRevealed',json('true')`,
      busy ? 400 : 20,
      target,
    ),
  );
  await db.batch(queries.map((s) => db.prepare(s)));
  const counts = await db
    .prepare(
      `SELECT (SELECT count(*) FROM players WHERE role='player') players,
   (SELECT count(*) FROM characters) characters,(SELECT count(*) FROM territories) territories,
   (SELECT count(*) FROM records WHERE kind='journal') journal,
   (SELECT count(*) FROM records WHERE kind='retainer') retainers,
   (SELECT count(*) FROM records WHERE kind='hex') hexes`,
    )
    .first();
  assert.deepEqual(counts, {
    players: 100,
    characters: 500,
    territories: 501,
    journal: 9980 + (busy ? 500 : 0),
    retainers: 4990 + (busy ? 150 : 0),
    hexes: 9983 + (busy ? 400 : 0),
  });
  console.log("World", counts);
}
