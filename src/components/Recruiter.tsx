import { offerTitle, SoldierType } from "./SoldierType";
import { useRef, useState } from "react";
import type { ShopVisit } from "../../shared/provisioner";
import {
  armory,
  outfit,
  specialists as rates,
  troopChoices,
  type Kit,
  type Offer,
  type RecruitmentOrder,
  type Recruited,
} from "../../shared/recruitment";
import {
  soldierWageBreakdown,
  SOLDIER_MONTHLY_WAGES_GP,
} from "../../shared/soldierPay";
import { rateLabel } from "../../shared/hospitality";
import type { EquipmentItem } from "../../shared/equipment";
import { postSheetAction } from "../google-sheets-api";
import { captureSession, checkCharacter } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import {
  RecruitmentPayment,
  useRecruitmentPayment,
} from "./RecruitmentPayment";
import "./Recruiter.css";

type Submit = (order: RecruitmentOrder) => void;

export function Recruiter({
  visit,
  label,
  specialists,
  lock,
}: {
  visit: ShopVisit;
  label: string;
  specialists: boolean;
  lock: (value: boolean) => void;
}) {
  const [result, setResult] = useState<Recruited>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const writing = useRef(false);
  const retry = useRef<{ key: string; id: string } | undefined>(undefined);
  const { characterId, ...at } = visit;
  async function submit(order: RecruitmentOrder) {
    if (writing.current) return;
    writing.current = true;
    const access = captureSession();
    lock(true);
    wait(true);
    fail("");
    const key = JSON.stringify(order);
    if (retry.current?.key !== key)
      retry.current = { key, id: crypto.randomUUID() };
    try {
      const response = await postSheetAction("world.recruit", {
        ...visit,
        order,
        commandId: retry.current.id,
      });
      access.check();
      if (response.retainer) {
        checkCharacter(characterId, response.retainer);
        window.dispatchEvent(
          new CustomEvent("pcm-hirelings-changed", { detail: characterId }),
        );
        if (order.kind === "hire") {
          window.dispatchEvent(new Event("pcm-holding-refresh"));
          window.dispatchEvent(
            new CustomEvent("pcm-wallet-changed", { detail: characterId }),
          );
        }
      }
      setResult(response);
      retry.current = undefined;
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      writing.current = false;
      lock(false);
      wait(false);
    }
  }
  function ask(prompt: string) {
    window.dispatchEvent(
      new CustomEvent("pcm-open-chat", { detail: { characterId, at, prompt } }),
    );
  }
  const hired = result?.retainer;
  const offer = result?.offer;
  return (
    <section className="hospitality recruiter">
      <header>
        <h2>{specialists ? "Hire specialists" : "Recruit troops"}</h2>
        <small>{label}</small>
      </header>
      <fieldset disabled={busy}>
        {hired ? (
          <>
            <p role="status" className="service-receipt">
              <strong>{hired.name}</strong> added to Hirelings ·{" "}
              {hired.type === "force" ? hired.men + " × " : ""}
              {hired.role} · {hired.wageGp} gp/month.
            </p>
            {specialists && (
              <button onClick={() => setResult(undefined)}>
                Hire another specialist
              </button>
            )}
          </>
        ) : specialists ? (
          <Specialist
            submit={submit}
            ask={() =>
              ask(
                "I need a specialist outside the usual trades. Can you help me find one? ",
              )
            }
          />
        ) : !offer ? (
          <>
            <p>
              One offer per character in this settlement each day. You can
              review equipment costs and wages before hiring.
            </p>
            <button
              className="service-buy"
              onClick={() => void submit({ kind: "offer" })}
            >
              Check today’s offer
            </button>
          </>
        ) : offer.status !== "available" ? (
          <p role="status" className="service-receipt">
            Today’s offer was{" "}
            {offer.status === "recruited" ? "accepted" : "declined"}. Check
            again tomorrow.
          </p>
        ) : (
          <Troops
            key={offer.offerId}
            offer={offer}
            funds={result.funds}
            balance={result.balance!}
            submit={submit}
            ask={ask}
          />
        )}
        {error && <p role="alert">{error}</p>}
        {offer?.status === "available" && (
          <button
            className="recruit-refresh"
            onClick={() => void submit({ kind: "offer" })}
          >
            Refresh offer and purse
          </button>
        )}
      </fieldset>
      {busy && <p role="status">Checking with the recruiter…</p>}
    </section>
  );
}
function Specialist({ submit, ask }: { submit: Submit; ask: () => void }) {
  const [hire, choose] = useState<(typeof rates)[number]>(rates[0]);
  const [name, setName] = useState("");
  return (
    <>
      {rates.map((r) => (
        <label className="service-row" key={r.role}>
          <input
            type="radio"
            name="specialist"
            value={r.role}
            checked={hire === r}
            onChange={() => choose(r)}
          />
          <strong>{r.role}</strong>
          <span>{r.gp} gp/month</span>
        </label>
      ))}
      <label>
        Hireling name
        <input
          required
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <p>
        No advance payment. Assign the hireling to a holding for monthly
        payroll. Hire mine engineers at the mine.
      </p>
      <button
        className="service-buy"
        disabled={!name.trim()}
        onClick={() =>
          submit({ kind: "specialist", ...hire, name: name.trim() })
        }
      >
        Hire for {hire.gp} gp/month
      </button>
      <button onClick={ask}>Talk about another trade</button>
    </>
  );
}
function Troops({
  offer,
  balance,
  funds,
  submit,
  ask,
}: {
  offer: Offer;
  balance: number;
  funds?: Recruited["funds"];
  submit: Submit;
  ask: (prompt: string) => void;
}) {
  const choices = troopChoices(offer.soldierType);
  const [type, choose] = useState(choices[0]);
  const [decline, confirm] = useState(false);
  return (
    <>
      <h3>{offerTitle(offer)}</h3>
      <small>
        {offer.rollDate} · d100 {offer.percentileRoll} · d10{" "}
        {offer.quantityRoll}
      </small>
      <SoldierType choices={choices} value={type} onChange={choose} />
      {SOLDIER_MONTHLY_WAGES_GP[type] ? (
        <Equip
          key={type}
          type={type}
          offer={offer}
          balance={balance}
          funds={funds}
          submit={submit}
          declining={decline}
        />
      ) : (
        <p>
          This rank needs an agreed wage. Discuss terms with the recruiter and
          record the hire in Hirelings.
        </p>
      )}
      {(!SOLDIER_MONTHLY_WAGES_GP[type] ||
        offer.soldierType.endsWith("or leader")) && (
        <button
          onClick={() =>
            ask(
              "I’d like to discuss wages and terms for today’s offer of " +
                offer.quantity +
                " × " +
                (type || offer.soldierType) +
                ". ",
            )
          }
        >
          Discuss terms
        </button>
      )}
      {decline ? (
        <div>
          <p>Declining uses today’s offer for this settlement.</p>
          <button onClick={() => confirm(false)}>Keep offer</button>{" "}
          <button
            onClick={() => submit({ kind: "decline", offerId: offer.offerId })}
          >
            Confirm decline
          </button>
        </div>
      ) : (
        <button onClick={() => confirm(true)}>Decline offer</button>
      )}
    </>
  );
}

