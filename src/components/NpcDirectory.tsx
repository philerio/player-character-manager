import { useEffect, useRef, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import type {
  ContactMode,
  NpcDirectory as Directory,
  NpcInput,
  NpcCard,
  NpcSuggestion,
} from "../../shared/mail";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { rateLabel } from "../../shared/hospitality";

const portraits: Record<string, string> = {
  sage: "🧙",
  noble: "👑",
  guard: "🛡️",
  traveler: "🧝",
};
export function portrait(ref?: string) {
  return ref && Object.hasOwn(portraits, ref) ? portraits[ref] + " " : "";
}
export function signature(n: NpcCard) {
  return portrait(n.portraitRef) + [n.name, n.title].filter(Boolean).join(", ");
}
type Address = { characterId: string; playerId: string; label: string };
export function NpcDirectory({
  addresses,
  back,
  write,
}: {
  addresses: Address[];
  back: () => void;
  write: (npc: NpcSuggestion) => void;
}) {
  const [data, show] = useState<Directory>(),
    [search, filter] = useState(""),
    [selected, select] = useState(""),
    [start, page] = useState(0),
    [pc, choose] = useState(""),
    [status, tell] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [newNpc, create] = useState(false);
  const token = useRef(0),
    heading = useRef<HTMLHeadingElement>(null);
  const match =
    data?.npcs.filter((n) =>
      [n.name, n.title, n.category, n.location, n.service]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ) ?? [];
  const npc = match.find((n) => n.npcId === selected);
  const offset = start < match.length ? start : 0;
  const addr = addresses.find((c) => c.characterId === pc);
  const grant = npc?.grants.find(
    (g) => g.characterId === pc && g.playerId === addr?.playerId,
  );
  const missing = data?.npcs.filter((n) => n.missing) ?? [];
  async function load(
    sync = false,
    save?: () => Promise<{ npcId?: string; message: string }>,
  ) {
    const id = ++token.current,
      session = captureSession();
    wait(true);
    fail("");
    tell("");
    try {
      const result = await save?.();
      session.check();
      const list = sync
        ? await postSheetAction("mail.sync", {})
        : await postSheetAction("mail.directory", {});
      if (token.current !== id || !session.current()) return;
      show(list);
      if (result?.npcId) {
        filter("");
        page(0);
        select(result.npcId);
        create(false);
      }
      tell(
        result?.message ??
          (sync && !list.sync.issue ? "Directory updated." : ""),
      );
    } catch (e) {
      if (token.current === id && session.current())
        fail(errorMessage(e, "Could not refresh the NPC directory."));
    } finally {
      if (token.current === id) wait(false);
    }
  }
  useEffect(() => {
    heading.current?.focus();
    void load();
    return () => {
      token.current++;
    };
  }, []);
  const command = useRef<{ key: string; request: NpcInput } | undefined>(
    undefined,
  );
  return (
    <section className="letter-composer npc-directory">
      <header>
        <button aria-label="Back to inbox" onClick={back}>
          <ArrowLeft size={18} />
        </button>
        <h2 tabIndex={-1} ref={heading}>
          NPC directory
        </h2>
      </header>
      <div className="letter-paper">
        <fieldset disabled={busy}>
          <div className="npc-row">
            <strong>
              {data?.sync.source === "google"
                ? "Google Sheets"
                : "Fictional test directory"}
            </strong>
            <button type="button" onClick={() => void load(true)}>
              <RefreshCw size={15} />
              {!data?.sync.syncedMs && data?.sync.source === "fictional"
                ? "Sync sample NPCs"
                : "Sync now"}
            </button>
            <button
              type="button"
              onClick={() => {
                create(!newNpc);
                tell("");
              }}
            >
              {newNpc ? "Cancel" : "Add NPC"}
            </button>
          </div>
          {data?.rates && (
            <details className="npc-postage">
              <summary>
                Courier prices · {data.rates.foot} sp on foot ·{" "}
                {data.rates.mounted} sp mounted ·{" "}
                {rateLabel(data.rates.magic * 10)} magical
              </summary>
              <form
                key={data.rates.version}
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  void load(false, async () => {
                    await postSheetAction("mail.rates", {
                      expectedVersion: data.rates!.version,
                      foot: Number(form.get("foot")),
                      mounted: Number(form.get("mounted")),
                      magic: Number(form.get("magic")),
                    });
                    return {
                      message: "Courier prices updated for future letters.",
                    };
                  });
                }}
              >
                <label>
                  On foot (sp per letter)
                  <input
                    name="foot"
                    type="number"
                    required
                    min={0}
                    max={99999}
                    defaultValue={data.rates.foot}
                  />
                </label>
                <label>
                  Mounted (sp per letter)
                  <input
                    name="mounted"
                    type="number"
                    required
                    min={0}
                    max={99999}
                    defaultValue={data.rates.mounted}
                  />
                </label>
                <label>
                  Magical delivery (sp per letter)
                  <input
                    name="magic"
                    type="number"
                    min={0}
                    max={99999}
                    required
                    defaultValue={data.rates.magic}
                  />
                </label>
                <small>
                  20 sp = 1 gp. Enter 0 for free delivery. These rates apply to
                  future letters.
                </small>
                <button type="submit">Save prices</button>
              </form>
            </details>
          )}
          {data?.sync.source === "fictional" && (
            <small>
              Sample only ·{" "}
              <a href={import.meta.env.BASE_URL + "Sample-NPCs.xlsx"} download>
                Download sample sheet
              </a>
            </small>
          )}
          {data?.sync.syncedMs && (
            <small>
              Last sync {new Date(data.sync.syncedMs).toLocaleString()} ·
              Refreshes hourly
            </small>
          )}
          {data?.sync.issue && <p role="alert">{data.sync.issue}</p>}
          {!!missing.length && (
            <p role="alert">
              Missing from the sheet ·{" "}
              {missing
                .slice(0, 5)
                .map((n) => n.name)
                .join(", ")}
              {missing.length > 5
                ? " and " + (missing.length - 5) + " more"
                : ""}
              . Check their original IDs. Existing letters and settings are
              kept.
            </p>
          )}
          {(busy || status) && (
            <div role="status">{busy ? "Working…" : status}</div>
          )}
          {error && (
            <div role="alert">
              {error}{" "}
              <button type="button" onClick={() => void load()}>
                Refresh
              </button>
            </div>
          )}
          {newNpc ? (
            <form
              className="npc-form"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const info = {
                  name: String(f.get("name")).trim(),
                  title: String(f.get("title")).trim(),
                  portraitRef: String(f.get("portrait")) || undefined,
                };
                if (!info.name) {
                  fail("Enter a name.");
                  return;
                }
                const key = JSON.stringify(info);
                if (command.current?.key !== key)
                  command.current = {
                    key,
                    request: { ...info, commandId: crypto.randomUUID() },
                  };
                const request = command.current.request;
                void load(false, async () => {
                  const r = await postSheetAction("mail.npc", request);
                  command.current = undefined;
                  return { npcId: r.npcId, message: "NPC added." };
                });
              }}
            >
              <label>
                Name
                <input name="name" maxLength={120} required />
              </label>
              <label>
                Public title (optional)
                <input name="title" maxLength={160} />
              </label>
              <label>
                Portrait or emblem
                <select name="portrait">
                  <option value="">None</option>
                  {Object.keys(portraits).map((p) => (
                    <option key={p} value={p}>
                      {portrait(p)}
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit">Save NPC</button>
            </form>
          ) : (
            !!data?.npcs.length && (
              <>
                <label>
                  Search directory
                  <input
                    type="search"
                    name="npcSearch"
                    value={search}
                    onChange={(e) => {
                      filter(e.target.value);
                      select("");
                      page(0);
                      tell("");
                    }}
                    placeholder="Name, title, group or location"
                  />
                </label>
                {!npc && !!match.length && (
                  <>
                    <div
                      className="letter-suggestions"
                      role="group"
                      aria-label="NPC matches"
                    >
                      {match.slice(offset, offset + 5).map((n) => (
                        <button
                          key={n.npcId}
                          type="button"
                          value={n.npcId}
                          onClick={() => {
                            select(n.npcId);
                            tell("");
                          }}
                        >
                          <strong>{signature(n)}</strong>
                          <small>
                            {[
                              n.category ?? "Local",
                              n.service ?? n.location,
                              n.missing ? "Missing from sheet" : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        </button>
                      ))}
                    </div>
                    {match.length > 5 && (
                      <div className="npc-row">
                        <button
                          type="button"
                          disabled={!offset}
                          onClick={() => page(offset - 5)}
                        >
                          Previous
                        </button>
                        <small>
                          {offset + 1}–{Math.min(offset + 5, match.length)} of{" "}
                          {match.length}
                        </small>
                        <button
                          type="button"
                          disabled={offset + 5 >= match.length}
                          onClick={() => page(offset + 5)}
                        >
                          Next
                        </button>
                      </div>
                    )}
                  </>
                )}
                {npc ? (
                  <>
                    <div className="npc-row">
                      <button
                        type="button"
                        onClick={() => {
                          select("");
                          tell("");
                        }}
                      >
                        Back to results
                      </button>
                      <h3>{signature(npc)}</h3>
                      <button disabled={npc.missing} onClick={() => write(npc)}>
                        Write as NPC
                      </button>
                    </div>
                    <small>
                      {[
                        npc.category ?? "Local",
                        npc.location,
                        npc.missing ? "Missing from sheet" : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}{" "}
                      · DM only
                    </small>
                    <form
                      className="npc-postage"
                      key={npc.npcId + ":" + npc.address?.version}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const code = String(
                          new FormData(e.currentTarget).get("code") ?? "",
                        ).trim();
                        void load(false, async () => {
                          await postSheetAction("mail.address", {
                            npcId: npc.npcId,
                            expectedVersion: npc.address?.version ?? 0,
                            code,
                          });
                          return { message: "Courier location updated." };
                        });
                      }}
                    >
                      <label>
                        Courier location (DM only)
                        <input
                          name="code"
                          defaultValue={npc.address?.code ?? ""}
                          placeholder="Regional hex, e.g. M4"
                          maxLength={10}
                        />
                      </label>
                      <small>
                        Leave blank to use an exact settlement name or hex from
                        the directory. Unknown routes take three days.
                      </small>
                      <button type="submit">Save location</button>
                    </form>
                    <label>
                      Character access
                      <select
                        name="pc"
                        value={addr?.characterId ?? ""}
                        onChange={(e) => {
                          choose(e.target.value);
                          tell("");
                        }}
                      >
                        <option value="">Choose a character</option>
                        {addresses.map((a) => (
                          <option key={a.characterId} value={a.characterId}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {addr && (
                      <label>
                        Contact permission
                        <select
                          name="mode"
                          value={grant?.mode ?? "hidden"}
                          onChange={(e) => {
                            const mode = e.target.value as ContactMode;
                            void load(false, async () => {
                              await postSheetAction("mail.contact", {
                                npcId: npc.npcId,
                                characterId: addr.characterId,
                                playerId: addr.playerId,
                                mode,
                                expectedVersion: grant?.expectedVersion ?? 0,
                              });
                              return { message: "Contact permission saved." };
                            });
                          }}
                        >
                          <option value="hidden">Hidden from contacts</option>
                          <option value="known">Known by name</option>
                          <option disabled={npc.missing} value="contact">
                            Can start letters
                          </option>
                        </select>
                      </label>
                    )}
                    <small>
                      Recipients can reply to existing letters at any setting.
                      Only “Can start letters” permits a new conversation.
                    </small>
                  </>
                ) : (
                  !match.length && <p>No matching NPCs.</p>
                )}
              </>
            )
          )}
        </fieldset>
      </div>
    </section>
  );
}
