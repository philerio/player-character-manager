import { panoramaURL } from "./settlementArt";
import { DockFleet } from "./Fleet";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ServiceRequest } from "../../shared/dialogue";
import {
  Beer,
  ArrowLeftRight,
  ArrowLeft,
  Coins,
  Banknote,
  Archive,
  ShoppingBasket,
  Store,
  Anvil,
  Swords,
  GraduationCap,
  Sparkles,
  BedDouble,
  Church,
  Landmark,
  Anchor,
  BookOpen,
  Shield,
  HeartPulse,
  Map as MapIcon,
  X,
  Castle,
  Users,
  ChevronRight,
  Orbit,
} from "lucide-react";
import {
  type Visit,
  type Door,
  type Service,
  listingName,
  trainerName,
  subsistence,
  serviceLabel,
  services,
} from "../../shared/settlement";
import { postSheetAction } from "../google-sheets-api";
import "./Settlement.css";
import "./ServiceVisit.css";
import { InnMenu } from "./Hospitality";
import { StableMenu } from "./StableMenu";
import { deferredViews } from "./deferredViews";
import { sellsEquipment, type ShopVisit } from "../../shared/provisioner";
import { buysEquipment, isSmith, type Smith } from "../../shared/resale";
const EquipmentSale = deferredViews(
  "equipment resale",
  () => import("./EquipmentSale"),
).view((m) => m.EquipmentSale);
const SmithRequest = deferredViews(
  "smith request",
  () => import("./SmithRequest"),
).view((m) => m.SmithRequest);
const Temple = deferredViews("temple", () => import("./Temple")).view(
  (m) => m.Temple,
);
const CoinStorage = deferredViews(
  "coin storage",
  () => import("./CoinStorage"),
).view((m) => m.CoinStorage);
const Moneychanger = deferredViews(
  "moneychanger",
  () => import("./Moneychanger"),
).view((m) => m.Moneychanger);
const Docks = deferredViews("water travel", () => import("./WaterTravel")).view(
  (m) => m.Docks,
);
const Trainer = deferredViews("training", () => import("./Trainer")).view(
  (m) => m.Trainer,
);
const Recruiter = deferredViews(
  "recruitment",
  () => import("./Recruiter"),
).view((m) => m.Recruiter);
type ServicePage = { id: string; label: string } & (
  | {
      page:
        | "purchase"
        | "stable"
        | "hospitality"
        | "passage"
        | "sell"
        | "healing"
        | "cleric"
        | "donation"
        | "training"
        | "exchange"
        | "transfer"
        | "storage"
        | "deposit"
        | "withdraw"
        | "troops"
        | "specialists";
    }
  | { page: "repair" | "commission"; trade: Smith }
);
const Provisioner = deferredViews(
  "provisioner",
  () => import("./Provisioner"),
).view((m) => m.Provisioner);

