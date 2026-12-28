import { populationCenter } from "../app/holdingPlaces";
import { openDiplomacy } from "./openDiplomacy";
import { useState, type ReactNode } from "react";
import {
  BookOpen,
  ChevronRight,
  Coins,
  Hammer,
  Mail,
  Map as MapIcon,
  Pencil,
  Sword,
  Users,
  Wheat,
} from "lucide-react";
import type { PropertyMap } from "../../shared/legacyScouting";
import type { HoldingRecord } from "../../shared/holding";
import { asFields, areaUnits } from "../../shared/capacity";
import {
  existingImprovements,
  improvementName,
  statusLabel,
  type ProjectKind,
} from "../../shared/land";
import { commodities } from "../../shared/commodities";
import { useTerritoryCommands } from "../app/useTerritoryCommands";
import { PropertyArt } from "./PropertyArt";
import { treasury } from "./HoldingCard";
import { FoodShortfall } from "./SupplyPanel";
import { TradeAgreements, pastAgreement } from "./TradeAgreements";
import { HarvestPanel } from "./HarvestPanel";
import { PopulationSummary } from "./CensusPanel";
import { HoldingAccounts } from "./HoldingAccounts";
import { IncomeSummary } from "./TerritoryIncome";
import { useOrder } from "./LandOrders";
import type { PropertyController } from "./usePropertyMap";
export type Page =
  | "Overview"
  | "Map"
  | "Land"
  | "Population and workforce"
  | "Food and trade"
  | "Rent and stores"
  | "Monthly accounts";
type OverviewProps = {
  controller: PropertyController;
  data: PropertyMap;
  record?: HoldingRecord;
  refresh: () => void;
  go: (page: Page) => void;
  start: (task: "manage" | "recruit") => void;
};
const ongoing = (status: string) =>
  !["done", "cancelled", "denied"].includes(status);
