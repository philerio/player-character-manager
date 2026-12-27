import { coinValueInCopper, purseValueInCopper } from "../../shared/coins";
import type { TransportBoard, TransportChange } from "../../shared/transport";

export function PassageApproval({
  board,
  save,
}: {
  board: TransportBoard;
  save: (command: TransportChange) => void;
}) {
  const r = board.request,
    fare = r?.passage;
  if (!r || !fare) return null;
  const short =
    fare.shareSp * coinValueInCopper.sp > purseValueInCopper(board.balance);
  const expired = Date.now() >= fare.departure;
  const submit = (operation: "approve" | "decline") =>
    save({ operation, signature: r.signature, shareSp: fare.shareSp });
  return (
    <div className="party-invite">
      <strong>
        {r.leader} · {r.label}
      </strong>
      <p>
        {r.path.join(" → ")} ·{" "}
        {new Date(fare.departure).toLocaleString("en-US", {
          timeZone: "America/New_York",
          dateStyle: "medium",
          timeStyle: "short",
        })}{" "}
        ET
      </p>
      <p>
        {fare.berth} · Meals included
        {fare.wagon ? " · Includes your wagon" : ""}
      </p>
      <p>
        Your share <strong>{fare.shareSp} sp</strong> of {fare.totalSp} sp.
        Payment comes from your available purse when the leader boards.
      </p>
      {expired ? (
        <p>This sailing has passed.</p>
      ) : (
        <>
          {short && <p role="alert">Your purse cannot cover this share.</p>}
          {r.approved ? (
            <p>Approved for this sailing only.</p>
          ) : (
            <button
              className="party-primary"
              disabled={short}
              onClick={() => submit("approve")}
            >
              {fare.shareSp
                ? "Approve " +
                  fare.shareSp +
                  " sp" +
                  (fare.wagon ? " and wagon" : "")
                : "Approve wagon trip"}
            </button>
          )}
          <button onClick={() => submit("decline")}>
            {r.approved ? "Withdraw approval" : "Decline"}
          </button>
        </>
      )}
    </div>
  );
}
