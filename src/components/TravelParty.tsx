import { useEffect, useState, lazy, Suspense } from "react";
import {
  Users,
  Package,
  Swords,
  Check,
  UserPlus,
  UserRound,
} from "lucide-react";
import type { PartyBoard, PartyCommand } from "../../shared/party";
import { postSheetAction } from "../google-sheets-api";
import { campaignNow } from "../app/campaignClock";
import type { PresenceModel } from "./WorldPresence";
import { PartySprite, partyFigure } from "./PartySprite";
import "./TravelParty.css";
const Transport = lazy(() => import("./Transport"));

type Choice<T> = T extends PartyCommand
  ? Omit<T, "stamp" | "characterId">
  : never;
type Action = Choice<PartyCommand>;

export function TravelParty({
  model: m,
  planning = false,
  direct = false,
  onTripBlocked,
}: {
  model: PresenceModel;
  planning?: boolean;
  direct?: boolean;
  onTripBlocked?: (blocked: boolean) => void;
}) {
  const [open, toggle] = useState(false);
  const [cargo, expand] = useState(false);
  const r = m.record;
  if (!r) return null;
  const party = r.party;
  const moving = r.state === "travelling";
  if (moving && (party?.size ?? 0) < 2 && !party?.soldiers) return null;
  const summary = [
    party?.size ? party.size + " PC" + (party.size === 1 ? "" : "s") : "",
    party?.soldiers ? party.soldiers + " soldiers" : "",
    party?.invitations
      ? party.invitations +
        (party.invitations === 1 ? " invitation" : " invitations")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <section className="travel-party" aria-label="Travel party">
        <button
          className="party-toggle"
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          <Users size={18} />
          <span>Travel party{summary && <small>{summary}</small>}</span>
          <span aria-hidden>{open ? "−" : "+"}</span>
        </button>
        {open && <PartyPanel key={m.scope} model={m} id={r.characterId} />}
      </section>
      {!moving && direct && planning ? (
        <Suspense fallback={<small>Checking mounts…</small>}>
          <Transport
            model={m}
            key={m.scope}
            planning
            onTripBlocked={onTripBlocked}
          />
        </Suspense>
      ) : (
        !moving &&
        (planning || (open && !!party?.size && !party.leading)) && (
          <section className="travel-party" aria-label="Mounts and wagons">
            <button
              className="party-toggle transport-toggle"
              aria-expanded={cargo}
              onClick={() => expand(!cargo)}
            >
              <Package size={18} />
              <span>
                Mounts &amp; wagons
                {r.parcelCount ? (
                  <small>Goods for you · {r.parcelCount}</small>
                ) : null}
              </span>
              <span aria-hidden>{cargo ? "−" : "+"}</span>
            </button>
            {cargo && (
              <Suspense fallback={<small>Loading transport…</small>}>
                <Transport model={m} key={m.scope} />
              </Suspense>
            )}
          </section>
        )
      )}
    </>
  );
}

