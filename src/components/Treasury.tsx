import { CharacterOptions } from "./CharacterOptions";
import { useState } from "react";
import { acceptsDelivery, type GrantPermission } from "../../shared/accounts";
import type { TreasuryControls } from "../app/useDatabaseWallet";

export type DelegateOption = { characterId: string; name: string };
type Account = TreasuryControls["accounts"][number];
type Props = {
  controls: TreasuryControls;
  openLedger?: (accountId: string) => void;
  delegates?: DelegateOption[];
  busy: boolean;
};
const levels = {
  view: "Balance only",
  deposit: "Balance and deposits",
  withdraw: "Balance and withdrawals",
  both: "Balance, deposits and withdrawals",
};
export function Treasury(props: Props) {
  const [selected, select] = useState("");
  const [opened, setOpened] = useState(false);
  const { accounts } = props.controls;
  const current = accounts.find((a) => a.id === selected) ?? accounts[0];
  if (!current) return null;
  return (
    <details
      className="ornamental-card treasury"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary>Territory treasury &middot; {current.access.name}</summary>
      {accounts.length > 1 && (
        <label>
          Treasury
          <select value={current.id} onChange={(e) => select(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.access.name}
                {a.access.permission !== "owner" ? " (shared)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      <TreasuryDetails
        key={current.id + current.access.permission}
        {...props}
        delegates={opened ? props.delegates : undefined}
        account={current}
      />
    </details>
  );
}
function TreasuryDetails({
  controls,
  openLedger,
  account,
  delegates,
  busy,
}: Props & { account: Account }) {
  const { balance, access } = account;
  const owner = access.permission === "owner";
  return (
    <>
      <p>
        <strong>
          {balance.pp} pp &middot; {balance.gp} gp &middot; {balance.sp} sp
          &middot; {balance.cp} cp
        </strong>
      </p>
      {access.permission !== "owner" && (
        <p>Shared access &middot; {levels[access.permission]}</p>
      )}
      {access.onHold && <p>This holding is on hold.</p>}
      {controls.payments && acceptsDelivery(access) && (
        <p>
          Use Transfer to treasury at the top of Wallet for delivery from
          anywhere (10% fee).
        </p>
      )}
      {!access.onHold && access.permission !== "view" && (
        <p>Move coins at a moneychanger in this holding’s regional hex.</p>
      )}
      {owner && controls.payments && openLedger && (
        <button type="button" onClick={() => openLedger(account.id)}>
          View treasury ledger
        </button>
      )}
      {owner && (delegates || !!access.grants?.length) && (
        <Sharing
          key={"access:" + access.revision}
          account={account}
          controls={controls}
          delegates={delegates}
          busy={busy}
        />
      )}
    </>
  );
}
function Sharing({
  controls,
  account,
  delegates,
  busy,
}: Props & { account: Account }) {
  const { access } = account;
  const [recipient, choose] = useState("");
  const [permission, setPermission] = useState<keyof typeof levels>("view");
  const selected = delegates?.find((c) => c.characterId === recipient);
  const current = access.grants?.find((g) => g.characterId === recipient);
  function change(character: DelegateOption, value: GrantPermission) {
    if (busy || !delegates || access.revision === undefined) return;
    const message =
      value === "none"
        ? "Remove " + character.name + "'s access to " + access.name + "?"
        : "Give " +
          character.name +
          " access to " +
          access.name +
          "? " +
          levels[value] +
          (value === "both" || value === "withdraw"
            ? ". They can withdraw the entire balance."
            : "");
    if (window.confirm(message))
      void controls.setAccess(
        account.id,
        access.revision,
        character.characterId,
        value,
      );
  }
  return (
    <section aria-label="Treasury access" className="treasury-sharing">
      <strong>Treasury access</strong>
      {access.grants?.map((g) => (
        <p key={g.characterId}>
          {g.name} &middot; {levels[g.permission]}{" "}
          {delegates && (
            <button
              type="button"
              className="secondary-action"
              disabled={busy}
              onClick={() => change(g, "none")}
              aria-label={"Revoke access for " + g.name}
            >
              Revoke
            </button>
          )}
        </p>
      ))}
      {delegates && delegates.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (selected) change(selected, permission);
          }}
        >
          <label>
            Character
            <select
              required
              value={recipient}
              onChange={(e) => {
                choose(e.target.value);
                setPermission(
                  access.grants?.find((g) => g.characterId === e.target.value)
                    ?.permission ?? "view",
                );
              }}
            >
              <option value="">Choose character</option>
              <CharacterOptions characters={delegates} />
            </select>
          </label>
          <label>
            Permission
            <select
              value={permission}
              onChange={(e) =>
                setPermission(e.target.value as keyof typeof levels)
              }
            >
              {Object.entries(levels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy || !selected || current?.permission === permission}
            className="primary-button"
          >
            {current ? "Update access" : "Grant access"}
          </button>
        </form>
      )}
    </section>
  );
}
