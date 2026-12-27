import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SharedHex } from "../../shared/geography";
import { addresses } from "../../shared/mapEditor";
import { HospitalitySettings } from "./Hospitality";
import { ResaleSettings } from "./ResaleSettings";
import { TempleHistory } from "./TempleHistory";
import {
  directoryPageSize,
  canHost,
  interests,
  settlements,
  siteProblem,
  type DirectorySite,
  type SiteDetails,
} from "../../shared/siteDirectory";
import { loadWorldAtlas, postSheetAction } from "../google-sheets-api";
import { placeSite } from "../app/sitePlacement";
import type { PlaceContext } from "./PlaceButton";
import "./PlaceDirectory.css";
import { PanoramaEditor } from "./PanoramaEditor";
import { stronghold } from "../../shared/knowledge";

type Props = PlaceContext & { initialSite?: string; close: () => void };
const message = (e: unknown) =>
  e instanceof Error ? e.message : "Could not reach the place directory.";
function editable({
  name,
  hexId,
  cellKey,
  kind,
  origin,
  effectiveDate,
  notes,
  panorama,
}: SiteDetails) {
  return { name, hexId, cellKey, kind, origin, effectiveDate, notes, panorama };
}

export default function PlaceDirectory(props: Props) {
  const { hexId, cellKey, marker, close } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [atlas, setAtlas] = useState<SharedHex[]>([]);
  const code = (id: string) => atlas.find((h) => h.hexId === id)?.code ?? "";
  const [query, search] = useState("");
  const [offset, page] = useState(0);
  const [unplaced, filter] = useState(false);
  const [results, list] = useState<{ sites: DirectorySite[]; more: boolean }>();
  const [record, select] = useState<DirectorySite>();
  const [form, edit] = useState<SiteDetails | undefined>(() =>
    marker && !marker.directoryId
      ? {
          name: marker.siteName ?? "",
          kind: marker.landmark,
          hexId: hexId!,
          cellKey,
        }
      : undefined,
  );
  const [codeInput, enter] = useState("");
  const [busy, work] = useState(false);
  const [visibility, setVisibility] =
    useState<Parameters<typeof placeSite>[3]>();
  const [notice, tell] = useState("");
  const [error, warn] = useState("");
  const [reload, retry] = useState(0);
  const linkedSite = props.initialSite ?? marker?.directoryId;
  const [loadingLink, lookup] = useState(!!linkedSite);
  const [existing, suggest] = useState<DirectorySite | null>();
  const [register, adopt] = useState(!!marker && !marker.directoryId);
  const command = useRef<string>("");
  const checking =
    register && !record && !!marker?.siteName?.trim() && existing === undefined;
  const dirty =
    !!form &&
    (!record ||
      JSON.stringify(editable(record)) !== JSON.stringify(editable(form)));
  const canPlace = form?.kind !== "Settlement" && !!form?.cellKey;
  function open(site?: DirectorySite, kind?: SiteDetails["kind"]) {
    if (site?.hasPanorama) {
      if (busy) return;
      work(true);
      postSheetAction("world.sites", { siteId: site.id })
        .then((r) => {
          if (!r.sites[0]) throw Error("This place is no longer available.");
          open(r.sites[0]);
        })
        .catch((e) => warn(message(e)))
        .finally(() => work(false));
      return;
    }
    setVisibility(undefined);
    select(site);
    edit(
      site
        ? editable(site)
        : kind
          ? { name: "", kind, hexId: hexId ?? "", cellKey }
          : undefined,
    );
    enter("");
    tell("");
    warn("");
    adopt(false);
    suggest(undefined);
    command.current = "";
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let current = true;
    loadWorldAtlas()
      .then((data) => {
        if (current) setAtlas(data.hexes);
      })
      .catch((e) => {
        if (current) warn(message(e));
      });
    return () => {
      current = false;
    };
  }, [reload]);
  useEffect(() => {
    let current = true;
    if (form) return;
    list(undefined);
    const timer = setTimeout(
      () => {
        postSheetAction(
          "world.sites",
          loadingLink
            ? { siteId: linkedSite }
            : { hexId, query, offset, unplaced },
        )
          .then((data) => {
            if (!current) return;
            if (loadingLink) {
              if (!data.sites[0]) throw Error("This place could not be found.");
              open(data.sites[0]);
              lookup(false);
            } else list(data);
          })
          .catch((e) => {
            if (current) warn(message(e));
          });
      },
      query ? 180 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [form, loadingLink, linkedSite, query, hexId, offset, unplaced, reload]);
  useEffect(() => {
    if (!register || record || !marker?.siteName?.trim()) return;
    let current = true;
    postSheetAction("world.sites", { hexId, query: marker.siteName.trim() })
      .then((data) => {
        if (current)
          suggest(
            data.sites.find(
              (s) =>
                s.name === marker.siteName!.trim() &&
                s.kind === marker.landmark &&
                s.cellKey === cellKey,
            ) ?? null,
          );
      })
      .catch((e) => {
        if (current) warn(message(e));
      });
    return () => {
      current = false;
    };
  }, [
    register,
    record,
    marker?.landmark,
    marker?.siteName,
    hexId,
    cellKey,
    reload,
  ]);
  function update(patch: Partial<SiteDetails>) {
    edit({ ...form!, ...patch });
    tell("");
    warn("");
    command.current = "";
  }
  async function save(place: boolean) {
    if (!form || busy) return;
    const problem = siteProblem(form);
    if (problem) {
      warn(problem);
      return;
    }
    work(true);
    warn("");
    tell("");
    try {
      let site = record;
      if (!site || dirty) {
        const result = await postSheetAction("world.site.save", {
          siteId: record?.id,
          details: form,
          expectedVersion: record?.version ?? 0,
          commandId: (command.current ||= crypto.randomUUID()),
        });
        site = result.site;
        select(site);
        edit(editable(site));
        command.current = "";
        tell("Saved in the DM directory. The map is unchanged.");
      }
      if (!place) return;
      if (props.draft && props.apply) {
        props.apply(
          placeSite(
            props.draft,
            site,
            register ? props.index : undefined,
            visibility,
          ),
        );
        close();
        return;
      }
      const workspace = await postSheetAction("world.editor", {
        hexId: site.hexId,
      });
      if (workspace.stale)
        throw Error(
          "Review the outdated draft in Edit map before placing this symbol.",
        );
      const draft = placeSite(
        workspace.draft ?? workspace.published,
        site,
        undefined,
        visibility,
      );
      await postSheetAction("world.editor.change", {
        hexId: site.hexId,
        base: workspace.base,
        expectedVersion: workspace.version,
        operation: "save",
        draft,
      });
      if (props.refresh) {
        close();
        props.refresh();
        return;
      }
      tell(
        "Saved to the private map draft. Review discovery in Edit map before publishing.",
      );
    } catch (e) {
      warn(message(e));
    } finally {
      work(false);
    }
  }
  function leave(back = false) {
    if (
      busy ||
      (dirty &&
        (record ||
          (form?.name.trim() &&
            (!register || form.name !== marker?.siteName)) ||
          form?.panorama) &&
        !window.confirm("Discard unsaved place edits?"))
    )
      return;
    if (back) {
      open();
      lookup(false);
    } else close();
  }
  return createPortal(
    <dialog
      className="place-directory"
      ref={dialog}
      aria-labelledby="places-heading"
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
    >
      <header>
        <div>
          <small>
            DM DIRECTORY
            {hexId
              ? " · " + code(hexId) + (cellKey ? " / " + cellKey : "")
              : ""}
          </small>
          <h2 id="places-heading">
            {form
              ? record
                ? "Edit place"
                : register
                  ? "Register place"
                  : settlements.some((k) => k === form.kind)
                    ? "Add settlement"
                    : "Add point of interest"
              : "Settlements & places"}
          </h2>
        </div>
        <button type="button" disabled={busy} onClick={() => leave()}>
          Close
        </button>
      </header>
      {!form && !loadingLink && (
        <>
          <div className="place-actions">
            <button disabled={busy} onClick={() => open(undefined, "Village")}>
              Add settlement
            </button>
            <button disabled={busy} onClick={() => open(undefined, "Keep")}>
              Add point of interest
            </button>
          </div>
          <HospitalitySettings />
          <ResaleSettings />
          <ResaleSettings exchange />
          <TempleHistory />
          <input
            type="search"
            aria-label="Search places"
            placeholder="Name, type, hex or subhex"
            maxLength={160}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              page(0);
              warn("");
            }}
          />
          <label className="place-filter">
            <input
              type="checkbox"
              checked={unplaced}
              onChange={(e) => {
                filter(e.target.checked);
                page(0);
              }}
            />{" "}
            Awaiting exact placement
          </label>
          {results && (
            <div className="place-list">
              {!results.sites.length && (
                <p>No places found{hexId ? " in " + code(hexId) : ""}.</p>
              )}
              {results.sites.map((s) => (
                <button key={s.id} disabled={busy} onClick={() => open(s)}>
                  <span>
                    <strong>{s.name}</strong>
                    <small>
                      {s.kind}
                      {s.caption ? " · Printed as " + s.caption : ""}
                    </small>
                  </span>
                  <span>
                    {code(s.hexId)}
                    {s.cellKey ? " / " + s.cellKey : " · Unplaced"}
                  </span>
                </button>
              ))}
            </div>
          )}
          {results && (!!offset || results.more) && (
            <div className="place-actions">
              <button
                disabled={!offset}
                onClick={() => page(offset - directoryPageSize)}
              >
                Previous
              </button>
              <span>Page {1 + offset / directoryPageSize}</span>
              <button
                disabled={!results.more}
                onClick={() => page(offset + directoryPageSize)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      {!form && !results && !error && <p>Loading places…</p>}
      {form && (
        <fieldset disabled={busy || checking}>
          {checking && !error && (
            <p role="status">Checking for a matching place…</p>
          )}
          {existing && (
            <p>
              A matching place is already here.{" "}
              <button onClick={() => open(existing)}>
                Use existing record
              </button>
            </p>
          )}
          <label>
            Name
            <input
              readOnly={register && !!marker?.siteName?.trim()}
              aria-label="Place name"
              maxLength={120}
              value={form.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <div className="place-grid">
            <label>
              Type
              <select
                aria-label="Place type"
                value={form.kind}
                disabled={register}
                onChange={(e) => {
                  const kind = e.target.value as SiteDetails["kind"];
                  if (
                    form.panorama &&
                    !canHost(kind) &&
                    !window.confirm(
                      "Remove the panorama and listings from this record?",
                    )
                  )
                    return;
                  setVisibility(undefined);
                  update({
                    kind,
                    ...(!canHost(kind) ? { panorama: undefined } : {}),
                  });
                }}
              >
                {form.kind === "Settlement" && <option>Settlement</option>}
                <optgroup label="Settlements">
                  {settlements.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </optgroup>
                <optgroup label="Points of interest">
                  {interests.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </optgroup>
              </select>
            </label>
            <label>
              Regional hex
              <input
                aria-label="Regional hex"
                list="place-hexes"
                placeholder="e.g. M4"
                readOnly={!!hexId || !!record}
                value={record || hexId ? code(form.hexId) : codeInput}
                onChange={(e) => {
                  const value = e.target.value.toUpperCase();
                  enter(value);
                  update({
                    hexId:
                      atlas.find((h) => h.code === value.trim())?.hexId ?? "",
                  });
                }}
              />
            </label>
            <datalist id="place-hexes">
              {atlas.map((h) => (
                <option key={h.hexId} value={h.code}>
                  {h.caption}
                </option>
              ))}
            </datalist>
            <label>
              Subhex
              <select
                aria-label="Place subhex"
                disabled={register}
                value={form.cellKey ?? ""}
                onChange={(e) =>
                  update({ cellKey: e.target.value || undefined })
                }
              >
                <option value="">Unknown</option>
                {addresses.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          </div>
          {cellKey && form.cellKey !== cellKey && (
            <button onClick={() => update({ cellKey })}>
              Use selected subhex {cellKey}
            </button>
          )}
          {props.importSheet &&
            record &&
            (!hexId || form.hexId === hexId) &&
            code(form.hexId) && (
              <button
                type="button"
                className="place-import"
                disabled={busy || dirty}
                onClick={() => {
                  close();
                  props.importSheet?.(form.hexId);
                }}
              >
                Import Inhabitants sheet · {code(form.hexId)}
              </button>
            )}
          {record?.caption && (
            <p>The printed map keeps the label “{record.caption}”.</p>
          )}
          {canHost(form.kind) && (
            <PanoramaEditor
              serviceNpcs={record?.serviceNpcs}
              place={form}
              code={code(form.hexId)}
              caption={record?.caption}
              change={(panorama) => update({ panorama })}
              busy={work}
            />
          )}
          {canPlace && canHost(form.kind) && (
            <label>
              Map visibility on placement
              <select
                aria-label="Map visibility on placement"
                value={visibility ?? ""}
                onChange={(e) =>
                  setVisibility(
                    (e.target.value || undefined) as typeof visibility,
                  )
                }
              >
                <option value="">Keep rule · new places hidden</option>
                <option value="private">DM reveal only</option>
                <option value="scout">Scouting</option>
                {stronghold(form.kind) ? (
                  <option value="ruled">Ruled stronghold · visible</option>
                ) : (
                  <option value="automatic">
                    Automatic for this settlement type
                  </option>
                )}
              </select>
            </label>
          )}
          <p>
            {visibility
              ? "The selected visibility applies when you place the symbol in the draft."
              : register
                ? "Linking preserves the symbol’s discovery rule."
                : canPlace
                  ? "New symbols start hidden. Existing symbols keep their discovery rule."
                  : "Choose a specific type and subhex to place a symbol later."}{" "}
            “Save record” leaves the map unchanged.
          </p>
          <div className="place-actions">
            <button onClick={() => leave(true)}>Directory</button>
            <button
              disabled={checking || !dirty || !!existing}
              onClick={() => save(false)}
            >
              Save record
            </button>
            {canPlace && (
              <button
                className="place-primary"
                disabled={checking || !!existing}
                onClick={() => save(true)}
              >
                {register
                  ? "Save & link symbol"
                  : dirty
                    ? "Save & place in draft"
                    : "Place in draft"}
              </button>
            )}
          </div>
        </fieldset>
      )}
      {notice && (
        <p ref={(el) => el?.scrollIntoView({ block: "nearest" })} role="status">
          {notice}
        </p>
      )}
      {error && (
        <p ref={(el) => el?.scrollIntoView({ block: "nearest" })} role="alert">
          {error}{" "}
          {(!form || !atlas.length || checking) && (
            <button
              onClick={() => {
                warn("");
                retry((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </p>
      )}
    </dialog>,
    document.body,
  );
}
