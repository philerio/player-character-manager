import { useState, useLayoutEffect, useEffect } from "react";
import type { useAppController } from "../app/useAppController";
import { isDemoMode } from "../app/runtime";
import { postSheetAction } from "../google-sheets-api";
import type { Holding } from "../../shared/legacyScouting";
import { deferredViews } from "./deferredViews";

export type PropertyController = ReturnType<typeof useAppController>;
const Screen = deferredViews(
  "property map",
  () => import("./PropertyMap"),
).view(
  (m) => m.default,
  (p) => p.back(),
);
type Visit = {
  scope: string;
  id: string;
  hexId: string;
  initial: string;
  backLabel: string;
  scroll: number;
  multiple: boolean;
  map: boolean;
};
// Only the coordinate survives a change of tab. Never cache a grant or map.
const selected = new Map<string, string>();
const address = (scope: string, id: string, hexId: string) =>
  JSON.stringify([scope, id, hexId]);

export function usePropertyMap(c: PropertyController, enabled = true) {
  const characterId = c.selectedCharacter?.characterId;
  const scope =
    enabled &&
    !isDemoMode &&
    c.permissions.territories &&
    c.currentPlayer?.role === "player" &&
    characterId &&
    c.selectedCharacter?.playerId === c.currentPlayer.playerId
      ? JSON.stringify([c.currentPlayer.playerId, characterId])
      : "";
  const [visit, enter] = useState<Visit>();
  const active = scope && visit?.scope === scope ? visit : undefined;
  const watchList = !active || active.multiple;
  const [list, set] = useState<{ scope: string; items: Holding[] }>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useLayoutEffect(() => {
    enter(undefined);
    set(undefined);
    fail(false);
  }, [scope]);
  useEffect(() => {
    if (!scope || !characterId || !watchList) return;
    let alive = true,
      seq = 0;
    function refresh() {
      const id = ++seq;
      if (document.hidden || !navigator.onLine) {
        set(undefined);
        fail(!navigator.onLine);
        return;
      }
      postSheetAction("world.holdings", { characterId: characterId! })
        .then((r) => {
          if (alive && id === seq && r.characterId === characterId) {
            set({
              scope,
              items: r.holdings.filter((h) => h.characterId === characterId),
            });
            fail(false);
          }
        })
        .catch(() => {
          if (alive && id === seq) {
            set(undefined);
            fail(true);
          }
        });
    }
    refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [scope, characterId, watchList, attempt]);
  const holdings = scope && list?.scope === scope ? list.items : [];
  function open(h: Holding, backLabel: string, cell?: string, map = !!cell) {
    if (!scope || !holdings.includes(h)) return;
    const id = h.territoryId;
    const initial = cell ?? selected.get(address(scope, id, h.hexId)) ?? "4.4";
    selected.set(address(scope, id, h.hexId), initial);
    enter({
      scope,
      id,
      hexId: h.hexId,
      initial,
      backLabel,
      scroll: active?.scroll ?? window.scrollY,
      multiple: holdings.length > 1,
      map,
    });
    if (holdings.length < 2) set(undefined);
    window.scrollTo(0, 0);
  }
  const screen =
    active && characterId ? (
      <Screen
        key={address(scope, active.id, active.hexId)}
        controller={c}
        territoryId={active.id}
        characterId={characterId}
        hexId={active.hexId}
        initial={active.initial}
        backLabel={active.backLabel}
        holdings={holdings}
        startMap={active.map}
        switchHolding={(h, map) => open(h, active.backLabel, undefined, map)}
        remember={(cell) => {
          selected.set(address(scope, active.id, active.hexId), cell);
          enter({ ...active, initial: cell });
        }}
        back={() => {
          enter(undefined);
          requestAnimationFrame(() => window.scrollTo(0, active.scroll));
        }}
      />
    ) : null;
  const warning =
    scope && failed ? (
      <p className="data-refresh-note" role="status">
        Property access unavailable.{" "}
        <button
          type="button"
          onClick={() => {
            fail(false);
            retry((n) => n + 1);
          }}
        >
          Retry
        </button>
      </p>
    ) : null;
  const checking = !!scope && list?.scope !== scope;
  return { holdings, open, screen, warning, checking };
}
