import { useState, useEffect, useRef } from "react";
import type {
  ManagedPC,
  ManagedOwner,
  RosterReport,
  RosterChange,
  RosterChoice,
  Disposition,
} from "../../shared/rosterAdmin";
import { postSheetAction, type SheetPlayer } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import "./RosterAdministration.css";

type Props = {
  playerId?: string;
  players: SheetPlayer[];
  refresh: (confirmation?: string) => Promise<void>;
  done: (message: string) => void;
};
type Edit = {
  owner: ManagedOwner;
  pc?: ManagedPC;
  operation: RosterChange["operation"];
};
const labels = {
  archive: "Archive",
  restore: "Restore",
  delete: "Delete",
  reassign: "Reassign",
};
const title = (e: Edit) =>
  e.operation === "characters"
    ? "Manage character"
    : labels[e.operation] + " player";
export function RosterAdministration({
  playerId,
  players,
  refresh,
  done,
}: Props) {
  const [report, show] = useState<RosterReport>();
  const [error, fail] = useState("");
  const [attempt, reload] = useState(0);
  const [edit, choose] = useState<Edit>();
  const [busy, wait] = useState(false);
  const [result, tell] = useState("");
  useEffect(() => {
    let live = true;
    const session = captureSession();
    show(undefined);
    fail("");
    choose(undefined);
    void postSheetAction("roster.list", { playerId }).then(
      (r) => {
        if (live && session.current()) show(r);
      },
      (e) => {
        if (live && session.current())
          fail(errorMessage(e, "Could not check the roster."));
      },
    );
    return () => {
      live = false;
    };
  }, [playerId, attempt]);
  return (
    <section
      className="roster-admin"
      aria-label={playerId ? "Player and character access" : "Archive"}
    >
      {error && <p role="alert">{error}</p>}
      {result && <p role="status">{result}</p>}
      {!report && !error && <p role="status">Checking records…</p>}
      {edit && report ? (
        <ChangePlan
          key={edit.pc?.id || edit.owner.id}
          edit={edit}
          players={players}
          busy={busy}
          cancel={() => {
            choose(undefined);
            fail("");
          }}
          save={async (input) => {
            if (busy) return;
            const session = captureSession();
            wait(true);
            fail("");
            try {
              await postSheetAction("roster.change", {
                ...input,
                generation: report.generation,
              });
              session.check();
              let message =
                "Saved roster changes for " +
                (edit.pc?.name || edit.owner.name) +
                ".";
              try {
                await refresh(message);
              } catch {
                message += " Refresh Players to update this list.";
              }
              if (session.current()) {
                window.dispatchEvent(new Event("pcm-decisions-changed"));
                tell(message);
                choose(undefined);
                reload((n) => n + 1);
                done(message);
              }
            } catch (e) {
              if (session.current())
                fail(
                  errorMessage(
                    e,
                    "Refresh the list and check the records before retrying.",
                  ),
                );
            } finally {
              wait(false);
            }
          }}
        />
      ) : (
        <>
          {report && !report.owners.length && (
            <p>
              {playerId
                ? "This player is no longer available."
                : "No archived players or characters."}
            </p>
          )}
          {report?.owners.map((owner) => (
            <div key={owner.id} className="roster-owner">
              {!playerId && (
                <h3>
                  {owner.name} ·{" "}
                  {owner.state === "deleted"
                    ? "Former player"
                    : owner.state === "archived"
                      ? "Archived player"
                      : "Active player"}
                </h3>
              )}
              {owner.characters.map((pc) => (
                <div key={pc.id} className="roster-action-line">
                  <div>
                    <strong>{pc.name}</strong>
                    {pc.archived && " · Archived"}
                    {owner.characters.some(
                      (o) => o !== pc && o.name === pc.name,
                    ) && <small> · {pc.id}</small>}
                  </div>
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => {
                      tell("");
                      choose({ owner, pc, operation: "characters" });
                    }}
                  >
                    Manage PC
                  </button>
                </div>
              ))}
              {owner.state !== "deleted" &&
                (playerId || owner.state === "archived") && (
                  <div className="roster-action-line">
                    <button
                      type="button"
                      className="secondary-action"
                      onClick={() =>
                        choose({
                          owner,
                          operation:
                            owner.state === "archived" ? "restore" : "archive",
                        })
                      }
                    >
                      {owner.state === "archived"
                        ? "Restore player"
                        : "Archive player"}
                    </button>
                    <button
                      type="button"
                      className="secondary-action retirement"
                      onClick={() => choose({ owner, operation: "delete" })}
                    >
                      Delete player
                    </button>
                  </div>
                )}
            </div>
          ))}
        </>
      )}
      {(error || !edit) && (
        <button
          className="secondary-action"
          type="button"
          disabled={busy}
          onClick={() => reload((n) => n + 1)}
        >
          Refresh records
        </button>
      )}
    </section>
  );
}