function starterKit(type: string): Kit {
  const { rules } = armory(type);
  const weapons: string[] = [];
  if (rules.requireMelee) weapons.push("Spear");
  const required = rules.requiredMissileWeapons;
  if (required && !required.includes("Spear")) weapons.push(required[0]);
  if (type === "slinger") weapons.push("Sling and bullets (dozen)");
  return { armor: "Unarmored", shield: "", weapons };
}
function Equip({
  type,
  offer,
  balance,
  funds,
  submit,
  declining,
}: {
  type: string;
  offer: Offer;
  balance: number;
  funds?: Recruited["funds"];
  submit: Submit;
  declining: boolean;
}) {
  const [name, nameForce] = useState("");
  const [kit, equip] = useState(() => starterKit(type));
  const { armor, weapons, shields } = armory(type);
  const { cost, error } = outfit(type, kit, offer.quantity);
  const wages = soldierWageBreakdown(type, offer.quantity)!;
  const options = (items: EquipmentItem[]) =>
    items.map((item) => (
      <option value={item.name} key={item.id}>
        {item.name} · {item.amount} {item.coin}
      </option>
    ));
  const payment = useRecruitmentPayment(
    funds ?? { walletHere: true },
    balance,
    cost,
  );
  return (
    <>
      <label>
        New force name
        <input
          maxLength={120}
          value={name}
          onChange={(e) => nameForce(e.target.value)}
        />
      </label>
      <h3>Gear per soldier</h3>
      <div className="recruit-kit">
        <label>
          Armor
          <select
            value={kit.armor}
            onChange={(e) => equip({ ...kit, armor: e.target.value })}
          >
            <option>Unarmored</option>
            {options(armor)}
          </select>
        </label>
        {shields.length > 0 && (
          <label>
            Shield
            <select
              value={kit.shield}
              onChange={(e) => equip({ ...kit, shield: e.target.value })}
            >
              <option value="">None</option>
              {options(shields)}
            </select>
          </label>
        )}
        {Array.from({ length: Math.min(3, kit.weapons.length + 1) }, (_, i) => (
          <label key={i}>
            Weapon {i + 1}
            <select
              value={kit.weapons[i] ?? ""}
              onChange={(e) => {
                const list = kit.weapons.slice();
                list[i] = e.target.value;
                equip({ ...kit, weapons: list.filter(Boolean) });
              }}
            >
              <option value="">
                {kit.weapons[i] ? "None" : "Add weapon…"}
              </option>
              {options(
                weapons.filter(
                  (w) =>
                    kit.weapons[i] === w.name || !kit.weapons.includes(w.name),
                ),
              )}
            </select>
          </label>
        ))}
      </div>
      <div className="service-row">
        Monthly wages <strong>{wages.monthlyTotal} gp</strong>
      </div>
      <small>
        Includes {wages.serjeants}{" "}
        {wages.serjeants === 1 ? "serjeant" : "serjeants"}. Payroll starts on
        assignment.
      </small>
      <div className="service-row">
        Gear for {offer.quantity}
        <strong>{rateLabel(cost)}</strong>
      </div>
      <RecruitmentPayment payment={payment} />
      <p className="recruit-cost">
        {error || "Only equipment is charged now."}
      </p>
      <button
        className="service-buy"
        disabled={declining || !!error || !!payment.error || !name.trim()}
        onClick={() =>
          submit({
            kind: "hire",
            treasuryId: payment.treasuryId,
            name: name.trim(),
            offerId: offer.offerId,
            type,
            kit,
            cost,
          })
        }
      >
        {cost ? "Pay " + rateLabel(cost) + " & hire" : "Hire without equipment"}
      </button>
    </>
  );
}
