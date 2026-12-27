import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type CoinBalances, coinValueInCopper } from "../app/core";
import { purseValueInCopper, type EquipmentItem } from "../app/wallet";
import { equipmentCatalog } from "../../shared/equipment";

export function PurchaseModal({
  databaseWallet,
  busy,
  failure,
  balances,
  onClose,
  onPurchase,
}: {
  balances: CoinBalances;
  onClose: () => void;
  databaseWallet?: boolean;
  busy?: boolean;
  failure?: string;
  onPurchase: (item: EquipmentItem, quantity: number, note: string) => void;
}) {
  const modalRef = useRef<HTMLElement>(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<EquipmentItem | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const filteredItems = equipmentCatalog.filter((item) =>
    `${item.name} ${item.category}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const parsedQuantity = quantity === "" ? NaN : Number(quantity);
  const validQuantity =
    Number.isInteger(parsedQuantity) &&
    parsedQuantity >= 1 &&
    parsedQuantity <= 99999
      ? parsedQuantity
      : null;
  const total = selected && validQuantity ? selected.amount * validQuantity : 0;
  const purseValue = purseValueInCopper(balances);
  const purchaseValue = selected ? total * coinValueInCopper[selected.coin] : 0;

  useEffect(() => {
    modalRef.current?.focus({ preventScroll: true });
  }, []);

  function purchase() {
    if (!selected) return;
    if (validQuantity === null) {
      setError("Enter a quantity from 1 to 99,999.");
      return;
    }
    if (purseValue < purchaseValue) {
      setError(
        `Insufficient funds. This purchase costs ${total} ${selected.coin}.`,
      );
      return;
    }
    onPurchase(selected, validQuantity, note.trim());
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={modalRef}
        tabIndex={-1}
        className="modal purchase-modal ornamental-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="purchase-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <X />
        </button>
        <p className="eyebrow">Basic equipment and supplies</p>
        <h2 id="purchase-title">Purchase Equipment</h2>
        <input
          className="equipment-search"
          type="search"
          placeholder="Search equipment"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <p className="encumbrance-note">
          {databaseWallet
            ? "A purchase pays from this purse and adds the item to this character’s inventory."
            : "This wallet records the cost only."}
        </p>
        <div className="equipment-list">
          {filteredItems.map((item) => (
            <button
              type="button"
              key={`${item.category}-${item.name}`}
              className={
                selected === item ? "equipment-row selected" : "equipment-row"
              }
              onClick={() => {
                setSelected(item);
                setQuantity("1");
                setError("");
              }}
            >
              <span>
                <strong>{item.name}</strong>
                <small>{item.category}</small>
              </span>
              <span className="equipment-price">
                {item.amount} {item.coin}
              </span>
              <span className="equipment-encumbrance">
                {item.encumbrance === "—" ? "—" : `${item.encumbrance} enc.`}
              </span>
            </button>
          ))}
          {!filteredItems.length && (
            <p className="empty-ledger">No matching equipment.</p>
          )}
        </div>
        {selected && (
          <div className="purchase-selection">
            <div>
              <strong>{selected.name}</strong>
              <span>
                {total} {selected.coin} total
              </span>
            </div>
            <label>
              Quantity
              <input
                type="number"
                min="1"
                step="1"
                value={quantity}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  setError("");
                }}
              />
            </label>
            <label className="purchase-note">
              Note
              <input
                className="transaction-note-input"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="add note"
                maxLength={250}
              />
            </label>
            {(error || failure) && (
              <p className="purchase-error" role="alert">
                {error || failure}
              </p>
            )}
            <button
              className="primary-action"
              type="button"
              onClick={purchase}
              disabled={busy || !selected.amount}
            >
              {!selected.amount
                ? "Unpriced · Add on the sheet"
                : busy
                  ? "Saving…"
                  : `Purchase for ${total} ${selected.coin}`}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
