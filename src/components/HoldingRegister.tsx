import { knownPlaces } from "../app/holdingPlaces";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, RefreshCw, X } from "lucide-react";
import type { HoldingParcel, HoldingRecord } from "../../shared/holding";
import type { PropertyMap, LegacyTerritory } from "../../shared/legacyScouting";
import { ControlPanel } from "./ControlPanel";
import { MineSettingsPanel } from "./MineSettingsPanel";
import { CapacityPanel } from "./CapacityPanel";
import { CensusPanel, PopulationSummary } from "./CensusPanel";
import { catalog, statusLabel, usesSpace } from "../../shared/land";
import { useHoldingRecord } from "./useHoldingRecord";
import { IncomeStatement } from "./IncomeStatement";
import { IncomeSummary } from "./TerritoryIncome";
import { HarvestPanel, HoldingSetup } from "./HarvestPanel";
import { FoodShortfall } from "./SupplyPanel";
import { CountyMarket } from "./CountyMarket";
import { monthlyLines } from "../../shared/economy";
import "./HoldingRegister.css";

type Props = {
  territoryId: string;
  holdings?: LegacyTerritory[];
  close: () => void;
  owner?: { map: PropertyMap; select: (key: string) => void };
};

function total(t: { sum: number; recorded: number }, size: number) {
  if (!t.recorded) return "Unknown";
  return (
    t.sum.toLocaleString() +
    (t.recorded === size ? "" : " · " + t.recorded + "/" + size + " recorded")
  );
}

function entry(p: HoldingParcel, memory?: PropertyMap["memories"][number]) {
  const old = p.legacy;
  const f = old?.fields;
  const details: string[] = [];
  if (old?.settlement) details.push(old.settlement);
  for (const site of p.review?.sites ?? [])
    details.push(
      site.name === site.kind ? site.kind : site.name + " (" + site.kind + ")",
    );
  if (memory)
    details.push(
      [memory.landmark, memory.terrain].filter(Boolean).join(" · ") +
        " · " +
        memory.date,
    );
  if (f)
    details.push(
      [f.cereal + " cereal", f.cotton + " cotton", f.pasture + " pasture"].join(
        ", ",
      ) +
        " · " +
        (f.capacity ?? "unknown") +
        " slots",
    );
  if (old?.farmland)
    details.push(
      (old.farmland.completed ? "Farmland" : "Developing farmland") +
        (old.farmland.target ? " for " + old.farmland.target : ""),
    );
  return [...new Set(details)];
}

function LastClose({ data }: { data: HoldingRecord }) {
  const statement = data.monthlyAccounts?.last;
  const food = data.harvest?.lastMonth;
  const date = statement?.date ?? food?.date;
  if (!date || data.npc) return null;
  const [net, ...lines] = monthlyLines({
    statement,
    food: food?.date === date ? food : undefined,
  });
  return (
    <details className="register-close">
      <summary>
        Monthly report · {date}
        <strong>{net}</strong>
      </summary>
      {lines.map((line) => (
        <div key={line}>{line}</div>
      ))}
      <p>
        Net includes rent after tithe, sales, food imports, upkeep and paid
        settlement growth. See the ledger for transfers. One food unit feeds one
        person for a day.
      </p>
    </details>
  );
}

function RecordSection({
  title,
  detail,
  children,
}: {
  title?: string;
  detail?: string;
  children: React.ReactNode;
}) {
  if (!title) return <>{children}</>;
  return (
    <details className="record-section">
      <summary>
        {title}
        {detail && <small>{detail}</small>}
      </summary>
      {children}
    </details>
  );
}