const icons: Partial<Record<Service, typeof Beer>> = {
  Provisioner: ShoppingBasket,
  Tavern: Beer,
  Inn: BedDouble,
  Smithy: Anvil,
  Armorer: Shield,
  Weaponsmith: Swords,
  Recruitment: Users,
  Training: GraduationCap,
  "Magical services": Sparkles,
  Temple: Church,
  Market: Landmark,
  Harbor: Anchor,
  Guildhall: Landmark,
  Library: BookOpen,
  "Noble residence": Castle,
  Moneychanger: Store,
  Healer: HeartPulse,
  Sage: BookOpen,
  "Thieves’ guild": Shield,
};
const banners = import.meta.glob("../assets/world/services/*.webp", {
  eager: true,
  import: "default",
}) as Record<string, string>;
const serviceArt: Record<Service, string> = {
  Provisioner: "Provisioner",
  Tavern: "Tavern",
  Inn: "Inn",
  Stable: "Stables",
  Smithy: "Blacksmith",
  Armorer: "Armorer",
  Weaponsmith: "Weaponsmith",
  Recruitment: "Recruitment",
  Training: "Training",
  "Magical services": "Magical-services",
  Temple: "Temple",
  Market: "Market",
  Harbor: "Docks",
  Guildhall: "Guildhall",
  Moneychanger: "Moneychanger",
  Library: "Library",
  "Noble residence": "Noble-residence",
  Healer: "Healer",
  Sage: "Sage",
  "Black market": "Black-market",
  "Thieves’ guild": "Thieves-guild",
  "Other service": "Other-service",
};
type Props = {
  door: Door;
  openCircle?: () => void;
  hexId: string;
  visit: number;
  characterId: string;
  close: () => void;
  leave?: () => void;
  code: string;
};
export function Settlement({
  leave,
  door,
  openCircle,
  hexId,
  visit,
  characterId,
  close,
  code,
}: Props) {
  const [data, show] = useState<Visit>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    const timeout = window.setTimeout(() => {
      live = false;
      fail(true);
    }, 10000);
    postSheetAction("world.settlement", {
      hexId,
      visit,
      characterId,
      key: door.key,
    })
      .then(({ settlement }) => {
        if (!live) return;
        if (settlement.key !== door.key) throw Error();
        show(settlement);
      })
      .catch(() => {
        if (live) fail(true);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      live = false;
      clearTimeout(timeout);
    };
  }, [door.key, visit, hexId, characterId, attempt]);
  return (
    <SettlementDialog
      leave={leave}
      visit={{ hexId, visit, characterId, key: door.key }}
      openCircle={openCircle}
      code={code}
      door={door}
      data={data}
      close={close}
      failed={failed}
      retry={() => {
        fail(false);
        retry((n) => n + 1);
      }}
    />
  );
}

