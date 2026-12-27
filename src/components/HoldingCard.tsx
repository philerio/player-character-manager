import { useEffect, useState, useRef } from "react";
import { Castle, ChevronRight, Hammer } from "lucide-react";
import { postSheetAction, type SheetTerritory } from "../google-sheets-api";
import type { PropertyMap } from "../../shared/legacyScouting";
import { PropertyArt, usePropertyRecord } from "./PropertyArt";

export function useCurrentHex(characterId: string) {
  const [hex, set] = useState<string>();
  useEffect(() => {
    let live = true;
    set(undefined);
    if (characterId)
      void postSheetAction("world.location", { characterId })
        .then((r) => {
          if (live && r.characterId === characterId) set(r.current?.hexId);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [characterId]);
  return hex;
}
export function treasury(balance: PropertyMap["balance"]) {
  if (!balance) return "Unavailable";
  return (
    Object.entries(balance)
      .filter(([, v]) => v)
      .map(([coin, n]) => n.toLocaleString() + " " + coin)
      .join(" · ") || "0 gp"
  );
}
type Props = {
  territory: SheetTerritory;
  here?: string;
  checking?: boolean;
  open: () => void;
  link?: { code: string; hexId: string; open: () => void };
};
export function HoldingCard(props: Props) {
  const { territory: t, link, checking, open } = props;
  if (!link)
    return (
      <button className="estate-card" disabled={checking} onClick={open}>
        <span className="estate-preview">
          <Castle size={52} />
        </span>
        <strong>
          {t.name}
          <ChevronRight />
        </strong>
        <span>
          {checking ? "Checking map…" : t.hexNumber || "Holding record"}
        </span>
      </button>
    );
  return <MappedCard {...props} link={link} />;
}
function MappedCard({
  territory: t,
  link,
  here,
}: Props & { link: NonNullable<Props["link"]> }) {
  const preview = useRef<HTMLButtonElement>(null);
  const { data: d, error } = usePropertyRecord(
    {
      characterId: t.characterId,
      territoryId: t.territoryId,
      hexId: link.hexId,
    },
    preview,
  );
  const count =
    d?.land.projects.filter(
      (p) => !["denied", "cancelled", "done"].includes(p.status),
    ).length ?? 0;
  return (
    <button
      className="estate-card"
      ref={preview}
      onClick={link.open}
      aria-label={"Manage " + (d?.name || t.name) + " · " + link.code}
    >
      {d ? (
        <PropertyArt data={d} />
      ) : (
        <span className="estate-preview">
          {error ? "Map unavailable" : "Loading map…"}
        </span>
      )}
      <strong>
        {d?.name || t.name}
        <ChevronRight size={22} />
      </strong>
      <span>
        {d?.region && d.region + " · "}
        {link.code}
        {here === link.hexId && <em>You are here</em>}
      </span>
      {!d ? (
        <span aria-hidden style={{ minHeight: "6rem" }} />
      ) : (
        <>
          <span className="estate-metrics">
            <span>
              Treasury<b>{treasury(d.balance)}</b>
            </span>
            <span>
              Residents
              <b>
                {d.land.workforce?.residents?.toLocaleString() ?? "Unknown"}
              </b>
            </span>
          </span>
          <span className="estate-count">
            <Hammer size={16} />
            {count
              ? count + " active order" + (count === 1 ? "" : "s")
              : "No active orders"}
            {d.land.heldAt != null && " · On hold"}
          </span>
        </>
      )}
    </button>
  );
}
