export type CoinType = "pp" | "gp" | "sp" | "cp";

export const coinsPerPound = 10;

export type CoinBalances = Record<CoinType, number>;

export const coinValueInCopper: CoinBalances = {
  pp: 1000,
  gp: 200,
  sp: 10,
  cp: 1,
};

export function purseValueInCopper(balances: CoinBalances) {
  return (Object.keys(coinValueInCopper) as CoinType[]).reduce(
    (total, coin) => total + balances[coin] * coinValueInCopper[coin],
    0,
  );
}

export function deductCostPreservingCoins(
  currentBalances: CoinBalances,
  costInCopper: number,
): CoinBalances | null {
  const cost = Math.max(0, Math.floor(costInCopper));
  if (purseValueInCopper(currentBalances) < cost) return null;

  const nextBalances = { ...currentBalances };
  let remainingCost = cost;
  const coinsLowToHigh: CoinType[] = ["cp", "sp", "gp", "pp"];

  for (let index = 0; index < coinsLowToHigh.length; index += 1) {
    const coin = coinsLowToHigh[index];
    const coinValue = coinValueInCopper[coin];
    const coinsToSpend = Math.min(
      nextBalances[coin],
      Math.floor(remainingCost / coinValue),
    );

    nextBalances[coin] -= coinsToSpend;
    remainingCost -= coinsToSpend * coinValue;

    if (remainingCost === 0) return nextBalances;

    if (
      index < coinsLowToHigh.length - 1 &&
      remainingCost < coinValueInCopper[coinsLowToHigh[index + 1]]
    ) {
      continue;
    }
  }

  const coinToBreak = coinsLowToHigh.find(
    (coin) => nextBalances[coin] > 0 && coinValueInCopper[coin] > remainingCost,
  );
  if (!coinToBreak) return null;

  nextBalances[coinToBreak] -= 1;
  let change = coinValueInCopper[coinToBreak] - remainingCost;

  (["gp", "sp", "cp"] as CoinType[]).forEach((coin) => {
    if (coinValueInCopper[coin] >= coinValueInCopper[coinToBreak]) return;
    const changeCoins = Math.floor(change / coinValueInCopper[coin]);
    nextBalances[coin] += changeCoins;
    change %= coinValueInCopper[coin];
  });

  return nextBalances;
}

export function recurringOccurrenceDate(
  startDate: string,
  frequency: "weekly" | "monthly" | "annually",
  occurrenceIndex: number,
) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startDate || ""));
  if (!match) return null;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12),
  );
  if (frequency === "weekly")
    date.setUTCDate(date.getUTCDate() + occurrenceIndex * 7);
  if (frequency === "monthly" || frequency === "annually") {
    const day = date.getUTCDate();
    date.setUTCMonth(
      date.getUTCMonth() +
        occurrenceIndex * (frequency === "monthly" ? 1 : 12) +
        1,
      0,
    );
    date.setUTCDate(Math.min(day, date.getUTCDate()));
  }
  return date;
}
