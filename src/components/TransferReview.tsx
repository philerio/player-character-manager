import { ArrowRight, Landmark, UserRound } from "lucide-react";
import { formatCoins } from "../../shared/moneychanger";
import type { CoinBalances } from "../../shared/coins";
import { rateLabel } from "../../shared/hospitality";
import "./TransferReview.css";

export function TransferReview({
  from,
  to,
  before,
  amount,
  after,
  note,
  bank,
  children,
}: {
  from: string;
  to: string;
  before: CoinBalances;
  amount: CoinBalances;
  after: CoinBalances;
  note?: string;
  bank?: {
    percent: number;
    fee: number;
    received: CoinBalances;
    balance: CoinBalances;
  };
  children?: React.ReactNode;
}) {
  const Icon = bank ? Landmark : UserRound;
  return (
    <section className="transfer-review" aria-label="Transfer review">
      <div className="transfer-emblems" aria-hidden>
        <Icon />
        <ArrowRight />
        <Icon />
      </div>
      <h3>
        {formatCoins(bank?.received ?? amount)} to <span>{to}</span>
      </h3>
      <p>From {from}</p>
      <dl>
        <div>
          <dt>Current balance</dt>
          <dd>{formatCoins(before)}</dd>
        </div>
        <div>
          <dt>Transfer</dt>
          <dd>−{formatCoins(amount)}</dd>
        </div>
        {bank && (
          <div>
            <dt>Fee included · {bank.percent}%</dt>
            <dd>{bank.fee ? rateLabel(bank.fee) : "None"}</dd>
          </div>
        )}
        <div>
          <dt>{bank ? from + " after" : "After transfer"}</dt>
          <dd>{formatCoins(after)}</dd>
        </div>
        {bank && (
          <div>
            <dt>{to} after</dt>
            <dd>{formatCoins(bank.balance)}</dd>
          </div>
        )}
      </dl>
      {note && <p className="transfer-note">{note}</p>}
      {children}
    </section>
  );
}
