import { useId } from "react";
import type { CoinBalances, CoinType } from "../../shared/coins";

const metals = {
  pp: {
    name: "Platinum",
    dark: "#233852",
    mid: "#96b9dc",
    light: "#fbffff",
    mark: "M32 14 36 25 44 20 40 29 49 32 40 35 44 44 36 39 32 50 28 39 20 44 24 35 15 32 24 29 20 20 28 25Z M32 26 28 32 32 38 36 32Z",
  },
  gp: {
    name: "Gold",
    dark: "#6e3505",
    mid: "#f4ad24",
    light: "#fff6a1",
    mark: "M16 24 26 31 32 19 38 31 48 24 43 39H21Z M21 41H43V44H21Z M32 32l-2 3 2 2 2-2Z",
  },
  sp: {
    name: "Silver",
    dark: "#414348",
    mid: "#b9baba",
    light: "#fffdf6",
    mark: "M36 16A16 16 0 1 0 48 35 13 13 0 0 1 36 16Z M41 19 43 25 49 27 43 29 41 35 39 29 33 27 39 25Z",
  },
  cp: {
    name: "Copper",
    dark: "#682411",
    mid: "#da7240",
    light: "#ffd39e",
    mark: "M32 14Q40 22 32 29Q24 22 32 14 M20 22Q31 24 31 35Q21 34 20 22 M44 22Q33 24 33 35Q43 34 44 22 M20 33Q31 35 31 44Q21 43 20 33 M44 33Q33 35 33 44Q43 43 44 33 M31 44H33V50H31Z",
  },
};
export const units = ["pp", "gp", "sp", "cp"] as const;

export function WalletCoin({
  unit,
  size = 48,
}: {
  unit: CoinType;
  size?: number;
}) {
  const { dark, mid, light, mark } = metals[unit];
  const id = useId();
  return (
    <svg
      className="wallet-coin"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={id} x2="68%" y2="100%">
          <stop stopColor={mid} />
          <stop offset=".24" stopColor={light} />
          <stop offset=".52" stopColor={mid} />
          <stop offset=".78" stopColor={dark} />
          <stop offset="1" stopColor={mid} />
        </linearGradient>
        <linearGradient id={id + "-face"} x2="42%" y2="100%">
          <stop stopColor={dark} />
          <stop offset=".42" stopColor={mid} />
          <stop offset="1" stopColor={light} />
        </linearGradient>
      </defs>
      <circle cx="32" cy="33" r="30" fill={dark} />
      <circle
        cx="32"
        cy="31"
        r="29"
        fill={"url(#" + id + ")"}
        stroke={dark}
        strokeWidth="1.4"
      />
      <circle cx="32" cy="31" r="26.8" stroke={light} fill="none" />
      <circle
        cx="32"
        cy="31"
        r="24"
        stroke={dark}
        strokeWidth="2.6"
        strokeDasharray=".3 4.41"
        strokeLinecap="round"
        fill="none"
      />
      <circle
        cx="32"
        cy="30"
        r="24"
        stroke={light}
        strokeWidth="1.9"
        strokeDasharray=".3 4.41"
        strokeLinecap="round"
        fill="none"
      />
      <circle
        cx="32"
        cy="31"
        r="21"
        fill={"url(#" + id + "-face)"}
        stroke={dark}
        strokeWidth="1.4"
      />
      <circle
        cx="32"
        cy="31"
        r="19.5"
        fill="none"
        stroke={light}
        opacity=".65"
      />
      <g fillRule="evenodd" strokeLinejoin="round">
        <path d={mark} fill={light} stroke={light} transform="translate(0 1)" />
        <path
          d={mark}
          fill={"url(#" + id + ")"}
          stroke={dark}
          strokeWidth="1.75"
          transform="translate(0 -1)"
        />
      </g>
    </svg>
  );
}

export function PurseCoins({ coins }: { coins: CoinBalances }) {
  return (
    <div
      className="purse-coins"
      data-wide={units.some((unit) => coins[unit] >= 100000)}
    >
      {units.map((unit) => (
        <div
          data-coin={unit}
          key={unit}
          title={metals[unit].name + " (" + unit.toUpperCase() + ")"}
        >
          <WalletCoin unit={unit} />
          <b>{coins[unit].toLocaleString()}</b>
          <span>{metals[unit].name}</span>
        </div>
      ))}
    </div>
  );
}
