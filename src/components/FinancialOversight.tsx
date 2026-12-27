import { useState } from "react";
import { deferredViews } from "./deferredViews";

const Accounts = deferredViews(
  "holding accounts",
  () => import("./EconomyOverview"),
).view((m) => m.default);
const Wallets = deferredViews(
  "financial oversight",
  () => import("./DmWallets"),
).view((m) => m.DmWallets);

export function FinancialOversight({
  characterId,
  children,
  disabled = false,
}: {
  characterId?: string;
  children?: React.ReactNode;
  disabled?: boolean;
}) {
  const [open, toggle] = useState(false);
  const [accounts, showAccounts] = useState(false);
  const label = characterId ? "Finances" : "Financial oversight";
  return (
    <div className="dm-funds">
      <button
        type="button"
        className="secondary-action"
        aria-expanded={open}
        disabled={disabled && !open}
        onClick={() => {
          showAccounts(false);
          toggle(!open);
        }}
      >
        {open ? "Close " + label.toLowerCase() : label}
      </button>
      {open && !disabled && (
        <>
          {!characterId && (
            <button
              className="secondary-action"
              onClick={() => showAccounts(true)}
            >
              Holding accounts
            </button>
          )}
          {children ?? (
            <Wallets key={characterId} characterId={characterId} compact />
          )}
          {!characterId && accounts && (
            <Accounts close={() => showAccounts(false)} />
          )}
        </>
      )}
    </div>
  );
}
