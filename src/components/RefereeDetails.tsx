import { useState } from "react";
import { localPosition } from "../../shared/geography";
import {
  terrains,
  landmarks,
  type MapSymbols,
  type WorldFact,
} from "../../shared/knowledge";
import { samePlace, type Place } from "../../shared/presence";
import { postSheetAction } from "../google-sheets-api";
import type { AtlasHex } from "../app/worldAtlas";
import { campaignDate } from "../app/campaignClock";
import type { PresenceModel } from "./WorldPresence";

type Props = {
  hex: AtlasHex;
  model: PresenceModel;
  facts: WorldFact[];
  at?: string;
  reload: (message: string) => void;
};
type Edit = { kind: "fact"; fact?: WorldFact } | { kind: "report" };

export function RefereeDetails({ hex, model: m, facts, reload, at }: Props) {
  const [edit, setEdit] = useState<Edit>();
  const [busy, setBusy] = useState(false);
  const [error, showError] = useState("");
  const character = m.pc,
    record = m.record;
  const hexId = hex.hexId!;
  async function save(change: () => Promise<unknown>, message: string) {
    if (busy) return;
    setBusy(true);
    showError("");
    try {
      await change();
      setEdit(undefined);
      reload(message);
    } catch (e) {
      showError(
        e instanceof Error
          ? e.message
          : "Check the saved details and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  function choose(next?: Edit) {
    showError("");
    setEdit(next);
  }
  const regional =
    record?.current?.hexId === hexId &&
    !record.current.cellKey &&
    !record.current.siteId;
  return (
    <div className="sight-dm">
      {error && <p role="alert">{error}</p>}
      {edit ? (
        <DetailForm
          key={edit.kind}
          hex={hex}
          characterName={character?.name}
          edit={edit}
          at={at}
          busy={busy}
          cancel={() => choose()}
          submit={(
            place,
            description,
            source,
            date,
            activity,
            observable,
            symbols,
          ) => {
            if (edit.kind === "report" && record)
              void save(
                () =>
                  postSheetAction("world.report", {
                    characterId: record.characterId,
                    place,
                    description,
                    source,
                    date,
                  }),
                "Report recorded for " + character?.name + ".",
              );
            else if (edit.kind === "fact") {
              if (!edit.fact && facts.some((f) => samePlace(f.place, place))) {
                showError(
                  "This position already has a description. Cancel and edit the existing one.",
                );
                return;
              }
              void save(
                () =>
                  postSheetAction("world.fact", {
                    place,
                    description,
                    activity,
                    ...symbols,
                    observable,
                    expectedVersion: edit.fact?.version ?? 0,
                  }),
                "Local detail saved.",
              );
            }
          }}
        />
      ) : (
        <>
          {regional && !at && (
            <p>
              Choose what {character?.name} can see this visit. Ending
              visibility keeps the last observation.
            </p>
          )}
          {!at && facts.length === 0 && <p>No local details recorded.</p>}
          {facts.map((f) => {
            const choice = f.choice;
            return (
              <div className="sight-fact" key={f.version}>
                <strong>
                  {f.place.cellKey ? "Subhex " + f.place.cellKey : hex.name}
                </strong>
                <small>
                  {" "}
                  ·{" "}
                  {f.discovery?.mode === "mapped"
                    ? "Site on map"
                    : f.discovery?.mode === "passage"
                      ? "Settlement on passage"
                      : f.discovery?.mode === "scout"
                        ? "Site found by scouts"
                        : f.observable
                          ? "Observable"
                          : "DM only"}
                </small>
                <p>{f.description}</p>
                {f.activity && <p>Now · {f.activity}</p>}
                <div className="sight-actions">
                  <button
                    disabled={busy}
                    onClick={() => choose({ kind: "fact", fact: f })}
                  >
                    Edit
                  </button>
                  {record && choice && (f.observable || choice.enabled) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        save(
                          () =>
                            postSheetAction("world.visibility", {
                              characterId: record.characterId,
                              hexId,
                              visit: record.version,
                              factId: f.version,
                              enabled: !choice.enabled,
                              expectedVersion: choice.version,
                            }),
                          choice.enabled
                            ? "Live visibility ended."
                            : "Visible for this visit.",
                        )
                      }
                    >
                      {choice.enabled
                        ? "Stop showing"
                        : "Show to " + character?.name}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {(!at || !facts.length) && (
            <button
              className="sight-add"
              disabled={busy}
              onClick={() => choose({ kind: "fact" })}
            >
              Add local detail
            </button>
          )}
          {record && character && (
            <button
              className="sight-add"
              disabled={busy}
              onClick={() => choose({ kind: "report" })}
            >
              Record report for {character.name}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function DetailForm({
  hex,
  characterName,
  edit,
  at,
  busy,
  cancel,
  submit,
}: {
  hex: AtlasHex;
  characterName?: string;
  edit: Edit;
  at?: string;
  busy: boolean;
  cancel: () => void;
  submit: (
    p: Place,
    description: string,
    source: string,
    date: string,
    activity: string,
    observable: boolean,
    symbols: MapSymbols,
  ) => void;
}) {
  const report = edit.kind === "report";
  const fact = edit.kind === "fact" ? edit.fact : undefined;
  const [precision, setPrecision] = useState(
    fact?.place.siteId ? "site" : report && !at ? "hex" : "cell",
  );
  const [cell, setCell] = useState(fact?.place.cellKey ?? at ?? "");
  const [terrain, setTerrain] = useState(fact?.terrain);
  const [landmark, setLandmark] = useState(fact?.landmark);
  const [description, setDescription] = useState(fact?.description ?? "");
  const [activity, setActivity] = useState(fact?.activity ?? "");
  const [observable, setObservable] = useState(fact?.observable ?? false);
  const [source, setSource] = useState("DM");
  const [date, setDate] = useState(campaignDate);
  const valid = precision !== "cell" || !!localPosition(cell.trim());
  const place = {
    hexId: hex.hexId!,
    ...(precision === "cell"
      ? { cellKey: cell.trim() }
      : precision === "site"
        ? { siteId: hex.siteId }
        : {}),
  };
  return (
    <form
      className="sight-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && description.trim())
          submit(
            place,
            description.trim(),
            source.trim(),
            date.trim(),
            activity.trim(),
            observable,
            precision === "cell" ? { terrain, landmark } : {},
          );
      }}
    >
      <p>
        {report
          ? "Only " +
            characterName +
            " will remember this report. Use Reveal discovery to send an Inbox notice or share a site for travel."
          : "Describe one position. Keep secrets separate from observable text."}
      </p>
      {!at && (
        <label>
          Position
          <select
            name="precision"
            value={precision}
            disabled={!!fact || busy}
            onChange={(e) => setPrecision(e.target.value)}
          >
            {report && <option value="hex">Hex {hex.id}</option>}
            <option value="cell">Three-mile subhex</option>
            {hex.siteId && <option value="site">Inside {hex.name}</option>}
          </select>
        </label>
      )}
      {!at && precision === "cell" && (
        <label>
          Subhex
          <input
            name="cell"
            placeholder="4.4"
            value={cell}
            required
            disabled={!!fact || busy}
            maxLength={7}
            onChange={(e) => setCell(e.target.value)}
          />
        </label>
      )}
      {!valid && cell && (
        <p role="alert">Choose a printed subhex such as 4.4.</p>
      )}
      {precision === "cell" && !report && (
        <>
          <label>
            Terrain
            <select
              name="terrain"
              disabled={busy}
              value={terrain ?? ""}
              onChange={(e) =>
                setTerrain(terrains.find((t) => t === e.target.value))
              }
            >
              <option value="">Unspecified</option>
              {terrains.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Landmark
            <select
              name="landmark"
              disabled={busy}
              value={landmark ?? ""}
              onChange={(e) =>
                setLandmark(landmarks.find((t) => t === e.target.value))
              }
            >
              <option value="">No symbol</option>
              {landmarks.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </>
      )}
      <label>
        {report ? "Report" : "Description"}
        <textarea
          name="description"
          maxLength={500}
          rows={3}
          required
          disabled={busy}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      {report ? (
        <>
          <label>
            Source
            <input
              name="source"
              required
              maxLength={80}
              disabled={busy}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
          </label>
          <label>
            Campaign date
            <input
              name="date"
              required
              maxLength={60}
              disabled={busy}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        </>
      ) : (
        <>
          <label>
            Live activity (optional)
            <textarea
              name="activity"
              maxLength={240}
              rows={2}
              disabled={busy}
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
            />
          </label>
          <label className="sight-check">
            <input
              name="observable"
              type="checkbox"
              checked={observable}
              disabled={busy}
              onChange={(e) => setObservable(e.target.checked)}
            />
            Observable
          </label>
          <p>
            {observable
              ? "Visible at this position and to PCs you choose for this visit. They remember the description and symbols."
              : "DM only. Previous sightings stay in memory."}
          </p>
        </>
      )}
      <div className="sight-actions">
        <button
          type="submit"
          className="atlas-open"
          disabled={
            busy ||
            !valid ||
            !description.trim() ||
            (report && (!source.trim() || !date.trim()))
          }
        >
          {busy ? "Saving…" : report ? "Record report" : "Save detail"}
        </button>
        <button type="button" disabled={busy} onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
