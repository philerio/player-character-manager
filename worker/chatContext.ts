import { ApiError } from "./errors";
import type { CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";
import type { Proprietor } from "../shared/settlement";

// Select only the published name, including after departure. Do not use the
// DM's linked contact as a fallback when a proprietor has no public name.
export async function visitorNames(access: CampaignReader, threads: string[]) {
  const names = new Map<string, string>();
  if (!threads.length) return names;
  const { results } = await access.db
    .prepare(
      `
 SELECT d.thread,json_extract(e.value,'$.profile.name') AS public_name
 FROM geo_dialogue_lines d
 JOIN geo_directory_revisions r ON r.site_id=d.site_id AND r.version=d.directory_version
 JOIN json_each(r.details,'$.panorama.entries') e ON json_extract(e.value,'$.id')=d.service_id
 WHERE d.player_id=? AND d.revision=1 AND d.thread IN (SELECT value FROM json_each(?))`,
    )
    .bind(access.player.id, JSON.stringify(threads))
    .all<{ thread: string; public_name: string | null }>();
  for (const row of results)
    if (row.public_name) names.set(row.thread, row.public_name);
  return names;
}

// Read the directory revision at the start of the exchange. Neither travel,
// a later map edit nor a namesake at another business can change the speaker.
export async function chatContexts(access: CampaignReader, threads: string[]) {
  if (access.player.role !== "dm")
    throw new ApiError(403, "DM access required.");
  if (!threads.length) return [];
  const { results } = await access.db
    .prepare(
      `
 SELECT d.thread,d.place,d.speaker,d.character_id,d.player_id,o.name,
 json_extract(r.details,'$.hexId') hexId,json_extract(r.details,'$.cellKey') cellKey,
 json_extract(e.value,'$.type') service,json_extract(e.value,'$.npcName') linkedName,
 coalesce(json_extract(e.value,'$.npcId'),link.npc_id) npcId,json_extract(e.value,'$.profile') profile, n.name sheetName,json_extract(a.assignment,'$.profile') sheetProfile
 FROM geo_dialogue_lines d JOIN notice_owners o USING(character_id,player_id)
 JOIN geo_directory_revisions r ON r.site_id=d.site_id AND r.version=d.directory_version
 LEFT JOIN json_each(r.details,'$.panorama.entries') e ON json_extract(e.value,'$.id')=d.service_id
 LEFT JOIN npc_chat_links link ON link.first_line=d.id AND link.dm_id=?
 LEFT JOIN npc_sources a ON a.npc_id=coalesce(json_extract(e.value,'$.npcId'),link.npc_id) AND a.dm_id=?
 LEFT JOIN mail_npcs n ON n.id=a.npc_id
 WHERE d.thread IN (SELECT value FROM json_each(?)) AND d.revision=1`,
    )
    .bind(access.player.id, access.player.id, JSON.stringify(threads))
    .all<Row>();
  if (results.length)
    access.requireCurrent(
      `NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
 SELECT 1 FROM notice_owners o WHERE o.character_id=json_extract(j.value,'$[0]') AND o.player_id=json_extract(j.value,'$[1]')))`,
      JSON.stringify(results.map((r) => [r.character_id, r.player_id])),
    );
  return results.map((r) => {
    const profile: Proprietor | undefined =
      r.profile || r.sheetProfile
        ? {
            ...(r.sheetProfile ? JSON.parse(r.sheetProfile) : {}),
            ...(r.profile ? JSON.parse(r.profile) : {}),
          }
        : undefined;
    const npc =
      profile?.name ||
      r.sheetName ||
      r.linkedName ||
      (r.service === "Person" ? r.speaker : undefined);
    return {
      thread: r.thread,
      characterId: r.character_id,
      character: r.name,
      place: r.place,
      speaker: r.speaker,
      service: r.service ?? r.speaker ?? "Local ruling",
      hexId: r.hexId,
      cellKey: r.cellKey ?? undefined,
      location: [r.hexId?.split("/").at(-1), r.cellKey]
        .filter(Boolean)
        .join(" · "),
      npc,
      npcId: r.npcId ?? undefined,
      profile,
    };
  });
}
export async function chatContext(access: CampaignReader, thread: string) {
  const [detail] = await chatContexts(access, [thread]);
  if (!detail) throw new ApiError(403, "Conversation unavailable.");
  return detail;
}
export function routeLabel(
  detail: Awaited<ReturnType<typeof chatContexts>>[number],
) {
  return [
    detail.location,
    detail.npc !== detail.speaker ? detail.npc : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}
