export type DiceCommand =
  | {
      operation: "request";
      characterId: string;
      expression: string;
      purpose: string;
    }
  | {
      operation: "roll";
      characterId?: string;
      expression: string;
      purpose?: string;
      visibility?: "party" | "referee";
    }
  | { operation: "fulfill"; requestId: string };

type DiceDetails = {
  expression: string;
  purpose: string;
  modifier: number;
};
export type RollRequest = DiceDetails & {
  kind: "request";
  requestId: string;
  characterId: string;
  characterName: string;
  private: false;
};
export type DiceResult = DiceDetails & {
  kind: "roll";
  requestId?: string;
  characterId?: string;
  characterName?: string;
  private: boolean;
  faces: number[];
  total: number;
};
export type AdventureDice = RollRequest | DiceResult;

export function diceText(dice: AdventureDice, fromPlayer: boolean) {
  const name = dice.characterName;
  const purpose = dice.purpose ? dice.purpose + " · " : "";
  if (dice.kind === "request")
    return "Roll requested from " + name + " · " + purpose + dice.expression;
  const actor = fromPlayer
    ? name + " rolled"
    : name
      ? "DM rolled for " + name
      : "DM rolled";
  return (
    actor +
    " · " +
    purpose +
    dice.expression +
    " → " +
    dice.total +
    " [" +
    dice.faces.join(", ") +
    "]"
  );
}