function Rename({
  data,
  controller,
  refresh,
}: Pick<OverviewProps, "data" | "controller" | "refresh">) {
  const [editing, edit] = useState(false);
  const [value, change] = useState(data.name);
  const { send, busy, clear, error } = useOrder(data, () => {
    edit(false);
    refresh();
    void controller.background.recheck("territories");
  });
  if (
    data.land.heldAt != null ||
    data.land.timeLock ||
    controller.territoryDraftDirty
  )
    return null;
  if (!editing)
    return (
      <button className="estate-link" onClick={() => edit(true)}>
        <Pencil size={15} /> Rename
      </button>
    );
  return (
    <form
      className="estate-rename"
      onSubmit={(e) => {
        e.preventDefault();
        void send({ op: "rename", name: value.trim(), previous: data.name });
      }}
    >
      <input
        autoFocus
        required
        aria-label="Holding name"
        maxLength={120}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      <button
        className="primary-action"
        disabled={busy || !value.trim() || value.trim() === data.name}
      >
        Save name
      </button>
      <button
        type="button"
        className="estate-link"
        disabled={busy}
        onClick={() => {
          edit(false);
          clear();
        }}
      >
        Cancel
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
export function EstateOverview(props: OverviewProps) {
  const { data, record, go, start, controller } = props;
  const f = record?.capacity?.fields;
  const w = data.land.workforce;
  const jobs = data.land.projects.filter((p) => ongoing(p.status)).length;
  const row = (
    icon: ReactNode,
    label: string,
    action: () => void,
    badge?: number,
  ) => (
    <button className="estate-action" onClick={action}>
      {icon}
      {label}
      {!!badge && <b>{badge}</b>}
      <ChevronRight />
    </button>
  );
  const oldMap = controller.territories.find(
    (t) => t.territoryId === data.territoryId,
  );
  return (
    <>
      <div className="estate-byline">
        <span>
          {data.region} · {data.code}
        </span>
        <Rename key={data.name} {...props} />
      </div>
      <dl className="estate-totals">
        <div>
          <dt>Treasury</dt>
          <dd>{treasury(data.balance)}</dd>
        </div>
        <div>
          <dt>Residents</dt>
          <dd>{w?.residents?.toLocaleString() ?? "Unknown"}</dd>
        </div>
        <div>
          <dt>Taxable</dt>
          <dd>{w?.taxable?.toLocaleString() ?? "Unknown"}</dd>
        </div>
        <div>
          <dt>Fields</dt>
          <dd>
            {f
              ? asFields(f.cereal + f.cotton + f.pasture + f.orchard + f.idle)
              : "—"}
          </dd>
        </div>
      </dl>
      <div className="estate-overview">
        <button className="estate-card" onClick={() => go("Map")}>
          <PropertyArt data={data} />
          <strong>
            <MapIcon size={22} />
            Territory map
            <ChevronRight />
          </strong>
          <span>{data.cells.length} subhexes</span>
        </button>
        <div>
          <h2>Manage</h2>
          {row(<Sword />, "Recruit Fighting Men", () => start("recruit"))}
          {row(<Hammer />, "Orders and improvements", () => go("Land"), jobs)}
          {row(<Users />, "Population and workforce", () =>
            go("Population and workforce"),
          )}
          {row(
            <Wheat />,
            "Food and trade",
            () => go("Food and trade"),
            data.tradeRequests,
          )}
          {row(<Coins />, "Rent and stores", () => go("Rent and stores"))}
          {row(<BookOpen />, "Monthly accounts", () => go("Monthly accounts"))}
          {record && (
            <Tithe
              data={record}
              controller={controller}
              locked={!!data.land.timeLock || record.heldAt != null}
            />
          )}
          {(oldMap?.mapFileId ||
            oldMap?.mapUrl ||
            controller.territoryHexes.some(
              (h) => h.territoryId === data.territoryId,
            )) &&
            row(<MapIcon />, "Older farm records", () => start("manage"))}
        </div>
      </div>
    </>
  );
}
type Row = {
  key: string;
  cell: string;
  title: string;
  status: keyof typeof statusLabel;
  kind?: ProjectKind;
  area?: number;
};
function rows(map: PropertyMap, book?: HoldingRecord) {
  const list: Row[] = map.land.projects.map((p) => ({
    key: p.id,
    cell: p.cell,
    kind: p.kind,
    area: p.area,
    status: p.status,
    title:
      p.status === "done" && existingImprovements.includes(p.kind)
        ? improvementName(p.kind)
        : p.title,
  }));
  for (const s of book?.capacity?.sites ?? []) {
    if (!list.some((r) => r.key === s.id))
      list.push({
        key: s.id,
        cell: s.cell,
        kind: s.kind,
        area: s.area,
        status: "done",
        title: improvementName(s.kind),
      });
  }
  for (const p of book?.parcels ?? []) {
    for (const job of p.work ?? []) {
      if (
        job.status === "done" &&
        existingImprovements.includes(job.kind) &&
        !list.some((r) => r.key === job.id)
      )
        list.push({
          key: job.id,
          cell: p.key,
          kind: job.kind,
          area: job.area,
          status: job.status,
          title: improvementName(job.kind),
        });
    }
    if (p.legacy?.farmland)
      list.push({
        key: "farm" + p.key,
        cell: p.key,
        kind: "field",
        title: "Farmland",
        status: p.legacy.farmland.completed ? "done" : "active",
      });
  }
  return list.sort(
    (a, b) => a.cell.localeCompare(b.cell) || a.title.localeCompare(b.title),
  );
}
export function LandList({
  data,
  hidden,
  record,
  visit,
}: {
  data: PropertyMap;
  hidden: boolean;
  record?: HoldingRecord;
  visit: (key: string) => void;
}) {
  const [filter, choose] = useState("");
  const [query, search] = useState("");
  if (hidden) return null;
  const all = rows(data, record);
  const match = all.filter(
    (r) =>
      (!filter ||
        (filter === "orders"
          ? ongoing(r.status)
          : filter === "done"
            ? r.status === "done"
            : r.kind === filter && r.status === "done")) &&
      [r.cell, r.title, statusLabel[r.status]]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const fields = ["field", "pasture", "orchard"].includes(filter);
  return (
    <section className="estate-page estate-land">
      <h2>
        {filter && filter !== "orders"
          ? "Improvements"
          : "Orders and improvements"}
      </h2>
      <div className="estate-filter">
        <input
          aria-label="Search land"
          type="search"
          placeholder="Find subhex or work"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Filter land"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All</option>
          <option value="orders">Current orders</option>
          <option value="done">Completed</option>
          {existingImprovements.map((k) => (
            <option key={k} value={k}>
              {improvementName(k)}
            </option>
          ))}
        </select>
      </div>
      <div className="estate-table">
        <div>
          <span>Subhex</span>
          <span>Work</span>
          <span>{fields ? "Fields" : "Status"}</span>
        </div>
        {match.map((r) => (
          <button key={r.key} onClick={() => visit(r.cell)}>
            <b>{r.cell}</b>
            <span>{r.title}</span>
            <span>
              {fields && r.area ? (
                asFields(areaUnits(r.area))
              ) : (
                <span className={ongoing(r.status) ? "estate-tag" : ""}>
                  {statusLabel[r.status]}
                </span>
              )}
            </span>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
      {!match.length && (
        <p>
          {!record
            ? "Loading improvements…"
            : all.length
              ? "No matching work."
              : "Select a subhex on the map to issue your first order."}
        </p>
      )}
    </section>
  );
}
type AccountProps = {
  page: Page;
  data: HoldingRecord;
  map: PropertyMap;
  refresh: () => void;
  controller: PropertyController;
};
function Tithe({
  data,
  controller,
  locked,
}: Pick<AccountProps, "data" | "controller"> & { locked: boolean }) {
  const commands = useTerritoryCommands(controller);
  const t = controller.territories.find(
    (t) =>
      t.territoryId === data.territoryId && t.characterId === data.characterId,
  );
  if (!t) return null;
  return (
    <label className="estate-tithe">
      <input
        type="checkbox"
        checked={!!t.payChurchTithe}
        disabled={
          locked ||
          controller.territorySyncing ||
          controller.territoryDraftDirty
        }
        onChange={(e) =>
          commands.onTitheChanged({
            ...t,
            payChurchTithe: e.target.checked,
            updatedAt: new Date().toISOString(),
          })
        }
      />
      Pay church tithe · 10% of coin and goods rent
    </label>
  );
}
export function EstateAccounts(props: AccountProps) {
  const { page, data, map, refresh } = props;
  const locked = !!map.land.timeLock;
  const residents =
    page === "Population and workforce"
      ? data.parcels.filter(
          (p) => (p.count?.residents ?? p.legacy?.residents ?? 0) > 0,
        )
      : [];
  function trade(agreement?: string) {
    openDiplomacy({
      characterId: data.characterId,
      trade: { territoryId: data.territoryId, agreement },
    });
  }
  return (
    <section className="estate-page estate-accounts">
      {page === "Population and workforce" && (
        <>
          <PopulationSummary data={data} />
          <h3>Population centers</h3>
          {!residents.length ? (
            <p>No populated subhexes recorded.</p>
          ) : (
            <div className="estate-table census-table">
              <div>
                <span>Place</span>
                <span>Residents</span>
                <span>Taxable</span>
              </div>
              {residents.map((p) => (
                <div key={p.key}>
                  <b>
                    {populationCenter(p, map.memories)}
                    <small>Subhex {p.key}</small>
                  </b>
                  <span>
                    {(
                      p.count?.residents ?? p.legacy?.residents
                    )?.toLocaleString() ?? "—"}
                  </span>
                  <span>{p.count?.taxable?.toLocaleString() ?? "—"}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {page === "Food and trade" && (
        <>
          <h2>Food and trade</h2>
          <FoodShortfall key={data.territoryId} data={data} refresh={refresh} />
          <TradeAgreements
            key={"trade-" + data.territoryId}
            heading="h3"
            agreements={data.supplyPlan?.agreements ?? []}
          >
            {(items) => (
              <div className="estate-table trade-table">
                <div>
                  <span>Partner</span>
                  <span>Terms</span>
                  <span>Status</span>
                </div>
                {items.map((a) => (
                  <button key={a.id} onClick={() => trade(a.id)}>
                    <b>{a.partner}</b>
                    <span>
                      {commodities[a.good].name} ·{" "}
                      {a.buying ? "Import" : "Export"}
                      <small>
                        {a.amount.toLocaleString()}{" "}
                        {commodities[a.good].unit === "lb"
                          ? "lb"
                          : "food units"}{" "}
                        · {a.priceCp} cp each
                      </small>
                      {!pastAgreement(a) && (
                        <small>
                          {a.remaining == null
                            ? "Until canceled"
                            : a.remaining +
                              (a.remaining === 1 ? " harvest" : " harvests")}
                        </small>
                      )}
                    </span>
                    <span>
                      {pastAgreement(a)
                        ? a.status
                        : a.respond
                          ? "Reply needed"
                          : a.issueFunding || a.issue || a.status}
                    </span>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
            )}
          </TradeAgreements>
          <button className="estate-link" onClick={() => trade()}>
            <Mail size={17} />
            Manage trade agreements
          </button>
          <HarvestPanel data={data} refresh={refresh} />
        </>
      )}
      {page === "Rent and stores" && (
        <>
          <IncomeSummary
            financesOnly
            data={data}
            refresh={refresh}
            locked={locked}
            workforce={data.workforce}
            rateSp={data.taxRateSp ?? 0}
            tithe={data.payChurchTithe}
            fields={data.capacity?.fields}
          />
        </>
      )}
      {page === "Monthly accounts" && (
        <>
          <h2>Monthly accounts</h2>
          <p>
            Treasury · <b>{treasury(map.balance)}</b>
          </p>
          {data.monthlyAccounts ? (
            <HoldingAccounts
              key={data.monthlyAccounts.expenses.map((e) => e.id).join(",")}
              data={data}
              refresh={refresh}
              locked={locked}
            />
          ) : (
            <p>Monthly accounts unavailable.</p>
          )}
        </>
      )}
    </section>
  );
}