function ChangePlan({
  edit,
  players,
  busy,
  cancel,
  save,
}: {
  edit: Edit;
  players: SheetPlayer[];
  busy: boolean;
  cancel: () => void;
  save: (input: Omit<RosterChange, "generation">) => Promise<void>;
}) {
  const { owner, pc, operation } = edit;
  const [choices, set] = useState<Record<string, RosterChoice>>({});
  const [reason, note] = useState("");
  const [confirmation, type] = useState("");
  const [review, check] = useState(false);
  const lock = useRef(false);
  const [commandId, renew] = useState(() => crypto.randomUUID());
  const target = pc?.name ?? owner.name;
  const records = pc ? [pc] : owner.characters;
  const changes = records.flatMap((c) =>
    choices[c.id] ? [choices[c.id]] : [],
  );
  const playersAvailable = players.filter(
    (p) => p.active && p.role === "player" && p.playerId !== owner.id,
  );
  const name = (p: SheetPlayer) =>
    (p.displayName || p.playerId) +
    (playersAvailable.some((q) => q !== p && q.displayName === p.displayName)
      ? " · " + p.playerId
      : "");
  const recipient = (id?: string) =>
    playersAvailable.find((p) => p.playerId === id);
  const change = (c: ManagedPC, action?: Disposition, to?: string) => {
    const next = { ...choices };
    if (action)
      next[c.id] = {
        id: c.id,
        version: c.version,
        action,
        ...(to ? { to } : {}),
      };
    else delete next[c.id];
    set(next);
  };
  const block = (c: ManagedPC) => {
    const action = choices[c.id]?.action;
    if (c.commitment) return "Resolve active " + c.commitment + " first.";
    if (action === "delete") return c.deleteBlock;
    if (operation === "delete" && c.transferBlock) return c.transferBlock;
    if (action === "reassign")
      return (
        c.transferBlock ||
        (!playersAvailable.length ? "No other active player is available." : "")
      );
    return "";
  };
  const valid =
    reason.trim() &&
    (operation === "restore" || records.length === changes.length) &&
    records.every((c) => !block(c)) &&
    changes.every((c) => c.action !== "reassign" || !!recipient(c.to));
  const deleting =
    operation === "delete" || changes.some((c) => c.action === "delete");
  return (
    <fieldset disabled={busy} className="roster-plan">
      <legend>
        {review ? "Confirm changes" : title(edit)} · {target}
      </legend>
      {operation === "restore" ? (
        <p>
          Restore access for {owner.name}. Choose any characters to bring back
          with this account.
        </p>
      ) : (
        !pc && (
          <p>
            {labels[operation as "archive" | "delete"]} {owner.name} and end all
            their sessions. Choose what happens to each PC.
          </p>
        )
      )}
      {records.map((c) => {
        const choice = choices[c.id],
          to = recipient(choice?.to);
        return (
          <div className="roster-plan-pc" key={c.id}>
            <strong>{c.name}</strong>
            {c.archived && " · Archived"}
            {records.some((other) => other !== c && other.name === c.name) && (
              <small> · {c.id}</small>
            )}
            {review ? (
              <p>
                {choice
                  ? labels[choice.action] + (to ? " to " + name(to) : "")
                  : "Keep archived"}
              </p>
            ) : operation === "restore" ? (
              <label>
                <input
                  type="checkbox"
                  checked={!!choice}
                  onChange={(e) =>
                    change(c, e.target.checked ? "restore" : undefined)
                  }
                />{" "}
                Restore character
              </label>
            ) : (
              <>
                <select
                  aria-label={"Action for " + c.name}
                  value={choice?.action || ""}
                  onChange={(e) => change(c, e.target.value as Disposition)}
                >
                  <option value="">Choose an action</option>
                  {(!c.archived || !pc) && (
                    <option value="archive">
                      {c.archived ? "Keep archived" : "Archive"}
                    </option>
                  )}
                  {pc && c.archived && owner.state === "active" && (
                    <option value="restore">Restore</option>
                  )}
                  <option value="reassign">Reassign</option>
                  <option value="delete">Delete</option>
                </select>
                {choice?.action === "reassign" && (
                  <select
                    aria-label={"New owner for " + c.name}
                    value={choice.to || ""}
                    onChange={(e) => change(c, "reassign", e.target.value)}
                  >
                    <option value="">Select an active player</option>
                    {playersAvailable.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {name(p)}
                      </option>
                    ))}
                  </select>
                )}
                {block(c) && <p role="alert">{block(c)}</p>}
              </>
            )}
          </div>
        );
      })}
      {changes.some((c) => c.action === "reassign") && (
        <p>
          The new player receives the character, sheet, journal, purse,
          hirelings and lands. Personal mail stays with its account. Discord
          thread routing is cleared.
        </p>
      )}
      {changes.some((c) => c.action === "archive") && (
        <p>
          Archived PCs leave play. Their records and balances remain available
          for restoration or reassignment.
        </p>
      )}
      {changes.some((c) =>
        ["archive", "delete", "reassign"].includes(c.action),
      ) && (
        <p>
          Shared treasury permissions for affected PCs end. Review pending
          events and save any outstanding work first.
        </p>
      )}
      {deleting && (
        <p role="alert">
          Deletion is permanent in the app. Historical records and links are
          retained. An archived PC whose player is deleted will need a new owner
          to return.
        </p>
      )}
      {review ? (
        <>
          <p>Reason · {reason}</p>
          <label>
            Type <strong>{target}</strong> to confirm
            <input
              autoComplete="off"
              value={confirmation}
              onChange={(e) => type(e.target.value)}
            />
          </label>
        </>
      ) : (
        <label>
          DM reason
          <input
            value={reason}
            onChange={(e) => note(e.target.value)}
            maxLength={300}
          />
        </label>
      )}
      <div className="roster-action-line">
        <button type="button" className="secondary-action" onClick={cancel}>
          Cancel
        </button>
        {review ? (
          <>
            <button
              type="button"
              className="secondary-action"
              onClick={() => {
                type("");
                renew(crypto.randomUUID());
                check(false);
              }}
            >
              Edit choices
            </button>
            <button
              type="button"
              className="primary-action"
              disabled={!valid || confirmation !== target}
              onClick={async () => {
                if (lock.current) return;
                lock.current = true;
                try {
                  await save({
                    commandId,
                    playerId: owner.id,
                    operation,
                    changes,
                    reason: reason.trim(),
                    confirmation,
                  });
                } finally {
                  lock.current = false;
                }
              }}
            >
              {busy
                ? "Saving…"
                : deleting
                  ? "Confirm permanent deletion"
                  : "Confirm changes"}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="primary-action"
            disabled={!valid}
            onClick={() => check(true)}
          >
            Review changes
          </button>
        )}
      </div>
    </fieldset>
  );
}
