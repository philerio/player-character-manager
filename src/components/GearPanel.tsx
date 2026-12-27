import {
  ChevronRight,
  Pencil,
  X,
  ArrowRightLeft,
  Footprints,
  Package,
  Plus,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import type { SheetLinks } from "./CharacterSheetView";
import { useState, useEffect, useRef } from "react";
import {
  canEquip,
  personallyHeld,
  catalogById,
  catalogGear,
  unpackRations,
  gearKinds,
  type GearBook,
  type GearChange,
  type GearItem,
  type GearInput,
} from "../../shared/gear";
import { coinsPerPound, equipmentCatalog } from "../../shared/equipment";
import type { movement } from "../../shared/movement";
import type { useGear } from "../app/services/gear";
import { postSheetAction } from "../google-sheets-api";
import type { TransportBoard } from "../../shared/transport";
import "./GearPanel.css";

type Inventory = ReturnType<typeof useGear>;
type Editor = GearItem | "add";
function rationSummary(item: GearItem) {
  const daily = unpackRations(item);
  if (!daily.rationDays) return null;
  const days = daily.quantity;
  const weeks =
    days % 7 === 0
      ? number(days / 7) + (days === 7 ? " week · " : " weeks · ")
      : "";
  return weeks + number(days) + (days === 1 ? " use" : " uses");
}
const blank: GearInput = {
  kind: "Gear",
  quantity: 1,
  weight: null,
  magic: 0,
  name: "",
  bulk: 0,
  location: "carried",
  notes: "",
};
const locationNames = new Map([
  ["carried", "Carried"],
  ["equipped", "Equipped"],
  ["stored", "Stored"],
]);
const bulkOptions = ["Normal", "Fairly bulky", "Bulky", "Very bulky"];
const number = (v: number) => v.toLocaleString("en-US");
const rate = (speed?: number) =>
  speed === undefined
    ? "Pending"
    : speed === 0
      ? "Overloaded"
      : speed === 3
        ? "3–4″"
        : speed + "″";

export function GearPanel({
  inventory,
  load,
  temporaryMovement,
  links,
  balance,
  preview,
  onTransport,
}: {
  inventory: Inventory;
  load?: ReturnType<typeof movement>;
  temporaryMovement?: { speed: number | undefined; range: boolean };
  links?: SheetLinks;
  balance?: string;
  preview: boolean;
  onTransport?: () => void;
}) {
  const { book, busy, error } = inventory;
  const speed = temporaryMovement ? temporaryMovement.speed : load?.speed;
  const range = temporaryMovement ? temporaryMovement.range : speed === 3;
  const distance = (factor: number) =>
    speed === undefined
      ? ""
      : String(speed * factor) + (range ? "–" + (speed + 1) * factor : "");
  const [editor, open] = useState<Editor>();
  function renderItems(worn: boolean) {
    if (!load) return null;
    const rows = load.rows.filter(
      ({ item, carried }) =>
        (item.location === "equipped") === worn &&
        (!onTransport ||
          (item.kind !== "Mount" && (carried || item.location === "stored"))),
    );
    if (!rows.length)
      return <p>{worn ? "Nothing equipped." : "No loose gear."}</p>;
    return (
      <ul className="gear-items">
        {rows.map(({ item, where, total, basis, carried }) => {
          const rations = rationSummary(item);
          return (
            <li key={item.id}>
              <button
                className="gear-line"
                type="button"
                aria-label={"Manage " + item.name}
                disabled={busy}
                onClick={() => open(item)}
              >
                <Package aria-hidden="true" />
                <span>
                  <strong>
                    {rations
                      ? item.name.replace(/\s*\((daily|1 week)\)$/, "")
                      : item.name}
                    {item.magic
                      ? " " + (item.magic > 0 ? "+" : "") + item.magic
                      : ""}
                  </strong>{" "}
                  {rations ? (
                    <small>{rations}</small>
                  ) : (
                    item.quantity !== 1 && <> × {number(item.quantity)}</>
                  )}
                  <small
                    className={
                      item.location === "carried" && !item.bulk && carried
                        ? "gear-secondary"
                        : undefined
                    }
                  >
                    {locationNames.get(item.location) ?? "In " + where}
                    {!carried && item.location !== "stored"
                      ? " · off character"
                      : ""}
                    {item.bulk ? " · " + bulkOptions[item.bulk] : ""}
                    {item.purchase
                      ? " · Paid " +
                        item.purchase.price +
                        " " +
                        item.purchase.coin +
                        " (#" +
                        item.purchase.entry +
                        ")"
                      : ""}
                  </small>
                  {item.notes && <small>{item.notes}</small>}
                </span>
                <span>
                  {item.kind === "Mount"
                    ? "Mount"
                    : total === null
                      ? "—"
                      : number(total) + " cn"}
                  {item.kind !== "Mount" && basis !== "Catalog" && (
                    <small>{basis}</small>
                  )}
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <section className="sheet-gear" aria-label="Inventory and movement">
      <div className="gear-load">
        <div className="gear-actions">
          <h4>Equipment & movement</h4>
          <button
            aria-label="Refresh inventory"
            title="Refresh inventory"
            className="gear-refresh"
            type="button"
            disabled={busy}
            onClick={() => void inventory.refresh()}
          >
            <RefreshCw aria-hidden="true" />
          </button>
        </div>
        {error && !editor && <p role="alert">{error}</p>}
        {!book && busy && <p role="status">Checking inventory…</p>}
        {book && load && (
          <>
            {book.carried !== null && (
              <p role="status">
                Your former carried count was {number(book.carried)}. All coins
                in your purse now count toward load. Use Coin storage at a
                moneychanger for coins left elsewhere.{" "}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void inventory.save({ kind: "coins", carried: null })
                  }
                >
                  Got it
                </button>
              </p>
            )}
            <div className="gear-summary">
              <div>
                <span>
                  {load.personal.missing.length ? "Known load" : "Carried load"}
                </span>
                <strong>{number(load.personal.known)} cn</strong>
                {number(load.personal.known / coinsPerPound)} lb
              </div>
              <div>
                <span>Carried coins</span>
                <strong>
                  {load.coins === null ? "—" : number(load.coins)}
                </strong>
                In purse
              </div>
              <div>
                <span>Movement{preview ? " · preview" : ""}</span>
                <strong>
                  {temporaryMovement && speed !== undefined
                    ? distance(1) + "″"
                    : rate(speed)}
                </strong>
                {speed !== undefined && (speed || temporaryMovement)
                  ? distance(10) + " ft / turn"
                  : temporaryMovement
                    ? "Check condition"
                    : "Check load"}
                {temporaryMovement && (
                  <span>Before adjustment · {rate(load.speed)}</span>
                )}
              </div>
            </div>
            {!!load.personal.missing.length && (
              <p className="gear-warning">
                Needed for movement ·{" "}
                {[...new Set(load.personal.missing)].join(", ")}
              </p>
            )}
            {load.speed === 0 && (
              <p className="gear-warning">
                Move at least {number(load.personal.known - load.limits[3])} cn
                off this character to travel.
              </p>
            )}
            {load.head.kind === "uncovered" ? (
              <p className="gear-warning">
                <ShieldAlert aria-hidden="true" /> uncovered head - AC 10 for
                the head
              </p>
            ) : load.head.kind === "great" ? (
              <p>
                <strong>
                  Great helm
                  {load.head.ac != null && " · head AC " + load.head.ac}
                </strong>{" "}
                · Vision limited to the front {load.head.vision}°. Its weight
                counts even with armor.
              </p>
            ) : (
              <p>
                {load.armor
                  ? "Helmet worn with armor · no added load."
                  : "Helmet worn without body armor · its weight counts."}
              </p>
            )}
            <details>
              <summary>
                <Footprints aria-hidden="true" /> How movement is figured
              </summary>
              <p>
                {load.armor && (
                  <>
                    Wearing {load.armor.name}
                    {load.armorRate
                      ? " · " + rate(load.armorRate) + " limit"
                      : ""}
                    .{" "}
                  </>
                )}
                {load.shield && <>Using {load.shield.name}. </>}
                {!!load.bulk && bulkOptions[load.bulk] + ". "}
                {(load.armor || load.shield) && load.gearAC !== undefined && (
                  <>
                    Gear AC {load.gearAC} before Dexterity and situational
                    adjustments.{" "}
                  </>
                )}
              </p>
              <p>
                10 cn = 1 lb. Weight includes carried and equipped items, their
                contents and the coins you carry. The slowest limit from weight,
                bulk or armor applies. The DM chooses within 3–4″.
              </p>
              {!load.personal.missing.includes("Strength allowance") && (
                <p>
                  With Strength · normal through {number(load.limits[0])} cn, 9″
                  through {number(load.limits[1])}, 6″ through{" "}
                  {number(load.limits[2])}, maximum {number(load.limits[3])} cn.
                </p>
              )}
              <p>
                Each inch gives 10 feet per exploration turn or combat round, or
                one mile per half day before terrain. Worn magic armor weighs
                half and improves one movement band. One worn outfit, a small
                helm worn with armor and ordinary thieves’ tools are exempt.
              </p>
            </details>
            {load.mounts.length > 0 && onTransport && (
              <button
                type="button"
                className="gear-store"
                onClick={onTransport}
              >
                Mounts &amp; vehicles <ChevronRight size={16} />
              </button>
            )}
            {!onTransport && (
              <>
                {load.mounts.map(({ item, known, speed, stats, missing }) => (
                  <p key={item.id} className="gear-mount">
                    <strong>
                      {item.name} · cargo {number(known)} cn
                    </strong>{" "}
                    {stats && (
                      <>
                        · {rate(speed)} · normal {number(stats[1])} / maximum{" "}
                        {number(stats[2])} cn
                      </>
                    )}
                    {missing.length ? " · check " + missing.join(", ") : ""} ·
                    Rider excluded.
                  </p>
                ))}
              </>
            )}
            <div className="gear-list gear-equipped">
              <h4>Equipped</h4>
              {renderItems(true)}
            </div>
          </>
        )}
      </div>
      {book && load && (
        <div className="gear-list">
          <div className="gear-actions">
            <h4>Inventory</h4>
            <button
              type="button"
              className="gear-add"
              disabled={busy}
              onClick={() => open("add")}
            >
              <Plus aria-hidden="true" /> Add item
            </button>
          </div>
          {renderItems(false)}
          {links && (
            <button
              type="button"
              className="gear-line gear-purse"
              onClick={() => links.navigate("wallet")}
            >
              <Wallet aria-hidden="true" />
              <span>
                <strong>Available Purse</strong>
                <small>
                  {balance ??
                    (load.coins === null
                      ? "Wallet"
                      : number(load.coins) + " coins")}
                </small>
              </span>
              <span>
                {load.coins === null ? "—" : number(load.coins) + " cn"}
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
          )}
          {editor && (
            <GearDialog
              editor={editor}
              book={book}
              inventory={inventory}
              onTransport={onTransport}
              close={() => open(undefined)}
            />
          )}
        </div>
      )}
    </section>
  );
}

function editable({ id, purchase, ...data }: GearItem) {
  return data;
}
function GearDialog({
  book,
  editor,
  inventory,
  close,
  onTransport,
}: {
  book: GearBook;
  editor: Editor;
  inventory: Inventory;
  close: () => void;
  onTransport?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const old = typeof editor === "object" ? editor : undefined;
  const weeklyPack = old && !old.rationDays && !!rationSummary(old);
  const [original] = useState<GearInput>(() => (old ? editable(old) : blank));
  const [item, set] = useState(original);
  const [mode, choose] = useState<
    "actions" | "transfer" | "edit" | "use" | "remove"
  >(old ? "actions" : "edit");
  const [quantity, use] = useState("1");
  const [amount, setAmount] = useState(String(item.quantity));
  const { busy, error } = inventory;
  useEffect(() => {
    const popup = dialog.current!;
    popup.showModal?.();
    return () => popup.close?.();
  }, []);
  const source = item.catalogId ? catalogById.get(item.catalogId) : undefined;
  const mounts = item.kind === "Mount";
  const save = async (change: GearChange) => {
    if (await inventory.save(change)) close();
  };
  const change = (patch: Partial<GearInput>) => set({ ...item, ...patch });
  function submit() {
    if (old && mode === "remove") return save({ kind: "remove", id: old.id });
    if (old && mode === "use")
      return save({ kind: "use", id: old.id, quantity: Number(quantity) });
    const data = { ...item, quantity: Number(amount), name: item.name.trim() };
    return save(
      old
        ? { kind: "edit", id: old.id, item: data }
        : { kind: "add", item: data },
    );
  }
  const title = editor === "add" ? "Add owned item" : editor.name;
  const [moving, transfer] = useState(false);
  const worn = old?.location === "equipped";
  return (
    <dialog
      ref={dialog}
      className="gear-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy && !moving) close();
      }}
    >
      {old && (mode === "actions" || mode === "transfer") ? (
        <div className="item-popup">
          <div className="item-title">
            <h4>{old.name}</h4>
            <button
              type="button"
              aria-label="Edit item details"
              title="Edit item details"
              disabled={busy || moving}
              onClick={() => choose("edit")}
            >
              <Pencil size={16} />
            </button>
            <button
              type="button"
              disabled={busy || moving}
              aria-label="Close"
              onClick={close}
            >
              <X size={19} />
            </button>
          </div>
          {mode === "transfer" ? (
            <GearTransfer
              book={book}
              item={old}
              moving={moving}
              transfer={transfer}
              inventory={inventory}
              close={close}
              back={() => choose("actions")}
              transport={onTransport}
            />
          ) : (
            <>
              {(worn ||
                canEquip(old.kind) ||
                catalogById.get(old.catalogId ?? "")?.category ===
                  "Clothing") && (
                <button
                  type="button"
                  className="gear-add"
                  disabled={busy}
                  onClick={() =>
                    void save({
                      kind: "edit",
                      id: old.id,
                      item: {
                        ...editable(old),
                        location: worn ? "carried" : "equipped",
                      },
                    })
                  }
                >
                  {worn ? "Unequip" : "Equip"}
                </button>
              )}
              {onTransport && old.kind !== "Mount" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => choose("transfer")}
                >
                  <ArrowRightLeft size={16} />
                  Transfer to mount or vehicle
                </button>
              )}
              {weeklyPack ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void save({
                      kind: "edit",
                      id: old.id,
                      item: unpackRations(editable(old)),
                    })
                  }
                >
                  Unpack into daily uses
                </button>
              ) : (
                ["Supplies", "Ammunition"].includes(old.kind) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => choose("use")}
                  >
                    Use
                  </button>
                )
              )}
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h4>{title}</h4>
          {!old && <p>Record gear you already own. This won’t spend coins.</p>}
          {old && rationSummary(old) && (
            <p>
              {rationSummary(old)} · Quantity is in{" "}
              {old.rationDays ? "daily uses" : "weekly packs"}.{" "}
              {weeklyPack && "Unpacking keeps the same food and weight."}
            </p>
          )}
          {old?.purchase && (
            <p>
              Paid {old.purchase.price} {old.purchase.coin} (#
              {old.purchase.entry})
            </p>
          )}
          <fieldset disabled={busy}>
            {mode === "remove" ? (
              <p>
                Remove all {old?.quantity} from the inventory? This keeps the
                payment record and gives no refund.
              </p>
            ) : mode === "use" ? (
              <>
                <label>
                  {old?.rationDays ? "Days used" : "Quantity used"} out of{" "}
                  {old?.quantity}
                  <input
                    type="number"
                    min={1}
                    max={old?.quantity}
                    required
                    value={quantity}
                    onChange={(e) => use(e.target.value)}
                  />
                </label>
                <p>Using the last one removes the entry.</p>
              </>
            ) : (
              <>
                {!old && (
                  <label>
                    Choose an item
                    <select
                      name="catalog"
                      value={item.catalogId ?? ""}
                      onChange={(e) => {
                        const source = catalogById.get(e.target.value);
                        const data = source ? catalogGear(source) : blank;
                        set(data);
                        setAmount(String(data.quantity));
                      }}
                    >
                      <option value="">Custom item</option>
                      {[
                        ...new Set(equipmentCatalog.map((i) => i.category)),
                      ].map((category) => (
                        <optgroup key={category} label={category}>
                          {equipmentCatalog
                            .filter((i) => i.category === category)
                            .map((i) => (
                              <option value={i.id} key={i.id}>
                                {i.name}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                )}
                <div className="gear-pair">
                  <label>
                    Item name
                    <input
                      name="gearName"
                      required
                      maxLength={100}
                      value={item.name}
                      onChange={(e) => change({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    {item.rationDays ? "Daily uses" : "Quantity"}
                    <input
                      name="gearCount"
                      type="number"
                      min={1}
                      max={item.rationDays ? 13999860 : 1999980}
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </label>
                  {!source && (
                    <label>
                      Type
                      <select
                        name="kind"
                        value={item.kind}
                        onChange={(e) =>
                          change({
                            kind: e.target.value as GearInput["kind"],
                            weapon: undefined,
                            armorRate: undefined,
                            includedHelmet: undefined,
                            magic: 0,
                            ...(e.target.value === "Mount"
                              ? { location: "stored" }
                              : {}),
                          })
                        }
                      >
                        {gearKinds.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {!source && item.kind === "Armor" && (
                    <label>
                      Base movement
                      <select
                        value={item.armorRate ?? ""}
                        onChange={(e) =>
                          change({
                            armorRate: e.target.value
                              ? (Number(
                                  e.target.value,
                                ) as GearInput["armorRate"])
                              : undefined,
                          })
                        }
                      >
                        <option value="">Unknown</option>
                        {[6, 9, 12].map((n) => (
                          <option key={n} value={n}>
                            {n}″
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {!mounts && (
                    <label>
                      Location
                      <select
                        name="location"
                        value={item.location}
                        onChange={(e) => change({ location: e.target.value })}
                      >
                        {[...locationNames].map(([v, label]) => (
                          <option key={v} value={v}>
                            {label}
                          </option>
                        ))}
                        {book.items
                          .filter(
                            (i) =>
                              i.id !== old?.id &&
                              i.quantity === 1 &&
                              ["Mount", "Container"].includes(i.kind),
                          )
                          .map((i) => (
                            <option key={i.id} value={i.id}>
                              In / on {i.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {!mounts && (
                    <label>
                      {item.rationDays
                        ? "Weight per seven days (cn)"
                        : "Weight each (cn)"}
                      <input
                        type="number"
                        name="weight"
                        min={0}
                        max={1000000}
                        value={item.weight ?? ""}
                        placeholder="Unknown"
                        onChange={(e) =>
                          change({
                            weight:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  )}
                  {!mounts && (
                    <label>
                      Bulk
                      <select
                        name="bulk"
                        value={item.bulk}
                        onChange={(e) =>
                          change({
                            bulk: Number(e.target.value) as GearInput["bulk"],
                          })
                        }
                      >
                        {bulkOptions.map((v, i) => (
                          <option key={v} value={i}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {["Armor", "Shield", "Weapon"].includes(item.kind) && (
                    <label>
                      Magic bonus
                      <input
                        type="number"
                        name="magic"
                        min={-10}
                        max={10}
                        key={item.catalogId ?? item.kind}
                        defaultValue={item.magic}
                        onChange={(e) =>
                          change({ magic: Number(e.target.value) })
                        }
                      />
                    </label>
                  )}
                  {item.kind === "Weapon" && (
                    <label>
                      Weapon type
                      <input
                        name="weapon"
                        maxLength={80}
                        placeholder="e.g. Light lance"
                        value={item.weapon ?? ""}
                        onChange={(e) => change({ weapon: e.target.value })}
                      />
                    </label>
                  )}
                </div>
                {source && !mounts && (
                  <p>
                    Catalog · {source.name} ·{" "}
                    {source.encumbrance === "—"
                      ? "no listed weight"
                      : source.encumbrance}
                    {["e016", "e054", "e058"].includes(source.id)
                      ? " per pack. Enter individual rounds above."
                      : ""}
                    {source.id === "e045"
                      ? " · Type Light lance, Medium lance or Heavy lance for automatic weight."
                      : ""}
                  </p>
                )}
                <label>
                  Notes
                  <input
                    name="notes"
                    maxLength={400}
                    value={item.notes}
                    placeholder="Size, contents or DM ruling"
                    onChange={(e) => change({ notes: e.target.value })}
                  />
                </label>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="gear-actions">
              <button className="gear-add" type="submit">
                {busy
                  ? "Saving…"
                  : mode === "remove"
                    ? "Confirm removal"
                    : mode === "use"
                      ? "Confirm use"
                      : editor === "add"
                        ? "Add to inventory"
                        : "Save changes"}
              </button>
              <button
                type="button"
                onClick={mode === "edit" ? close : () => choose("edit")}
              >
                {mode === "edit" ? "Cancel" : "Back"}
              </button>
              {old && mode === "edit" && (
                <>
                  {weeklyPack ? (
                    <button
                      type="button"
                      disabled={
                        item !== original || amount !== String(old.quantity)
                      }
                      onClick={() =>
                        void save({
                          kind: "edit",
                          id: old.id,
                          item: unpackRations(editable(old)),
                        })
                      }
                    >
                      Unpack into daily uses
                    </button>
                  ) : (
                    <button type="button" onClick={() => choose("use")}>
                      Use
                    </button>
                  )}
                  <button type="button" onClick={() => choose("remove")}>
                    Remove
                  </button>
                </>
              )}
            </div>
          </fieldset>
        </form>
      )}
    </dialog>
  );
}
function GearTransfer({
  book,
  item,
  inventory,
  close,
  back,
  transport,
  moving,
  transfer,
}: {
  book: GearBook;
  item: GearItem;
  inventory: Inventory;
  close: () => void;
  back: () => void;
  transport?: () => void;
  moving: boolean;
  transfer: (v: boolean) => void;
}) {
  const [b, set] = useState<TransportBoard>();
  const [error, fail] = useState("");
  const [count, amount] = useState(String(item.quantity));
  const n = Number(count);
  const characterId = book.characterId;
  useEffect(() => {
    let active = true;
    void postSheetAction("world.transport", { characterId }).then(
      (board) => {
        if (active && board.characterId === characterId) set(board);
      },
      (e) => {
        if (active) fail(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, [characterId]);
  const choices = [...(b?.holds ?? []), ...(b?.wagons ?? [])].filter(
    (w) => w.here,
  );
  async function send(w: (typeof choices)[number]) {
    if (!b || moving) return;
    transfer(true);
    fail("");
    try {
      const contents = {
        item: item.id,
        quantity: n,
        stamp: b.stamp,
        characterId,
      };
      await postSheetAction(
        "world.transport.change",
        "limit" in w
          ? { ...contents, operation: "pack", hold: w.id }
          : { ...contents, operation: "load", wagon: w.id },
      );
      window.dispatchEvent(new Event("pcm-travel-changed"));
      await inventory.refresh();
      close();
    } catch (e) {
      fail(e instanceof Error ? e.message : "Check the load and try again.");
    } finally {
      transfer(false);
    }
  }
  return (
    <>
      {!b ? (
        !error && <p>Checking transport…</p>
      ) : b.gearRevision !== undefined && b.gearRevision !== book.revision ? (
        <p>Inventory changed. Refresh your equipment.</p>
      ) : b.travelling ? (
        <p>Transfer gear at your next stop.</p>
      ) : !personallyHeld(item, book.items) ? (
        <p>Carry this item first.</p>
      ) : choices.length ? (
        <>
          <strong>Transfer to</strong>
          {item.quantity > 1 && (
            <label>
              Quantity
              <input
                type="number"
                min={1}
                max={item.quantity}
                value={count}
                onChange={(e) => amount(e.target.value)}
                disabled={moving}
              />
            </label>
          )}
          {choices.map((w) => (
            <button
              type="button"
              key={w.id}
              disabled={
                moving || !Number.isSafeInteger(n) || n < 1 || n > item.quantity
              }
              onClick={() => void send(w)}
            >
              {"mount" in w && w.mount
                ? (b.animals.find((a) => a.id === w.mount)?.name ?? "Mount") +
                  " · "
                : ""}
              {w.name}
            </button>
          ))}
          {item.location === "equipped" && (
            <small>Transferring this item also unequips it.</small>
          )}
        </>
      ) : (
        <>
          <p>No storage here. Fit saddlebags or bring a vehicle.</p>
          <button
            type="button"
            onClick={() => {
              close();
              transport?.();
            }}
          >
            Mounts &amp; vehicles
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={moving} type="button" onClick={back}>
        Back
      </button>
    </>
  );
}
