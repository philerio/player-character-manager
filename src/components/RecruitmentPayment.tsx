import { useState } from "react";
import type { RecruitmentFunds } from "../../shared/recruitment";
import { rateLabel } from "../../shared/hospitality";
import "./RecruitmentPayment.css";

export function useRecruitmentPayment(
  funds: RecruitmentFunds | undefined,
  wallet: number,
  cost: number,
) {
  const [choice, select] = useState<"wallet" | "treasury">();
  const treasury = funds?.treasury;
  const source = choice ?? (treasury ? "treasury" : "wallet");
  const balance =
    source === "treasury"
      ? treasury?.cp
      : funds?.walletHere
        ? (funds.walletCp ?? wallet)
        : undefined;
  const error =
    balance === undefined
      ? "No eligible account. Refresh the offer to check available funds."
      : balance < cost
        ? "Short by " + rateLabel(cost - balance) + "."
        : "";
  return {
    source,
    select,
    treasuryId: source === "treasury" ? treasury?.territoryId : undefined,
    balance,
    cost,
    error,
    funds,
  };
}

export function RecruitmentPayment({
  payment,
}: {
  payment: ReturnType<typeof useRecruitmentPayment>;
}) {
  const { funds, source, balance, cost, select, error } = payment;
  const treasury = funds?.treasury;
  return (
    <div className="recruit-payment">
      <label>
        Pay for equipment from
        <select
          value={source}
          disabled={!treasury || !funds?.walletHere}
          onChange={(event) =>
            select(event.target.value === "wallet" ? "wallet" : "treasury")
          }
        >
          {treasury && (
            <option value="treasury">{treasury.name} treasury</option>
          )}
          {funds?.walletHere && (
            <option value="wallet">Wallet · Available Purse</option>
          )}
          {!treasury && !funds?.walletHere && (
            <option value="wallet">No account available</option>
          )}
        </select>
      </label>
      {balance !== undefined && (
        <span>
          Balance <strong>{balance ? rateLabel(balance) : "0 gp"}</strong>
          {cost > 0 && balance >= cost && (
            <>
              {" "}
              · After purchase{" "}
              <strong>
                {balance > cost ? rateLabel(balance - cost) : "0 gp"}
              </strong>
            </>
          )}
        </span>
      )}
      {!funds?.walletHere && (
        <small>
          The wallet is available only when the character is at this holding.
        </small>
      )}
      {error && <span role="status">{error}</span>}
    </div>
  );
}
