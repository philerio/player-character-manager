import { useEffect, useState } from "react";
import {
  type Listing,
  type Proprietor,
  profileLimits,
  type Panorama,
  cultures,
  scenes,
  sceneFor,
  presets,
  serviceSize,
  subsistence,
  availableService,
  services,
  serviceLabel,
  extras,
  underworld,
  emptyPanorama,
  guestView,
  panoramaProblem,
} from "../../shared/settlement";
import type { SiteDetails, ServiceNpc } from "../../shared/siteDirectory";
import {
  cures,
  defaultCures,
  healingDice,
  templeLimit,
} from "../../shared/temple";
import type { NpcSuggestion } from "../../shared/mail";
import { postSheetAction } from "../google-sheets-api";
import { SettlementDialog } from "./Settlement";
import { panoramaURL } from "./settlementArt";
import {
  defaultStock,
  fallbackStock,
  pricedGoods,
  sellsEquipment,
  type ShopType,
} from "../../shared/provisioner";
import "./PanoramaEditor.css";

type Props = {
  place: SiteDetails;
  serviceNpcs?: ServiceNpc[];
  caption?: string;
  code: string;
  change: (p: Panorama) => void;
  busy: (flag: boolean) => void;
};
function entry(type: Listing["type"]): Listing {
  return {
    id: crypto.randomUUID(),
    type,
    ...(type === "Rumor" ? { characters: [] } : {}),
  };
}
export function PanoramaEditor({
  place,
  caption,
  code,
  change,
  busy,
  serviceNpcs = [],
}: Props) {
  const p = place.panorama ?? emptyPanorama();
  const scene = p.scene ?? sceneFor(place.kind);
  const [preview, view] = useState<"Visitor" | "Thief">();
  const [problem, warn] = useState("");
  const [selected, edit] = useState("");
  const item = p.entries.find((e) => e.id === selected);
  function update(patch: Partial<Panorama>) {
    change({ ...p, ...patch });
    warn("");
  }
  function replace(list: Listing[]) {
    update({ entries: list });
  }
  function add(t: Listing["type"], expand = true) {
    const e = entry(t);
    replace([...p.entries, e]);
    if (expand) edit(e.id);
  }
  function remove(e: Listing) {
    if (
      (e.name || e.description || e.npcId || e.stock || e.profile || e.cures) &&
      !window.confirm("Remove " + (e.name || e.type) + " from this place?")
    )
      return;
    replace(p.entries.filter((t) => t.id !== e.id));
    if (selected === e.id) edit("");
  }
  async function upload(key: "image" | "map", file: File) {
    busy(true);
    warn("");
    try {
      const { importReference } = await import("../app/mapImport");
      const data = await importReference(file);
      const next = { ...p, [key]: { data, safe: false } };
      if (new TextEncoder().encode(JSON.stringify(next)).length > 800000)
        throw Error("Use a smaller image for this settlement.");
      update(next);
    } catch (e) {
      warn(e instanceof Error ? e.message : "Could not read this image.");
    } finally {
      busy(false);
    }
  }
  const door = {
    name: caption || place.name || "Settlement",
    key: "preview",
    cellKey: place.cellKey,
  };
  const size = serviceSize(place.kind, p.scene);
  const group = presets[size];
  const missing = group.filter((t) => !p.entries.some((e) => e.type === t));
  return (
    <details className="panorama-editor">
      <summary>
        Panorama &amp; services {p.open ? "· Open to visitors" : ""}
      </summary>
      <div className="panorama-form">
        {missing.includes("Moneychanger") && (
          <p>
            Towns and cities have a moneychanger by default. Add a Moneychanger
            to name the proprietor, limit access or close the counter.
          </p>
        )}
        <label className="pan-check">
          <input
            type="checkbox"
            checked={p.open}
            onChange={(e) =>
              update({
                open: e.target.checked,
                ...(!place.panorama && e.target.checked
                  ? { entries: group.map(entry) }
                  : {}),
              })
            }
          />
          Open to visitors
        </label>
        <p>
          {caption
            ? "Visitors inside " +
              caption +
              " can see the approved details when saved."
            : "Only visitors at a known, published settlement can open it. Saving updates existing visitor views."}
        </p>
        <div className="pan-row">
          <label>
            Culture
            <select
              value={p.culture}
              aria-label="Settlement culture"
              onChange={(e) =>
                update({ culture: e.target.value as Panorama["culture"] })
              }
            >
              {cultures.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Scene
            <select
              value={p.scene ?? ""}
              aria-label="Settlement scene"
              onChange={(e) =>
                update({
                  scene: (e.target.value || undefined) as Panorama["scene"],
                })
              }
            >
              <option value="">Automatic · {sceneFor(place.kind)}</option>
              {scenes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <img
          className="pan-sample"
          alt="DM panorama preview"
          src={p.image?.data ?? panoramaURL(p.culture, scene, place.hexId)}
        />
        <div className="pan-buttons">
          <button onClick={() => view("Visitor")}>Preview visitor</button>
          <button onClick={() => view("Thief")}>Preview Thief</button>
        </div>
        {preview && (
          <SettlementDialog
            code={code}
            door={door}
            preview={preview + " preview"}
            data={guestView(door, place.kind, p, "", preview === "Thief")}
            close={() => view(undefined)}
          />
        )}
        <details className="pan-art">
          <summary>Custom panorama &amp; city map</summary>
          <p>
            Choose a PNG, JPEG or WebP up to 10 MB. Check each image for secrets
            before sharing it. Tall city maps scroll vertically.
          </p>
          {(["image", "map"] as const).map((k) => {
            const pic = p[k];
            const title = k === "image" ? "Custom panorama" : "City map";
            return (
              <div key={k}>
                <label>
                  {title}
                  <input
                    type="file"
                    aria-label={title}
                    accept="image/webp,image/jpeg,image/png"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void upload(k, file);
                    }}
                  />
                </label>
                {pic && (
                  <>
                    {k === "map" && (
                      <div className="pan-plan">
                        <img src={pic.data} alt="Private city map preview" />
                      </div>
                    )}
                    <label className="pan-check">
                      <input
                        type="checkbox"
                        checked={pic.safe}
                        onChange={(e) =>
                          update({ [k]: { ...pic, safe: e.target.checked } })
                        }
                      />
                      Share this {title.toLowerCase()} with visitors
                    </label>
                    <button onClick={() => update({ [k]: undefined })}>
                      Remove {title.toLowerCase()}
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </details>
        <div className="pan-buttons">
          <strong>Services</strong>
          {group.length > 0 && (
            <button
              disabled={!missing.length}
              onClick={() => replace([...p.entries, ...missing.map(entry)])}
            >
              Add {size.toLowerCase()} preset
            </button>
          )}
        </div>
        {subsistence(size) && (
          <p>
            Subsistence only. Visitors can ask the locals for a ruling. No
            automatic sales.
          </p>
        )}
        <div className="pan-services">
          {services.map((t) => {
            if (!availableService(size, t)) return null;
            const same = p.entries.filter((e) => e.type === t);
            return (
              <label key={t} className="pan-check">
                <input
                  type="checkbox"
                  aria-label={serviceLabel(t)}
                  checked={!!same.length}
                  onChange={() => {
                    if (!same.length) add(t, t === "Other service");
                    else if (same.length === 1) remove(same[0]);
                    else edit(same[0].id);
                  }}
                />
                {serviceLabel(t)}
                {underworld(t) ? " · Thief" : ""}
              </label>
            );
          })}
        </div>
        <p>
          Checked services need no proprietor. Select an entry to name it, add
          another or choose who can see it. Black markets and thieves’ guilds
          require a Thief level.
        </p>
        <div className="pan-buttons">
          {extras.map((t) => (
            <button key={t} onClick={() => add(t)}>
              + {t}
            </button>
          ))}
        </div>
        {p.entries.map((e, i) => (
          <div key={e.id} className="pan-entry">
            <button
              className="pan-select"
              aria-expanded={e.id === selected}
              onClick={() => edit(e.id === selected ? "" : e.id)}
            >
              <span>
                {e.name || serviceLabel(e.type)}
                {e.name ? " · " + serviceLabel(e.type) : ""}
              </span>
              <small>
                {[
                  e.npcName ??
                    serviceNpcs.find((n) => n.serviceId === e.id && n.automatic)
                      ?.name ??
                    (serviceNpcs.some((n) => n.serviceId === e.id)
                      ? "Choose NPC"
                      : ""),
                  e.closed ? "Closed" : "",
                  e.thiefOnly || underworld(e.type) ? "Thief" : "",
                  e.characters
                    ? e.characters.length
                      ? e.characters.length + " PCs"
                      : "Hidden"
                    : "",
                  selected === e.id ? "Done" : "Edit",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </button>
            {item === e && (
              <EntryEditor
                e={e}
                matches={serviceNpcs.filter((n) => n.serviceId === e.id)}
                entries={p.entries}
                size={size}
                update={(patch) =>
                  replace(
                    p.entries.map((t, j) => (j === i ? { ...e, ...patch } : t)),
                  )
                }
                remove={() => remove(e)}
                add={() => add(e.type)}
              />
            )}
          </div>
        ))}
        {(problem || panoramaProblem(p)) && (
          <p role="alert">{problem || panoramaProblem(p)}</p>
        )}
      </div>
    </details>
  );
}

function StockEditor({
  trade,
  entries,
  stock,
  save,
}: {
  trade: ShopType;
  entries: Listing[];
  stock?: string[];
  save: (ids?: string[]) => void;
}) {
  const [query, search] = useState("");
  const [category, filter] = useState("");
  const [view, setView] = useState("all");
  const defaults = defaultStock(trade, entries);
  const extras = trade === "Provisioner" ? fallbackStock(entries) : [];
  const ids = stock ?? defaults;
  const visible = pricedGoods.filter(
    (e) =>
      (view === "all" ||
        (view === "stocked" && ids.includes(e.id)) ||
        (view === "default" && defaults.includes(e.id)) ||
        (view === "changes" &&
          defaults.includes(e.id) !== ids.includes(e.id))) &&
      (!category || e.category === category) &&
      e.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <details className="pan-stock">
      <summary>
        Stock · {ids.length} items · {stock ? "Custom" : "Trade default"}
      </summary>
      <p>
        The local default includes {defaults.length} items. You can add goods
        from any trade. A custom list stays fixed until you reset it. An empty
        list offers nothing.
      </p>
      {!!extras.length && (
        <p>
          Local default also covers missing trades with{" "}
          {pricedGoods
            .filter((e) => extras.includes(e.id))
            .map((e) => e.name)
            .join(" · ")}
          .
        </p>
      )}
      <div className="pan-buttons">
        <select
          aria-label="Stock view"
          value={view}
          onChange={(e) => setView(e.target.value)}
        >
          <option value="all">Full catalogue</option>
          <option value="stocked">In stock</option>
          <option value="default">Trade default</option>
          <option value="changes">Changes from default</option>
        </select>
        <input
          type="search"
          placeholder="Find an item"
          aria-label="Search stock"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Stock category"
          value={category}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All categories</option>
          {Array.from(new Set(pricedGoods.map((e) => e.category))).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <div className="pan-pcs">
        {visible.map((e) => (
          <label className="pan-check" key={e.id}>
            <input
              type="checkbox"
              checked={ids.includes(e.id)}
              onChange={(ev) =>
                save(
                  ev.target.checked
                    ? [...ids, e.id]
                    : ids.filter((i) => i !== e.id),
                )
              }
            />
            {e.name} · {e.amount} {e.coin}
          </label>
        ))}
        {!visible.length && <p>No matching goods.</p>}
      </div>
      <div className="pan-buttons">
        <button
          type="button"
          onClick={() =>
            save(Array.from(new Set([...ids, ...visible.map((i) => i.id)])))
          }
        >
          Add shown
        </button>
        <button
          type="button"
          onClick={() =>
            save(ids.filter((id) => !visible.some((e) => e.id === id)))
          }
        >
          Remove shown
        </button>
        <button type="button" disabled={!stock} onClick={() => save()}>
          Reset to trade default
        </button>
      </div>
    </details>
  );
}
function ProfileEditor({
  entry,
  save,
}: {
  entry: Listing;
  save: (profile?: Proprietor) => void;
}) {
  const profile = entry.profile ?? {};
  function field(key: keyof Proprietor, value: string) {
    const next = { ...profile };
    if (value.trim()) next[key] = value;
    else delete next[key];
    save(Object.keys(next).length ? next : undefined);
  }
  return (
    <details className="pan-profile">
      <summary>
        Private NPC bio{profile.name ? " · " + profile.name : ""}
      </summary>
      <p>
        Visitors see only the name from this bio. Leave it blank to keep the
        linked NPC’s identity private. The remaining fields are for DMs and
        authorized Campaign Bot lookups at this establishment.
      </p>
      <div className="pan-row">
        <label>
          Name shown to players
          <input
            aria-label="NPC name"
            maxLength={profileLimits.name}
            placeholder="Optional public name"
            value={profile.name ?? ""}
            onChange={(e) => field("name", e.target.value)}
          />
        </label>
        <label>
          Age
          <input
            aria-label="NPC age"
            maxLength={profileLimits.age}
            value={profile.age ?? ""}
            onChange={(e) => field("age", e.target.value)}
          />
        </label>
      </div>
      <label>
        General tendencies
        <textarea
          aria-label="NPC tendencies"
          rows={3}
          maxLength={profileLimits.tendencies}
          value={profile.tendencies ?? ""}
          onChange={(e) => field("tendencies", e.target.value)}
        />
      </label>
      <label>
        Short description
        <textarea
          aria-label="NPC description"
          rows={3}
          maxLength={profileLimits.description}
          value={profile.description ?? ""}
          onChange={(e) => field("description", e.target.value)}
        />
      </label>
    </details>
  );
}
function EntryEditor({
  e,
  matches,
  entries,
  size,
  update,
  add,
  remove,
}: {
  e: Listing;
  matches: ServiceNpc[];
  entries: Listing[];
  size: string;
  update: (v: Partial<Listing>) => void;
  add: () => void;
  remove: () => void;
}) {
  const service = services.some((t) => t === e.type);
  const [npcs, suggest] = useState<NpcSuggestion[]>([]);
  const [query, search] = useState("");
  const [error, notice] = useState("");
  const [pcs, list] = useState<{ id: string; label: string }[]>([]);
  const limited = e.characters !== undefined;
  const spells = e.cures ?? defaultCures;
  useEffect(() => {
    if (!limited) return;
    let live = true;
    postSheetAction("roster.list", {})
      .then((r) => {
        if (live)
          list(
            r.owners
              .filter((o) => o.state === "active")
              .flatMap((o) =>
                o.characters
                  .filter((c) => !c.archived)
                  .map((c) => ({ id: c.id, label: c.name + " · " + o.name })),
              ),
          );
      })
      .catch(() => {
        if (live) notice("Could not load characters.");
      });
    return () => {
      live = false;
    };
  }, [limited]);
  useEffect(() => {
    suggest([]);
    if (query.trim().length < 2) return;
    let live = true;
    const timer = setTimeout(
      () =>
        postSheetAction("mail.suggest", { query: query.trim() })
          .then((r) => {
            if (live) suggest(r.matches);
          })
          .catch(() => {
            if (live) notice("Could not look up NPCs.");
          }),
      200,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);
  return (
    <div className="pan-edit">
      {e.type !== "Rumor" && (
        <label>
          Name
          <input
            aria-label="Entry name"
            value={e.name ?? ""}
            maxLength={100}
            placeholder={service ? "Optional establishment name" : e.type}
            onChange={(ev) => update({ name: ev.target.value || undefined })}
          />
        </label>
      )}
      <label>
        {e.type === "Rumor" ? "Rumor" : "Description for visitors"}
        <textarea
          aria-label="Visitor description"
          rows={2}
          maxLength={500}
          value={e.description ?? ""}
          onChange={(ev) =>
            update({ description: ev.target.value || undefined })
          }
        />
      </label>
      {service && (
        <label className="pan-check">
          <input
            type="checkbox"
            checked={!!e.closed}
            onChange={(ev) => update({ closed: ev.target.checked })}
          />
          Temporarily closed
        </label>
      )}
      {e.type === "Temple" && (
        <fieldset className="pan-stock temple-config">
          <legend>Healing at this temple</legend>
          {cures.map((c) => (
            <label key={c.id} className="pan-check">
              <input
                type="checkbox"
                disabled={c.level > templeLimit(size)}
                checked={c.level <= templeLimit(size) && spells.includes(c.id)}
                onChange={(ev) =>
                  update({
                    cures: ev.target.checked
                      ? [...spells, c.id]
                      : spells.filter((id) => id !== c.id),
                  })
                }
              />
              {c.name} · {healingDice(c)} HP · {c.gp} gp
              {c.level > templeLimit(size) && " · Cities only"}
            </label>
          ))}
          <small>
            Visitors can buy checked spells. Leave all unchecked to handle
            healing in chat. Levels 5–7 are available only in cities.
          </small>
        </fieldset>
      )}
      {sellsEquipment(e.type) && !subsistence(size) && (
        <StockEditor
          trade={e.type}
          entries={entries}
          stock={e.stock}
          save={(stock) => update({ stock })}
        />
      )}
      <label className="pan-check">
        <input
          type="checkbox"
          checked={underworld(e.type) || !!e.thiefOnly}
          disabled={underworld(e.type)}
          onChange={(ev) => update({ thiefOnly: ev.target.checked })}
        />
        Thieves only
      </label>
      <label className="pan-check">
        <input
          type="checkbox"
          checked={limited}
          onChange={(ev) =>
            update({ characters: ev.target.checked ? [] : undefined })
          }
        />
        Limit to selected characters
      </label>
      {limited && (
        <>
          <p>Leave all unchecked to keep this entry hidden.</p>
          <div className="pan-pcs">
            {pcs.map((pc) => (
              <label key={pc.id} className="pan-check">
                <input
                  type="checkbox"
                  checked={e.characters?.includes(pc.id) ?? false}
                  onChange={(ev) =>
                    update({
                      characters: ev.target.checked
                        ? [...e.characters!, pc.id]
                        : e.characters!.filter((id) => id !== pc.id),
                    })
                  }
                />
                {pc.label}
              </label>
            ))}
          </div>
        </>
      )}

      {service &&
        matches
          .filter((m) => !e.npcId || e.npcId === m.npcId)
          .map((m) => (
            <details className="pan-profile pan-sheet-npc" key={m.npcId}>
              <summary>
                {e.npcId || m.automatic
                  ? "Sheet proprietor"
                  : "Possible proprietor"}{" "}
                · {m.name}
              </summary>
              {m.profile.age && <p>Age {m.profile.age}</p>}
              {m.profile.description && <p>{m.profile.description}</p>}
              {m.profile.tendencies && (
                <p>
                  <strong>General tendencies</strong> {m.profile.tendencies}
                </p>
              )}
              {!m.automatic && !e.npcId && (
                <button
                  type="button"
                  onClick={() => update({ npcId: m.npcId, npcName: m.name })}
                >
                  Link {m.name}
                </button>
              )}
            </details>
          ))}
      {(service || e.type === "Person") &&
        (e.npcId ? (
          <div className="pan-buttons">
            <span>Linked NPC · {e.npcName ?? e.npcId}</span>
            <button
              onClick={() => update({ npcId: undefined, npcName: undefined })}
            >
              Unlink NPC
            </button>
          </div>
        ) : (
          <>
            <label>
              Link NPC (DM only)
              <input
                type="search"
                aria-label="Link NPC"
                value={query}
                maxLength={70}
                placeholder="Find by name"
                onChange={(ev) => search(ev.target.value)}
              />
            </label>
            {npcs.map((n) => (
              <button
                key={n.npcId}
                onClick={() => {
                  update({
                    npcId: n.npcId,
                    npcName: n.name,
                    ...(e.type === "Person" && !e.name ? { name: n.name } : {}),
                  });
                  search("");
                }}
              >
                {n.name}
              </button>
            ))}
          </>
        ))}
      {(service || e.type === "Person") && (
        <ProfileEditor entry={e} save={(profile) => update({ profile })} />
      )}
      {error && <p role="alert">{error}</p>}
      <div className="pan-buttons">
        <button onClick={add}>
          Add another {serviceLabel(e.type).toLowerCase()}
        </button>
        <button onClick={remove}>Remove entry</button>
      </div>
    </div>
  );
}