export function SettlementDialog({
  leave,
  visit,
  openCircle,
  door,
  code,
  data,
  close,
  failed,
  retry,
  preview,
}: {
  door: Door;
  code: string;
  data?: Visit;
  close: () => void;
  leave?: () => void;
  failed?: boolean;
  retry?: () => void;
  preview?: string;
  openCircle?: () => void;
  visit?: Omit<ShopVisit, "serviceId">;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [shop, browse] = useState<ServicePage>();
  const [chosen, choose] = useState<string>();
  const service = data?.entries.find(
    (e) => e.id === chosen && services.some((t) => t === e.type) && !e.closed,
  );
  function selectService(id?: string) {
    if (busy) return;
    choose(id);
    setMap(false);
    const entry = data?.entries.find((e) => e.id === id);
    openShop(
      entry &&
        data &&
        visit &&
        (entry.type === "Provisioner" || isSmith(entry.type))
        ? {
            id: entry.id,
            label: listingName(data.entries, entry),
            page: "purchase",
          }
        : undefined,
    );
    requestAnimationFrame(() => {
      const focus = id
        ? ref.current?.querySelector<HTMLElement>(".settlement-title h2")
        : ref.current?.querySelector<HTMLButtonElement>(
            `.service-door[data-service="${CSS.escape(chosen ?? "")}"]`,
          );
      focus?.focus({ preventScroll: true });
      if (!id) focus?.scrollIntoView({ block: "nearest" });
    });
  }
  const [busy, lock] = useState(false);
  function openShop(next?: ServicePage) {
    if (busy) return;
    browse(next);
    if (ref.current) ref.current.scrollTop = 0;
  }
  const atCounter =
    service?.type === "Moneychanger" && shop && shop.page !== "storage";
  const goBack = () => (atCounter ? openShop() : selectService());
  const [map, setMap] = useState(false);
  const [scale, zoom] = useState(1);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return createPortal(
    <dialog
      className={"settlement-view" + (visit ? " visiting" : "")}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) service ? goBack() : close();
      }}
      aria-label={door.name}
      onClick={(e) => {
        if (!busy && e.target === ref.current) close();
      }}
    >
      <div className="settlement-body">
        <div className="settlement-title">
          <div>
            <small>
              {[preview, code, door.cellKey, data?.kind]
                .filter(Boolean)
                .join("  /  ")}
            </small>
            {(!data || service || map) && <h2 tabIndex={-1}>{door.name}</h2>}
          </div>
          {atCounter && (
            <button disabled={busy} onClick={goBack}>
              ← Moneychanger
            </button>
          )}
          {!service && data?.map && (
            <button
              className="settlement-map"
              aria-pressed={map}
              onClick={() => setMap(!map)}
            >
              {map ? <Castle size={17} /> : <MapIcon size={17} />}
              {map ? "Panorama" : "City map"}
            </button>
          )}
          <button disabled={busy} onClick={close} aria-label="Close settlement">
            <X size={20} />
          </button>
        </div>
        {data && !map && !atCounter && (
          <>
            <div className="place-panorama">
              <img
                className="settlement-banner"
                src={
                  service
                    ? banners[
                        "../assets/world/services/" +
                          serviceArt[service.type as Service] +
                          ".webp"
                      ]
                    : (data.image ??
                      panoramaURL(
                        data.culture,
                        data.scene,
                        visit?.hexId ?? "damocles/" + code,
                      ))
                }
                alt={
                  (service ? listingName(data.entries, service) : data.name) +
                  " panorama"
                }
              />
              <h2>
                {service ? listingName(data.entries, service) : data.name}
              </h2>
              {!service && visit && <span>You are here</span>}
            </div>
            <VisitorDetails
              leave={leave ?? close}
              data={data}
              openCircle={openCircle}
              browse={visit ? openShop : undefined}
              visit={visit}
              selected={service?.id}
              select={selectService}
              busy={busy}
            />
          </>
        )}
        {!data ? (
          failed ? (
            <p role="alert">
              Couldn’t verify this visit. <button onClick={retry}>Retry</button>
            </p>
          ) : (
            <p role="status">Checking your visit…</p>
          )
        ) : shop?.page === "passage" && visit ? (
          <Docks
            characterId={visit.characterId}
            visit={visit.visit}
            label={shop.label}
            lock={lock}
            close={close}
          />
        ) : shop?.page === "storage" && visit ? (
          <CoinStorage
            key={shop.id}
            visit={{ ...visit, serviceId: shop.id }}
            close={() => openShop()}
          />
        ) : (shop?.page === "exchange" ||
            shop?.page === "transfer" ||
            shop?.page === "deposit" ||
            shop?.page === "withdraw") &&
          visit ? (
          <Moneychanger
            key={shop.id}
            visit={{ ...visit, serviceId: shop.id }}
            label={shop.label}
            initial={shop.page}
            lock={lock}
          />
        ) : shop?.page === "training" && visit ? (
          <Trainer
            key={shop.id}
            visit={{ ...visit, serviceId: shop.id }}
            label={shop.label}
            lock={lock}
          />
        ) : (shop?.page === "troops" || shop?.page === "specialists") &&
          visit ? (
          <Recruiter
            key={shop.id + shop.page}
            visit={{ ...visit, serviceId: shop.id }}
            label={shop.label}
            specialists={shop.page === "specialists"}
            lock={lock}
          />
        ) : (shop?.page === "healing" ||
            shop?.page === "donation" ||
            shop?.page === "cleric") &&
          visit ? (
          <Temple
            key={shop.id + shop.page}
            visit={{ ...visit, serviceId: shop.id }}
            label={shop.label}
            page={shop.page}
            lock={lock}
          />
        ) : shop?.page === "sell" && visit ? (
          <EquipmentSale
            key={shop.id}
            visit={{ ...visit, serviceId: shop.id }}
            label={shop.label}
            lock={lock}
          />
        ) : shop && "trade" in shop && visit ? (
          <SmithRequest
            key={shop.id + shop.page}
            visit={{ ...visit, serviceId: shop.id }}
            trade={shop.trade}
            repair={shop.page === "repair"}
          />
        ) : shop?.page === "stable" && visit ? (
          <StableMenu
            key={shop.id}
            visit={{ ...visit, serviceId: shop.id }}
            label={shop.label}
            lock={lock}
          />
        ) : shop?.page === "hospitality" && visit ? (
          <InnMenu
            key={shop.id}
            visit={{ ...visit, serviceId: shop.id }}
            label={shop.label}
            lock={lock}
          />
        ) : shop && visit ? (
          <Provisioner
            key={shop.id}
            visit={{ ...visit, serviceId: shop.id }}
            label={shop.label}
            back={() => selectService()}
            lock={lock}
          />
        ) : map && data.map ? (
          <>
            <div className="settlement-scale">
              <button
                onClick={() => zoom((n) => Math.max(1, n - 0.5))}
                disabled={scale === 1}
                aria-label="Zoom out"
              >
                −
              </button>
              <button onClick={() => zoom(1)}>Fit width</button>
              <button
                onClick={() => zoom((n) => Math.min(4, n + 0.5))}
                disabled={scale === 4}
                aria-label="Zoom in"
              >
                +
              </button>
            </div>
            <div className="settlement-plan" tabIndex={0}>
              <img
                src={data.map}
                style={{ width: scale * 100 + "%" }}
                alt={data.name + " city map"}
              />
            </div>
          </>
        ) : null}
      </div>
    </dialog>,
    document.body,
  );
}
function VisitorDetails({
  leave,
  selected,
  select,
  busy,
  data,
  openCircle,
  browse,
  visit,
}: {
  leave: () => void;
  selected?: string;
  select: (id?: string) => void;
  busy: boolean;
  visit?: Omit<ShopVisit, "serviceId">;
  data: Visit;
  openCircle?: () => void;
  browse?: (shop: ServicePage) => void;
}) {
  const shops = data.entries.filter((e) => services.some((s) => s === e.type));
  function request(
    id: string,
    label: string,
    title: ServiceRequest,
    primary = true,
  ) {
    return chatButton(
      id,
      label,
      title,
      { request: title },
      primary ? "shop-link" : undefined,
    );
  }
  function talk(id: string, label: string, title = "Talk", prompt?: string) {
    return chatButton(id, label, title, { prompt }, "talk-link");
  }
  function chatButton(
    id: string,
    label: string,
    title: string,
    draft: { prompt?: string; request?: ServiceRequest },
    className?: string,
  ) {
    if (!visit) return null;
    const { characterId, ...place } = visit;
    return (
      <button
        type="button"
        className={className}
        aria-label={title + " · " + label}
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent("pcm-open-chat", {
              detail: {
                characterId,
                at: { ...place, serviceId: id },
                ...draft,
              },
            }),
          )
        }
      >
        {title}
      </button>
    );
  }
  if (!selected)
    return (
      <section className="service-directory">
        <h3>Services</h3>
        {shops.map((s) => {
          const Icon = icons[s.type as Service] ?? Store;
          const label = listingName(data.entries, s);
          return (
            <button
              className="service-door"
              data-service={s.id}
              key={s.id}
              disabled={s.closed}
              onClick={() => select(s.id)}
            >
              <Icon size={20} />
              <span>
                {label}
                {s.name && <small>{serviceLabel(s.type)}</small>}
              </span>
              {s.closed ? "Closed" : <ChevronRight size={17} />}
            </button>
          );
        })}
        {openCircle && (
          <button className="service-door" onClick={openCircle}>
            <Orbit size={20} />
            <span>Teleportation circle</span>
            <ChevronRight size={17} />
          </button>
        )}
        {!shops.length && !openCircle && <p>No services are available here.</p>}
        {visit && (
          <button
            type="button"
            className="leave-settlement"
            onClick={leave}
            disabled={busy}
          >
            <ArrowLeft size={18} aria-hidden />
            Leave {data.name}
          </button>
        )}
      </section>
    );
  return (
    <div className="visitor-notes">
      <section>
        {shops
          .filter((s) => s.id === selected)
          .map((s) => {
            const Icon = icons[s.type as Service] ?? Store;
            const label = listingName(data.entries, s);
            const leave = (
              <button
                className="return-services"
                type="button"
                disabled={busy}
                onClick={() => select()}
              >
                <ArrowLeft size={17} aria-hidden="true" /> Leave {label}
              </button>
            );
            const smith = isSmith(s.type) ? s.type : null;
            const buyer = buysEquipment(s.type);
            const rowActions =
              sellsEquipment(s.type) ||
              s.type === "Guildhall" ||
              s.type === "Library" ||
              s.type === "Noble residence" ||
              s.type === "Harbor" ||
              s.type === "Moneychanger" ||
              s.type === "Magical services" ||
              s.type === "Recruitment" ||
              s.type === "Training";
            const detail = [
              s.name && serviceLabel(s.type),
              s.npc !== label && s.npc,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <article
                key={s.id}
                className={
                  "visitor-service" +
                  (s.type === "Moneychanger" ? " bank-menu" : "") +
                  (browse && !s.closed && rowActions ? " equipment-shop" : "")
                }
              >
                <Icon size={23} strokeWidth={1.7} />
                <div>
                  {detail && <small>{detail}</small>}
                  {s.description && <p>{s.description}</p>}
                </div>
                {browse && !s.closed ? (
                  <fieldset disabled={busy} className="visit-actions">
                    {(s.type === "Guildhall" || s.type === "Thieves’ guild") &&
                      request(s.id, label, "Custom order")}
                    {s.type === "Library" && (
                      <>
                        {request(s.id, label, "Research")}
                        {request(s.id, label, "Seek information", false)}
                      </>
                    )}
                    {s.type === "Noble residence" && visit && (
                      <>
                        <button
                          type="button"
                          aria-label={"Deliver message · " + label}
                          onClick={() =>
                            window.dispatchEvent(
                              new CustomEvent("pcm-write-npc-letter", {
                                detail: visit.characterId,
                              }),
                            )
                          }
                        >
                          Deliver message
                        </button>
                      </>
                    )}
                    {s.type === "Harbor" && (
                      <>
                        {visit && (
                          <DockFleet visit={{ ...visit, serviceId: s.id }} />
                        )}
                        {(!data.cellKey || s.automatic) && (
                          <button
                            className="shop-link"
                            onClick={() =>
                              browse({ id: s.id, label, page: "passage" })
                            }
                          >
                            Arrange passage
                          </button>
                        )}
                        {talk(
                          s.id,
                          label,
                          "Hire vessel",
                          "I’d like to charter a vessel. Can we discuss the destination, passengers, cargo, departure and price?",
                        )}
                      </>
                    )}
                    {s.type === "Moneychanger" &&
                      (
                        [
                          ["exchange", "Exchange currency", Coins],
                          ["deposit", "Deposit", Landmark],
                          ["withdraw", "Withdraw", Banknote],
                          [
                            "transfer",
                            "Transfer between accounts",
                            ArrowLeftRight,
                          ],
                          ["storage", "Coin storage", Archive],
                        ] as const
                      ).map(([page, action, Symbol]) => (
                        <button
                          key={page}
                          onClick={() => browse({ id: s.id, label, page })}
                        >
                          <Symbol size={18} />
                          <span>{action}</span>
                          <ChevronRight size={17} />
                        </button>
                      ))}
                    {s.type === "Training" && (
                      <button
                        className="shop-link"
                        onClick={() =>
                          browse({
                            id: s.id,
                            label: trainerName(data, s),
                            page: "training",
                          })
                        }
                      >
                        View training
                      </button>
                    )}
                    {s.type === "Recruitment" && (
                      <>
                        <button
                          className="shop-link"
                          onClick={() =>
                            browse({ id: s.id, label, page: "troops" })
                          }
                        >
                          Recruit troops
                        </button>
                        {talk(
                          s.id,
                          label,
                          "Seek henchmen",
                          "I’m looking for a henchman to join my adventures. Who is available, and what terms would they ask?",
                        )}
                        <button
                          onClick={() =>
                            browse({ id: s.id, label, page: "specialists" })
                          }
                        >
                          Hire specialists
                        </button>
                      </>
                    )}
                    {s.type === "Temple" && (
                      <>
                        <button
                          className="shop-link"
                          onClick={() =>
                            browse({ id: s.id, label, page: "healing" })
                          }
                        >
                          Seek healing
                        </button>
                        <button
                          onClick={() =>
                            browse({ id: s.id, label, page: "cleric" })
                          }
                        >
                          Hire cleric
                        </button>
                        <button
                          onClick={() =>
                            browse({ id: s.id, label, page: "donation" })
                          }
                        >
                          Donate
                        </button>
                      </>
                    )}
                    {s.type === "Magical services" && visit && (
                      <button
                        className="shop-link"
                        onClick={() =>
                          window.dispatchEvent(
                            new CustomEvent("pcm-write-magical-letter", {
                              detail: visit.characterId,
                            }),
                          )
                        }
                      >
                        Send magical letter
                      </button>
                    )}
                    {(s.type === "Inn" || s.type === "Tavern") && (
                      <button
                        className="shop-link"
                        onClick={() =>
                          browse({ id: s.id, label, page: "hospitality" })
                        }
                      >
                        {s.type === "Inn" ? "Room & board" : "Food & drink"}
                      </button>
                    )}
                    {s.type === "Stable" && (
                      <button
                        className="shop-link"
                        onClick={() =>
                          browse({ id: s.id, label, page: "stable" })
                        }
                      >
                        Board mount
                      </button>
                    )}
                    {sellsEquipment(s.type) && !subsistence(data.kind) && (
                      <button
                        className="shop-link"
                        aria-label={
                          s.type === "Provisioner"
                            ? "Shop"
                            : s.type === "Stable"
                              ? "Mounts & supplies · " + label
                              : "Purchase · " + label
                        }
                        onClick={() =>
                          browse({ id: s.id, label, page: "purchase" })
                        }
                      >
                        {s.type === "Provisioner"
                          ? "Shop"
                          : s.type === "Stable"
                            ? "Mounts & supplies"
                            : "Purchase"}
                      </button>
                    )}
                    {buyer && (
                      <button
                        aria-label={"Sell · " + label}
                        onClick={() =>
                          browse({ id: s.id, label, page: "sell" })
                        }
                      >
                        Sell
                      </button>
                    )}
                    {smith && (
                      <>
                        <button
                          aria-label={"Repair · " + label}
                          onClick={() =>
                            browse({
                              id: s.id,
                              label,
                              page: "repair",
                              trade: smith,
                            })
                          }
                        >
                          Repair
                        </button>
                        <button
                          aria-label={"Commission · " + label}
                          onClick={() =>
                            browse({
                              id: s.id,
                              label,
                              page: "commission",
                              trade: smith,
                            })
                          }
                        >
                          {smith === "Armorer"
                            ? "Commission armor"
                            : smith === "Weaponsmith"
                              ? "Commission weapon"
                              : "Commission"}
                        </button>
                      </>
                    )}
                    {s.type === "Noble residence"
                      ? chatButton(
                          s.id,
                          label,
                          "Request audience/talk",
                          { request: "Request audience" },
                          "talk-link",
                        )
                      : talk(
                          s.id,
                          label,
                          s.type === "Temple"
                            ? "Request audience/talk"
                            : "Talk",
                        )}
                    {leave}
                  </fieldset>
                ) : (
                  <>
                    <span className={s.closed ? "closed" : ""}>
                      {s.closed ? "Closed" : "Open"}
                    </span>
                    {leave}
                  </>
                )}
              </article>
            );
          })}
      </section>
    </div>
  );
}
