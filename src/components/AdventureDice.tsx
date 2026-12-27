import { useState } from "react";
import { diceExpression } from "../../shared/encounters";
import { Dices, LockKeyhole } from "lucide-react";
import type { Participant } from "../../shared/adventure";
import type {
  AdventureDice,
  DiceCommand,
  RollRequest,
} from "../../shared/adventureDice";
import "./AdventureDice.css";

type DiceProps = {
  dm: boolean;
  disabled: boolean;
  members: Participant[];
  send: (dice: DiceCommand, forPC?: string) => void;
};

export function PendingRolls({
  requests,
  members,
  dm,
  disabled,
  send,
}: DiceProps & { requests: RollRequest[] }) {
  const pending = requests.filter((r) =>
    members.some((p) => p.id === r.characterId),
  );
  if (!pending.length) return null;
  return (
    <div className="pending-rolls" aria-label="Requested rolls" role="group">
      {pending.map((r) => (
        <div key={r.requestId}>
          <span>
            <b>{r.characterName}</b> · {r.purpose}
            {dm && " · " + r.expression}
          </span>
          <button
            type="button"
            disabled={disabled}
            title="Share the result with the party"
            onClick={() =>
              send(
                { operation: "fulfill", requestId: r.requestId },
                r.characterId,
              )
            }
          >
            <Dices size={16} aria-hidden />
            {dm ? "Roll for " + r.characterName : "Roll " + r.expression}
          </button>
        </div>
      ))}
    </div>
  );
}

export function DiceLine({
  dice,
  fromPlayer,
}: {
  dice: AdventureDice;
  fromPlayer: boolean;
}) {
  const request = dice.kind === "request";
  return (
    <>
      <small className="scene-tag">
        {dice.private ? (
          <>
            <LockKeyhole size={13} aria-hidden /> Referee only
          </>
        ) : request ? (
          "Roll requested"
        ) : dice.requestId ? (
          "Requested roll · Party"
        ) : (
          "Party roll"
        )}
      </small>
      <div className="scene-result">
        <Dices size={20} aria-hidden />
        <b>{dice.expression}</b>
        {!request && (
          <>
            <span>→</span> <strong>{dice.total}</strong>
          </>
        )}
        {!fromPlayer && dice.characterName && (
          <span>
            {request ? "from" : "for"} {dice.characterName}
          </span>
        )}
      </div>
      {dice.purpose && <p dir="auto">{dice.purpose}</p>}
      {!request && (dice.faces.length > 1 || dice.modifier !== 0) && (
        <small className="scene-faces">
          Dice · {dice.faces.join(", ")}
          {dice.modifier !== 0 &&
            " · Modifier " + (dice.modifier > 0 ? "+" : "") + dice.modifier}
        </small>
      )}
    </>
  );
}

export function ChatDice({
  dm,
  disabled,
  send,
}: Pick<DiceProps, "dm" | "disabled"> & {
  send: (command: DiceCommand) => Promise<boolean>;
}) {
  const [entry, type] = useState("");
  const [secret, setSecret] = useState(dm);
  const audience = secret ? "privately" : "for the party";
  const dice = diceExpression(entry.trim());
  const roll = (expression: string) =>
    send({
      operation: "roll",
      expression,
      visibility: secret ? "referee" : "party",
    });
  return (
    <form
      className="scene-roller"
      aria-label="Dice"
      onSubmit={async (e) => {
        e.preventDefault();
        if (dice && !disabled && (await roll(dice.label))) type("");
      }}
    >
      <div
        className="scene-dice-presets"
        role="group"
        aria-label={"Roll " + audience}
      >
        {["d4", "d6", "d8", "d10", "d12", "d20", "d100", "2d6"].map(
          (expression) => (
            <button
              type="button"
              key={expression}
              disabled={disabled}
              title={`Roll ${expression} ${audience}`}
              onClick={() => void roll(expression)}
            >
              {expression}
            </button>
          ),
        )}
      </div>
      <div className="scene-roll-options">
        {dm ? (
          <label className="scene-whisper">
            <input
              type="checkbox"
              checked={secret}
              disabled={disabled}
              onChange={(e) => setSecret(e.target.checked)}
            />
            Private rolls
          </label>
        ) : (
          <small>Party rolls</small>
        )}
        <div className="scene-roll-input">
          <input
            aria-label="Dice expression"
            type="text"
            placeholder="custom roll"
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
            enterKeyHint="go"
            value={entry}
            maxLength={24}
            disabled={disabled}
            aria-invalid={!!entry.trim() && !dice}
            onChange={(e) => type(e.target.value)}
          />
          <button
            type="submit"
            disabled={disabled || !dice}
            aria-label={"Roll " + audience}
          >
            <Dices size={16} aria-hidden /> Roll
          </button>
        </div>
      </div>
    </form>
  );
}