function Register({
  data,
  owner,
  close,
  holdings,
  refresh,
}: Props & { data: HoldingRecord; refresh: () => void }) {
  const [cell, select] = useState(
    data.parcels.find((p) => p.key === "4.4")?.key ??
      data.parcels[0]?.key ??
      "4.4",
  );
  const [filter, choose] = useState(owner ? "" : "recorded");
  const [query, search] = useState("");
  const review = data.review;
  const gap = data.freight
    ? [data.freight.before, data.freight.year].reduce(
        (n, p) => n + (p?.uncovered ?? p?.backup?.missing ?? p?.missing ?? 0),
        0,
      )
    : data.harvest?.supply?.shortfall;
  const foodStatus =
    gap == null
      ? "Check census"
      : gap
        ? gap.toLocaleString() + " units to cover"
        : "Food covered";
  const money =
    data.treasury &&
    Object.entries(data.treasury.balance)
      .filter(([, n]) => n)
      .map(([coin, n]) => n.toLocaleString() + " " + coin)
      .join(" ");
  const sites = owner?.map.memories;
  const rows = data.parcels.map((p) => {
    const memory = sites?.find(
      (m) => m.cellKey === p.key && (m.landmark || m.terrain),
    );
    const labels = sites ? knownPlaces(p.key, sites) : [];
    const details = [...new Set([...labels, ...entry(p, memory)])];
    const work = p.work.map((w) =>
      [
        catalog[w.kind],
        review && w.area ? w.area + "% of land" : "",
        statusLabel[w.status],
        (w.status === "active" || w.status === "paused") && w.progress != null
          ? w.progress + "% complete"
          : "",
        w.status === "done" && w.closedAt
          ? new Date(w.closedAt).toLocaleDateString(undefined, {
              timeZone: "America/New_York",
            })
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
    const recorded =
      details.length ||
      work.length ||
      p.count ||
      p.legacy?.residents !== undefined ||
      p.review?.residents !== undefined ||
      p.review?.taxable !== undefined;
    const issues = review?.issues.filter((i) => i.cell === p.key) ?? [];
    return { p, details, work, recorded, issues };
  });
  const term = query.trim().toLowerCase();
  const searching = !!(term || filter);
  const coordinate = /^\d+(?:\.\d*)?$/.test(term);
  const filtered = searching
    ? rows.filter(
        ({ p, details, work, recorded, issues }) =>
          (!filter ||
            filter === "all" ||
            (filter === "recorded" && recorded) ||
            (filter === "work" && work.length) ||
            (filter === "issues" && issues.length)) &&
          (coordinate
            ? p.key.startsWith(term)
            : [p.key, ...details, ...work, ...issues.map((i) => i.reason)]
                .join(" ")
                .toLowerCase()
                .includes(term)),
      )
    : [];
  const built = rows.reduce(
    (n, { p }) =>
      n + p.work.filter((w) => w.status === "done" && usesSpace(w.kind)).length,
    0,
  );
  return (
    <>
      <p className="register-owner">
        {[data.character, data.region, data.code].filter(Boolean).join(" · ")}
      </p>
      <dl className="register-totals">
        <div>
          <dt>Controlled land</dt>
          <dd>{data.controlled ? rows.length + " subhexes" : "Unconfirmed"}</dd>
        </div>
        <div>
          <dt>Treasury</dt>
          <dd>{data.treasury ? money || "0 gp" : "Unavailable"}</dd>
        </div>
        {data.controlled && (
          <>
            <div>
              <dt>Known residents</dt>
              <dd>
                {data.workforce?.residents?.toLocaleString() ?? "Unknown"}
              </dd>
            </div>
            <div>
              <dt>{review ? "Farmed subhexes" : "Completed improvements"}</dt>
              <dd>
                {review
                  ? data.capacity
                    ? new Set(
                        data.capacity.sites
                          .filter((s) => s.kind === "field")
                          .map((s) => s.cell),
                      ).size
                    : "Unknown"
                  : built}
              </dd>
            </div>
          </>
        )}
      </dl>
      {review &&
        data.controlled &&
        !data.npc &&
        (data.heldAt != null || data.capacity) && (
          <div className="harvest-panel record-status">
            <HoldingSetup
              key={JSON.stringify([data.territoryId, data.heldAt])}
              data={data}
              refresh={refresh}
              cell={cell}
              select={select}
            />
          </div>
        )}
      {review && (
        <section className="register-review">
          {review.issues.length > 0 && (
            <details className="record-section review-issues">
              <summary>Needs review · {review.issues.length}</summary>
              <ul>
                {review.issues.map((issue, i) => (
                  <li key={i}>
                    {issue.cell && <strong>{issue.cell} · </strong>}
                    {issue.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {review.regionalSites.length > 0 && (
            <p>
              Without a subhex ·{" "}
              {review.regionalSites.map((s) => s.name).join(", ")}
            </p>
          )}
        </section>
      )}
      {!data.npc && (
        <>
          {data.controlled && (
            <RecordSection
              title={review && "Food and trade"}
              detail={foodStatus}
            >
              {review && <CountyMarket data={data} refresh={refresh} />}
              <HarvestPanel
                data={data}
                refresh={refresh}
                cell={cell}
                select={select}
                hideSetup={!!review}
              >
                {!review && (
                  <FoodShortfall
                    key={data.territoryId}
                    data={data}
                    refresh={refresh}
                  />
                )}
              </HarvestPanel>
            </RecordSection>
          )}
          {data.monthlyAccounts && (
            <section className="rent-card upkeep register-statement">
              <IncomeStatement key={data.territoryId} data={data} />
            </section>
          )}
          <RecordSection
            title={review && "Population and workforce"}
            detail={
              data.workforce?.taxable != null
                ? data.workforce.taxable.toLocaleString() + " taxable"
                : undefined
            }
          >
            {review && data.controlled && (
              <>
                <CensusPanel
                  data={data}
                  holdings={holdings ?? []}
                  cell={cell}
                  select={select}
                  refresh={refresh}
                />
                <details>
                  <summary>Compare census records</summary>
                  <dl className="register-totals">
                    <div>
                      <dt>Published residents</dt>
                      <dd>{total(review.census, rows.length)}</dd>
                    </div>
                    <div>
                      <dt>Published taxable</dt>
                      <dd>{total(review.taxable, rows.length)}</dd>
                    </div>
                    <div>
                      <dt>Controlled residents</dt>
                      <dd>
                        {(
                          review.controlledResidents ??
                          data.workforce?.residents
                        )?.toLocaleString() ?? "Unknown"}
                      </dd>
                    </div>
                    <div>
                      <dt>Legacy total</dt>
                      <dd>
                        {review.legacyPopulation?.toLocaleString() ?? "Unknown"}
                      </dd>
                    </div>
                  </dl>
                  <p>
                    Current census across recorded subhexes ·{" "}
                    {review.current?.toLocaleString() ?? "Unknown"} residents ·{" "}
                    {review.currentTaxable?.toLocaleString() ?? "Unknown"}{" "}
                    confirmed taxable
                  </p>
                </details>
              </>
            )}
            <PopulationSummary data={data} />
          </RecordSection>
        </>
      )}
      {review && data.controlled && !data.npc && data.taxRateSp != null ? (
        <RecordSection title="Rent, stores and accounts">
          <LastClose data={data} />
          <IncomeSummary
            inRegister
            data={data}
            refresh={refresh}
            workforce={data.workforce}
            rateSp={data.taxRateSp}
            tithe={data.payChurchTithe}
            fields={data.capacity?.fields}
          />
        </RecordSection>
      ) : (
        <LastClose data={data} />
      )}
      {review && !data.npc && data.capacity && (
        <RecordSection
          title="Fields and improvements"
          detail={
            built
              ? built +
                (built === 1 ? " project completed" : " projects completed")
              : undefined
          }
        >
          <CapacityPanel data={data} refresh={refresh} />
          {review.mineRates && (
            <MineSettingsPanel
              key={data.territoryId}
              data={data}
              refresh={refresh}
            />
          )}
        </RecordSection>
      )}
      {review && data.controlled && (
        <ControlPanel key={data.territoryId} data={data} refresh={refresh} />
      )}
      {data.npc && review?.mineRates && data.capacity && (
        <MineSettingsPanel
          key={data.territoryId}
          data={data}
          refresh={refresh}
        />
      )}
      {data.assets.length > 0 && (
        <details className="register-assets">
          <summary>Older asset records · {data.assets.length}</summary>
          <ul>
            {data.assets.map((a, i) => (
              <li key={i}>
                {a.quantity} × {a.name || a.type}
                {a.name && a.type !== a.name ? " · " + a.type : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
      {data.controlled && (
        <RecordSection
          title={review && "Land register"}
          detail={rows.length + " subhexes"}
        >
          {!review && <h3>Land register</h3>}
          <div className="register-find">
            <input
              type="search"
              aria-label="Search land register"
              placeholder="Find a subhex, place or project"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select
              value={filter}
              aria-label="Land register filter"
              onChange={(e) => choose(e.target.value)}
            >
              {owner && <option value="">Filter</option>}
              <option value="recorded">With records</option>
              <option value="all">All subhexes</option>
              <option value="work">Projects</option>
              {review && <option value="issues">Needs review</option>}
            </select>
          </div>
          {searching && (
            <div className="register-list">
              {filtered.map(({ p, details, work, issues }) => (
                <div key={p.key} data-parcel={p.key}>
                  {owner ? (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        owner.select(p.key);
                      }}
                      aria-label={"Show subhex " + p.key}
                    >
                      {p.key}
                      <ArrowUpRight size={15} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={"Review census " + p.key}
                      onClick={(e) => {
                        select(p.key);
                        const panel = e.currentTarget
                          .closest("dialog")
                          ?.querySelector<HTMLDetailsElement>(".census-panel");
                        if (panel) {
                          const group = panel.parentElement?.closest("details");
                          if (group) group.open = true;
                          panel.open = true;
                          panel.scrollIntoView({ block: "start" });
                        }
                      }}
                    >
                      {p.key}
                    </button>
                  )}
                  <div>
                    <b>
                      {details[0] ??
                        (work.length ? "Land project" : "No place recorded")}
                    </b>
                    {details.slice(1).map((d) => (
                      <span key={d}>{d}</span>
                    ))}
                    {p.count && (
                      <span>
                        Current · {p.count.residents?.toLocaleString()}{" "}
                        residents ·{" "}
                        {p.count.taxable?.toLocaleString() ?? "Unknown"} taxable
                      </span>
                    )}
                    {!!p.count?.changes.length && (
                      <details className="register-changes">
                        <summary>Recent population changes</summary>
                        {p.count.changes.map((a, i) => (
                          <span key={i}>
                            {a.date} · {a.kind} {a.delta > 0 ? "+" : ""}
                            {a.delta.toLocaleString()}
                            {a.reason ? " · " + a.reason : ""}
                          </span>
                        ))}
                      </details>
                    )}
                    {review && p.legacy?.residents !== undefined && (
                      <span>
                        Legacy residents · {p.legacy.residents.toLocaleString()}
                      </span>
                    )}
                    {p.review && (
                      <span>
                        Published ·{" "}
                        {p.review.residents?.toLocaleString() ?? "Unknown"}{" "}
                        residents ·{" "}
                        {p.review.taxable?.toLocaleString() ?? "Unknown"}{" "}
                        taxable
                      </span>
                    )}
                    {work.map((w, i) => (
                      <span key={i}>{w}</span>
                    ))}
                    {issues.map((issue, i) => (
                      <strong key={i}>{issue.reason}</strong>
                    ))}
                  </div>
                </div>
              ))}
              {!filtered.length && <p role="status">No matching subhexes.</p>}
            </div>
          )}
        </RecordSection>
      )}
    </>
  );
}

export default function HoldingRegister(props: Props) {
  const { territoryId, owner, close } = props;
  const { data, error, refresh } = useHoldingRecord(
    owner
      ? {
          territoryId,
          characterId: owner.map.characterId,
          hexId: owner.map.hexId,
        }
      : { territoryId, review: true },
  );
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={"holding-register" + (owner ? "" : " dm-holding-register")}
      ref={ref}
      aria-label="Holding record"
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <div className="register-head">
        <div>
          <small>Holding record</small>
          <h2>{data?.name ?? "Land register"}</h2>
        </div>
        <button
          type="button"
          aria-label="Refresh holding record"
          title="Refresh"
          onClick={refresh}
        >
          <RefreshCw size={18} />
        </button>
        <button
          type="button"
          aria-label="Close holding record"
          title="Close"
          onClick={close}
        >
          <X size={21} />
        </button>
      </div>
      {data ? (
        <Register {...props} data={data} refresh={refresh} />
      ) : error ? (
        <p role="alert">
          Couldn’t verify the holding. Check your connection and refresh.
        </p>
      ) : (
        <p role="status">Checking holding records…</p>
      )}
    </dialog>
  );
}