function PartyPanel({ model: m, id }: { model: PresenceModel; id: string }) {
  const r = m.record!,
    moving = r.state === "travelling",
    stamp = r.party?.stamp;
  const [board, show] = useState<PartyBoard>();
  const [refresh, reload] = useState(0);
  const [error, fail] = useState("");
  const [status, notify] = useState("");
  const [saving, save] = useState(false);
  const [confirm, review] = useState<{ text: string; action: Action }>();
  const locked = !!r.tabletop && r.tabletop.until > campaignNow();
  useEffect(() => {
    let current = true;
    show(undefined);
    review(undefined);
    postSheetAction("world.party", { characterId: id })
      .then((b) => {
        if (current && b.characterId === id) {
          show(b);
        }
      })
      .catch(() => {
        if (current) fail("Couldn’t check the party. Refresh to retry.");
      });
    return () => {
      current = false;
    };
  }, [id, stamp, refresh, r.version, r.party?.invitations]);
  const leader = board?.members.find((p) => p.leader);
  const canLead = !leader || leader.self;
  async function change(action: Action) {
    if (!board || saving || m.dm || locked) return;
    save(true);
    fail("");
    notify("");
    review(undefined);
    try {
      const result = await postSheetAction("world.party.change", {
        ...action,
        characterId: id,
        stamp: board.stamp,
      });
      if (result.characterId !== id) throw Error("Refresh to check the party.");
      notify(
        {
          invite: "Invitation sent.",
          accept: "Joined the party.",
          decline: "Invitation declined.",
          leave: "You left the party.",
          cancel: "Invitation withdrawn.",
          remove: "Member removed.",
          promote: "Leadership transferred.",
          disband: "Party disbanded.",
          squads: "Travel group updated.",
        }[action.operation],
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : "Refresh to check the party.");
    } finally {
      save(false);
      reload((n) => n + 1);
      await m.refresh();
    }
  }
  const ask = (text: string, action: Action) => review({ text, action });
  return (
    <div className="party-panel">
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {!board && !error && <p>Checking party…</p>}
      {board && (
        <>
          {leader ? (
            <>
              <strong>
                {leader.self ? "You lead" : leader.name + " leads"} this party
              </strong>
              <p>
                {moving
                  ? "The leader directs the party’s journey."
                  : "Meet in the same regional hex. The leader starts the journey at the slowest traveller’s pace."}
              </p>
              {board.members.map((p) => (
                <div className="party-row" key={p.token}>
                  <span>
                    {p.name}
                    {p.self ? " (you)" : ""}
                    {p.soldiers > 0 && <small>{p.soldiers} soldiers</small>}
                    {!moving && !p.here && <small>Meet in the same hex</small>}
                  </span>
                  {!p.self && canLead && !moving && !m.dm && !locked && (
                    <div>
                      <button
                        disabled={saving}
                        onClick={() =>
                          ask(
                            "Let " +
                              p.name +
                              " lead the party? Outstanding invitations will close.",
                            { operation: "promote", token: p.token },
                          )
                        }
                      >
                        Make leader
                      </button>
                      <button
                        disabled={saving}
                        onClick={() =>
                          ask("Remove " + p.name + " from this party?", {
                            operation: "remove",
                            token: p.token,
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </>
          ) : !board.nearby?.length &&
            !board.units.length &&
            !board.invitations.length &&
            !moving ? (
            <p>No other PCs or available troops here.</p>
          ) : null}
          {locked && <p>Party changes unlock with this character.</p>}
          {!m.dm && !locked && (
            <fieldset disabled={saving || m.saving}>
              {board.invitations.map((inv) => (
                <div className="party-invite" key={inv.id}>
                  <strong>{inv.leader} invited you</strong>
                  <p>
                    {!inv.here
                      ? inv.region
                        ? "Meet in " + inv.region + " to join."
                        : "Wait until the leader is in a regional hex."
                      : "Joining lets " +
                        inv.leader +
                        " start trips for you and your assigned squads."}
                  </p>
                  {leader && <p>Leave this party before joining another.</p>}
                  <button
                    className="party-primary"
                    disabled={!inv.here || !!leader || moving}
                    onClick={() =>
                      change({ operation: "accept", invite: inv.id })
                    }
                  >
                    Join party
                  </button>
                  <button
                    onClick={() =>
                      change({ operation: "decline", invite: inv.id })
                    }
                  >
                    Decline
                  </button>
                </div>
              ))}
              {canLead && !moving && !!board.nearby?.length && (
                <div className="party-cards party-nearby">
                  <strong>Invite a PC</strong>
                  {board.nearby.map((n) => {
                    const figure = partyFigure(n.characterClass);
                    return (
                      <button
                        type="button"
                        className="party-card"
                        key={n.id}
                        onClick={() =>
                          void change({
                            operation: "invite",
                            targetId: n.id,
                            name: n.name,
                          })
                        }
                      >
                        {figure ? (
                          <svg
                            viewBox="-18 -32 36 36"
                            width="40"
                            height="40"
                            aria-hidden
                          >
                            <PartySprite size={32} figure={figure} />
                          </svg>
                        ) : (
                          <UserRound aria-hidden size={24} />
                        )}
                        <span>
                          <b>{n.name}</b>
                          {(n.characterClass || n.hint) && (
                            <small>
                              {[n.characterClass, n.hint]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          )}
                        </span>
                        <span>
                          <UserPlus aria-hidden size={16} />
                          Invite
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {board.sent.map((i) => (
                <div key={i.id} className="party-row">
                  <span>
                    {i.name}
                    <small>Invited</small>
                  </span>
                  <button
                    onClick={() =>
                      change({ operation: "cancel", invite: i.id })
                    }
                  >
                    Withdraw
                  </button>
                </div>
              ))}
              {leader && (
                <div className="party-actions">
                  <button
                    onClick={() =>
                      ask(
                        (moving
                          ? "Finish this leg independently at the current pace. "
                          : "Leave this party? ") +
                          (leader.self && board.members.length > 1
                            ? "The longest-standing companion takes command. "
                            : "") +
                          "Your squads stay with you.",
                        { operation: "leave" },
                      )
                    }
                  >
                    Leave party
                  </button>
                  {leader.self && !moving && board.members.length > 1 && (
                    <button
                      onClick={() =>
                        ask("Disband the party and withdraw all invitations?", {
                          operation: "disband",
                        })
                      }
                    >
                      Disband
                    </button>
                  )}
                </div>
              )}
              {confirm && (
                <div className="party-confirm">
                  <p>{confirm.text}</p>
                  <button
                    className="party-primary"
                    onClick={() => change(confirm.action)}
                  >
                    Confirm
                  </button>
                  <button onClick={() => review(undefined)}>Cancel</button>
                </div>
              )}
            </fieldset>
          )}
          {board.units.some((u) => !moving || u.assigned > 0) && (
            <fieldset
              className="party-cards party-troops"
              disabled={m.dm || locked || moving || saving || m.saving}
            >
              <legend>Troop groups</legend>
              {board.units.map((u, i) => {
                const selected = u.assigned > 0;
                if (moving && !selected) return null;
                return (
                  <button
                    className="party-card"
                    key={JSON.stringify([
                      u.retainerId,
                      u.rosterGroupId || u.soldierType,
                    ])}
                    type="button"
                    disabled={!u.inches && !selected}
                    aria-pressed={selected}
                    onClick={() =>
                      void change({
                        operation: "squads",
                        wholeGroups: true,
                        allocations: board.units.flatMap((group, j) => {
                          const men =
                            i === j
                              ? selected
                                ? 0
                                : group.men
                              : group.assigned;
                          return men ? [{ ...group, men }] : [];
                        }),
                      })
                    }
                  >
                    <Swords size={23} aria-hidden />
                    <span>
                      <b>{u.forceName}</b>
                      <small>
                        {u.assigned || u.men} {u.soldierType} ·{" "}
                        {u.inches ? u.armor : "Check armor"}
                      </small>
                    </span>
                    <span>
                      {selected ? (
                        <>
                          <Check size={16} aria-hidden />
                          With you
                        </>
                      ) : (
                        "Bring"
                      )}
                    </span>
                  </button>
                );
              })}
              {!moving && !m.dm && (
                <small>Change group sizes in Hirelings.</small>
              )}
            </fieldset>
          )}
        </>
      )}
      <button
        className="party-refresh"
        disabled={saving}
        onClick={() => {
          fail("");
          notify("");
          reload((n) => n + 1);
          void m.refresh();
        }}
      >
        Refresh party
      </button>
    </div>
  );
}
