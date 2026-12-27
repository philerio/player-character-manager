import { openDiplomacy } from "./openDiplomacy";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import {
  overviewPageSize,
  type CharacterOverview,
} from "../../shared/characterOverview";
import { coinValueInCopper, purseValueInCopper } from "../../shared/coins";
import { postSheetAction, type SheetCharacter } from "../google-sheets-api";
import type { CharacterSection } from "../app/core";
import { Advancement } from "./Advancement";
import { FinancialOversight } from "./FinancialOversight";

export function useOverview(
  actor: string,
  characters: SheetCharacter[],
  matches: SheetCharacter[],
  visible: number,
) {
  const [book, save] = useState<{
    actor: string;
    rows: Map<string, CharacterOverview>;
    failed: Set<string>;
  }>({ actor: "", rows: new Map(), failed: new Set() });
  const page = actor
    ? JSON.stringify(matches.slice(0, visible).map((c) => c.characterId))
    : "";
  useEffect(() => {
    if (!actor || !page) return;
    const ids: string[] = JSON.parse(page);
    let current = true;
    // Coalesce search keystrokes. Read only the displayed records. Each
    // request is bounded even when the DM expands a large campaign.
    const timer = setTimeout(async () => {
      const rows = new Map<string, CharacterOverview>(),
        failed = new Set<string>();
      for (let i = 0; current && i < ids.length; i += overviewPageSize) {
        const characterIds = ids.slice(i, i + overviewPageSize);
        try {
          const data = await postSheetAction("character.overview", {
            characterIds,
          });
          for (const item of data.summaries) rows.set(item.characterId, item);
          for (const id of characterIds) if (!rows.has(id)) failed.add(id);
        } catch {
          for (const id of characterIds) failed.add(id);
        }
        if (current)
          save({ actor, rows: new Map(rows), failed: new Set(failed) });
      }
    }, 100);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [actor, page, characters]);
  return (c: SheetCharacter) => {
    const item =
      actor === book.actor ? book.rows.get(c.characterId) : undefined;
    if (
      item?.playerId === c.playerId &&
      (c.sheetRevision === undefined || item.sheetRevision === c.sheetRevision)
    )
      return item;
    if (item || book.failed.has(c.characterId)) return null;
    return undefined;
  };
}

const format = (value: number | null) =>
  value === null ? "—" : value.toLocaleString();
export function OverviewStats({
  data,
}: {
  data: CharacterOverview | null | undefined;
}) {
  if (!data)
    return (
      <p className="pc-summary-message">
        {data === undefined
          ? "Loading character information…"
          : "Character information unavailable. Refresh the roster."}
      </p>
    );
  const lands = data.territories;
  return (
    <dl className="pc-summary">
      <div>
        <dt>HP</dt>
        <dd>
          {format(data.currentHp)} / {format(data.maximumHp)}
        </dd>
      </div>
      <div>
        <dt>AC</dt>
        <dd>{format(data.armorClass)}</dd>
      </div>
      <div>
        <dt>Wallet</dt>
        <dd>
          {data.wallet
            ? Object.entries(data.wallet)
                .filter(([, v]) => v !== 0)
                .map(([coin, v]) => format(v) + " " + coin)
                .join(" · ") || "0 gp"
            : "Unopened"}
        </dd>
      </div>
      <div>
        <dt>Territory</dt>
        <dd>
          {lands.length
            ? lands[0].name +
              (lands.length > 1 ? " +" + (lands.length - 1) : "")
            : "None"}
        </dd>
      </div>
      <div>
        <dt>Factions</dt>
        <dd>
          <button
            type="button"
            className="text-button"
            onClick={() => openDiplomacy({ characterId: data.characterId })}
          >
            View diplomacy
          </button>
        </dd>
      </div>
    </dl>
  );
}
export function RecordDetails({
  characterId,
  data,
  name,
  owner,
  manage,
  edit,
  close,
  detail,
}: {
  data: CharacterOverview | null | undefined;
  characterId: string;
  name: string;
  owner: string;
  manage: (target: CharacterSection) => void;
  edit: () => void;
  close: () => void;
  detail: string;
}) {
  const wallet = data?.wallet;
  return (
    <section className="pc-information" aria-label={"Details for " + name}>
      <div className="pc-info-head">
        <h3>
          {name} · {owner}
        </h3>
        <button type="button" className="roster-back" onClick={close}>
          Back to characters
        </button>
      </div>
      {detail && <p>{detail}</p>}
      {data && (
        <div className="pc-info-grid">
          <section>
            <h4>Character</h4>
            <p>
              {data.race || "Race not recorded"} ·{" "}
              {data.alignment || "Alignment not recorded"}
            </p>
            {data.classes.map((k, i) => (
              <p key={i}>
                {k.label || "Class not recorded"} · Level {format(k.level)} ·{" "}
                {k.xp === null ? "XP not recorded" : format(k.xp) + " XP"}
              </p>
            ))}
            <p>Active conditions · {data.conditions.join(", ") || "None"}</p>
          </section>
          <section>
            <h4>Finances</h4>
            {wallet ? (
              <>
                <p>
                  {Object.entries(wallet)
                    .map(([coin, v]) => format(v) + " " + coin)
                    .join(" · ")}
                </p>
                <p>
                  Total value ·{" "}
                  {(
                    purseValueInCopper(wallet) / coinValueInCopper.gp
                  ).toLocaleString(undefined, {
                    maximumFractionDigits: 3,
                  })}{" "}
                  gp
                </p>
              </>
            ) : (
              <p>Open wallet tools to verify the starting balance.</p>
            )}
            <p>
              Open payment requests and obligations ·{" "}
              {format(data.openObligations)}
            </p>
          </section>
          <section>
            <h4>Territories</h4>
            {data.territories.length ? (
              data.territories.map((t, i) => (
                <p key={i}>
                  {t.name}
                  {t.hex && " · Hex " + t.hex}
                  {t.population !== null &&
                    " · Population " + format(t.population)}
                </p>
              ))
            ) : (
              <p>No territory assigned.</p>
            )}
          </section>
          <section>
            <h4>People and affiliations</h4>
            <p>
              Hirelings · {data.hirelings} &nbsp; Fighting forces ·{" "}
              {data.forces}
            </p>
            <button
              type="button"
              className="secondary-action"
              onClick={() => openDiplomacy({ characterId })}
            >
              Factions and agreements
            </button>
          </section>
        </div>
      )}
      <h4>Manage records</h4>
      <Advancement key={characterId} characterId={characterId} />
      <FinancialOversight
        key={"funds-" + characterId}
        characterId={characterId}
      />
      <p>
        Opening a tool may resume your saved work for {name}. Wallet and
        territory tools can initialize an unopened purse.
      </p>
      <div className="pc-info-tools">
        <button type="button" className="roster-preview" onClick={edit}>
          Name and portrait <ArrowRight />
        </button>
        {(
          [
            ["wallet", "Wallet tools"],
            ["journal", "Journal"],
            ["retainers", "Hirelings"],
            ["territories", "Territories"],
            ["record-status", "Data and saves"],
          ] as const
        ).map(([section, label]) => (
          <button
            key={section}
            type="button"
            data-tool={section}
            className="roster-preview"
            onClick={() => manage(section)}
          >
            {label}
            <ArrowRight />
          </button>
        ))}
      </div>
    </section>
  );
}
