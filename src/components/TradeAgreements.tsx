import { useState, type ReactNode } from "react";
import { Archive, ArrowLeft } from "lucide-react";
import type { AgreementView } from "../../shared/supply";

export function pastAgreement(a: AgreementView) {
  return a.status !== "active" && a.status !== "pending";
}

export function TradeAgreements({
  agreements,
  initialAgreement,
  heading: Heading,
  children,
}: {
  agreements: AgreementView[];
  initialAgreement?: string;
  heading: "h3" | "h4";
  children: (items: AgreementView[]) => ReactNode;
}) {
  const past = agreements.filter(pastAgreement);
  const [history, setHistory] = useState(() =>
    past.some((a) => a.id === initialAgreement),
  );
  const active = agreements.filter((a) => a.status === "active");
  const pending = agreements
    .filter((a) => a.status === "pending")
    .sort((a, b) => Number(b.respond) - Number(a.respond));
  const items = history ? past : active;
  const Subheading = Heading === "h3" ? "h4" : "h5";
  return (
    <div className="trade-agreements">
      <div className="trade-heading">
        <Heading>{history ? "Trade history" : "Trade agreements"}</Heading>
        <button type="button" onClick={() => setHistory(!history)}>
          {history ? (
            <>
              <ArrowLeft size={16} aria-hidden="true" /> Back to agreements
            </>
          ) : (
            <>
              <Archive size={16} aria-hidden="true" /> Trade history
            </>
          )}
        </button>
      </div>
      {items.length ? (
        children(items)
      ) : (
        <p>
          {history
            ? "No past trade agreements."
            : "No active trade agreements."}
        </p>
      )}
      {!history && pending.length > 0 && (
        <>
          <Subheading>Pending proposals</Subheading>
          {children(pending)}
        </>
      )}
    </div>
  );
}
