import {
  areaUnits,
  compatible,
  defaultMix,
  defaultOrchardPolicy,
  fieldUnit,
  fieldsPerCell,
  siteLabels,
  validMix,
  type LandCapacity,
  type Mix,
  type Provisional,
  type SiteKind,
} from "../shared/capacity";
import { isMineral } from "../shared/commodities";
import { hasFieldWork, type FieldPlan } from "./mappedFields";
import type { HoldingRecord } from "../shared/holding";
import {
  terrainWork,
  isBuilding,
  usesSpace,
  type Project,
} from "../shared/land";

type Evidence = Pick<
  Project,
  "mix" | "deposit" | "match" | "vein" | "firstCropYear" | "orchardPolicy"
> & {
  editable: boolean;
};
export type SiteEvidence = Map<string, Evidence>;
type Asset = HoldingRecord["assets"][number];

// Work from the register's authorized parcel list. In particular, a hidden
// legacy card cannot establish an owner's capacity or reveal a location.
export function landCapacity(
  record: HoldingRecord,
  revision: number,
  evidence: SiteEvidence,
  assets: Asset[],
  mapped: Map<string, FieldPlan>,
): LandCapacity {
  const dm = !!record.review;
  const flag = (reason: string, cell?: string) =>
    record.review?.issues.push({ reason, cell });
  const book: LandCapacity = {
    revision,
    fields: { cereal: 0, cotton: 0, pasture: 0, orchard: 0, idle: 0 },
    legacyFields: 0,
    timberArea: 0,
    sites: [],
    goods: [],
    provisional: [],
    inProgress: 0,
  };
  const sources = new Map<string, Provisional>();
  function provisional(
    id: string,
    label: string,
    quantity: number,
    unit: Provisional["unit"],
  ) {
    if (quantity > 0)
      sources.set(id, {
        label,
        quantity,
        unit,
        matched: 0,
        ...(dm ? { id } : {}),
      });
  }
  assets.forEach((a, index) => {
    const t = a.type.trim().toLowerCase();
    const unit =
      t === "mine"
        ? "mines"
        : t === "farmland" || t === "farm"
          ? "farms"
          : t === "logging camp"
            ? "camps"
            : undefined;
    // Old asset quantities have no reliable conversion to fields or pounds.
    if (unit)
      provisional(
        JSON.stringify([index, t, a.name]),
        (dm && a.name) || a.type,
        a.quantity,
        unit,
      );
  });
  const supplied = new Map<string, number>();
  const receivers = new Map(record.parcels.map((p) => [p.key, p]));
  for (const p of record.parcels) {
    const farm = p.legacy?.farmland;
    if (!farm) continue;
    if (!farm.completed) {
      book.inProgress++;
      continue;
    }
    const target = farm.target;
    if (
      !target ||
      target === p.key ||
      !receivers.get(target)?.legacy?.fields ||
      p.work.some(
        (w) =>
          w.area > 0 &&
          usesSpace(w.kind) &&
          !terrainWork(w.kind) &&
          !isBuilding(w.kind),
      )
    ) {
      provisional("farm:" + p.key, "Older farm · " + p.key, 1, "farms");
      continue;
    }
    // The original order added eight at the receiving settlement. This link
    // verifies its fields. It must never also produce eight at the source.
    supplied.set(target, (supplied.get(target) ?? 0) + fieldsPerCell);
  }
  const f = book.fields;
  function allocate(units: number, plan?: Mix) {
    const mix = plan && validMix(plan) ? plan : defaultMix;
    for (const k of ["cereal", "cotton", "pasture"] as const)
      f[k] += (units * mix[k]) / 100;
    return mix;
  }
  for (const p of record.parcels) {
    const old = p.legacy?.fields;
    const plan = mapped.get(p.key);
    if (
      plan &&
      !hasFieldWork(p.work) &&
      !p.legacy?.farmland &&
      !p.legacy?.expanded
    ) {
      book.sites.push({
        id: "mapped:" + p.key,
        cell: p.key,
        mapped: true,
        kind: "field",
        area: 100,
        editable: true,
        mix: allocate(areaUnits(100), plan.mix),
      });
    }
    if (old) {
      const used = old.cereal + old.cotton + old.pasture;
      const n = old.capacity ?? used;
      // A settlement's own expansion can duplicate a mapped improvement.
      // Remote farms still have their own independent source parcels.
      const overlap = p.work.some(
        (w) =>
          w.area > 0 &&
          usesSpace(w.kind) &&
          !terrainWork(w.kind) &&
          !isBuilding(w.kind),
      );
      const backed =
        (supplied.get(p.key) ?? 0) +
        (p.legacy?.expanded && !overlap ? fieldsPerCell : 0);
      const verified = Math.min(n, backed);
      // An ambiguous partial allocation cannot be attributed to particular
      // source farms. Leave the affected fields together for review.
      if (
        old.capacity === undefined ||
        used > verified ||
        !Number.isSafeInteger(n * fieldUnit)
      ) {
        provisional("fields:" + p.key, "Older fields · " + p.key, n, "fields");
      } else {
        f.cereal += old.cereal * fieldUnit;
        f.cotton += old.cotton * fieldUnit;
        f.pasture += old.pasture * fieldUnit;
        f.idle += (verified - used) * fieldUnit;
        book.legacyFields += verified * fieldUnit;
        provisional(
          "fields:" + p.key,
          "Older fields · " + p.key,
          n - verified,
          "fields",
        );
      }
      if ((supplied.get(p.key) ?? 0) > n)
        flag(
          "Completed farmland exceeds the receiving settlement’s field record.",
          p.key,
        );
    }
    let woods = 0,
      ground = 0,
      buildings = 0;
    for (const w of p.work) {
      if (!usesSpace(w.kind)) continue;
      if (w.status !== "done") book.inProgress++;
      if (terrainWork(w.kind) || w.kind === "timber") woods += w.area;
      else if (isBuilding(w.kind)) buildings += w.area;
      else ground += w.area;
    }
    if (
      ground > 100 ||
      buildings > 100 ||
      woods > 100 ||
      p.work.some(
        (w) =>
          usesSpace(w.kind) &&
          !(w.area === 0 && w.status === "done" && isBuilding(w.kind)) &&
          (!Number.isInteger(w.area) || w.area < 1 || w.area > 100),
      )
    ) {
      flag("Check conflicting areas before using these improvements.", p.key);
      continue;
    }
    for (const w of p.work) {
      if (w.status !== "done" || !Object.hasOwn(siteLabels, w.kind)) continue;
      const proof = evidence.get(w.id);
      if (!proof) continue;
      const kind = w.kind as SiteKind;
      const units = areaUnits(w.area);
      if (
        kind === "mine" &&
        (!proof.vein ||
          !p.work.some(
            (v) =>
              v.id === proof.vein &&
              v.kind === "prospect" &&
              v.status === "done" &&
              evidence.get(v.id)?.vein === v.id,
          ))
      ) {
        flag("Verify the mine’s original survey and vein.", p.key);
        provisional("mine:" + w.id, "Unverified mine · " + p.key, 1, "mines");
        continue;
      }
      const site = {
        id: w.id,
        cell: p.key,
        kind,
        area: w.area,
        editable: proof.editable,
        closedAt: w.closedAt,
      };
      if (kind === "field") {
        book.sites.push({ ...site, mix: allocate(units, proof.mix) });
      } else if (kind === "mine") {
        const deposit = evidence.get(proof.vein!)?.deposit ?? proof.deposit;
        if (
          deposit &&
          isMineral(deposit.mineral) &&
          Number.isSafeInteger(deposit.grade) &&
          deposit.grade > 0 &&
          deposit.grade <= 100
        ) {
          if (!book.goods.includes(deposit.mineral))
            book.goods.push(deposit.mineral);
          book.sites.push({ ...site, deposit });
        } else {
          flag(
            "Confirm the mine’s mineral and grade before production.",
            p.key,
          );
          book.sites.push(site);
        }
      } else {
        if (kind === "timber") book.timberArea += w.area;
        else f[kind] += units;
        book.sites.push(
          kind === "orchard"
            ? {
                ...site,
                firstCropYear: proof.firstCropYear,
                orchardPolicy: proof.orchardPolicy ?? defaultOrchardPolicy,
              }
            : site,
        );
      }
    }
  }
  // A match identifies duplicate evidence. The improvement already contributes
  // its exact area. Matching or undoing a match never creates land.
  for (const site of book.sites) {
    const key = site.mapped
      ? mapped.get(site.cell)?.match
      : evidence.get(site.id)?.match;
    if (!key) continue;
    const source = sources.get(key);
    if (dm) site.match = key;
    if (
      !source ||
      !compatible(site.kind, source.unit) ||
      source.matched >= source.quantity
    ) {
      flag("An older asset match needs review.", site.cell);
      continue;
    }
    const amount =
      source.unit === "fields" ? areaUnits(site.area) / fieldUnit : 1;
    source.matched = Math.min(
      source.quantity,
      Math.round((source.matched + amount) * 100) / 100,
    );
  }
  for (const s of sources.values()) {
    if (s.quantity > s.matched)
      flag(s.label + " still has provisional capacity.");
    if (dm || s.quantity > s.matched) book.provisional.push(s);
  }
  if (f.cereal) book.goods.push("grain");
  if (f.cotton) book.goods.push("cotton");
  if (f.pasture) book.goods.push("pastureFood", "wool");
  if (f.orchard) book.goods.push("fruit");
  if (book.timberArea) book.goods.push("timber");
  return book;
}
