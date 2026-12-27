import { useDeadline } from "../app/deadlines";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  Plus,
  RefreshCw,
  Search,
  ScrollText,
} from "lucide-react";
import {
  characterAccessFor,
  validAvailability,
} from "../../shared/availability";
import type { SheetLinks } from "./CharacterSheetView";
import { navItems } from "../app/navigation";
import { timeLockMessage } from "../../shared/availability";
import type { CharacterSheet } from "../../shared/characterSheet";
import {
  checkCharacterAvailability,
  type SheetCharacter,
} from "../google-sheets-api";
import type { useAppController } from "../app/useAppController";
import { isDemoMode, apiBackend } from "../app/runtime";
import { overviewPageSize } from "../../shared/characterOverview";
import { OverviewStats, RecordDetails, useOverview } from "./CharacterOverview";
import { deferredViews } from "./deferredViews";
import "./CharacterRoster.css";

const editor = deferredViews(
  "character sheet",
  () => import("./CharacterSheetEditor"),
);
const Sheet = editor.view((m) => m.CharacterSheetEditor);
import { ReviewInbox } from "./SheetReview";
const pageSize = overviewPageSize;
function classSummary(c: SheetCharacter) {
  return c.classLevels
    ? c.class + " · Levels " + c.classLevels.join(" / ")
    : [c.class, c.level ? "Level " + c.level : ""].filter(Boolean).join(" · ");
}
function status(c: SheetCharacter, deadline: (ms: number) => string) {
  if (!validAvailability(c.availability))
    return {
      title: "Status unavailable",
      detail: "Refresh the roster to check " + c.name + ".",
      ready: false,
    };
  const assessment = characterAccessFor(c.name, c.availability);
  const commitment = c.availability.commitment;
  const due = commitment?.dueAt;
  return {
    title: c.availability.timeLock
      ? "Ahead of campaign time"
      : c.availability.travelling
        ? "Travelling"
        : commitment?.kind === "training"
          ? "In training"
          : commitment
            ? "On an adventure"
            : c.availability.conditionBlock
              ? "Condition restricts play"
              : assessment.mapAdventure
                ? "Ready for map adventures"
                : c.availability?.rulesPending && !assessment.missing.length
                  ? "Rule check needed"
                  : "Sheet incomplete",
    detail:
      assessment.blockers.join(" ") +
      (due ? " Scheduled end " + deadline(Date.parse(due)) + "." : ""),
    ready: assessment.mapAdventure,
  };
}

export function CharacterRoster({
  controller,
  initialPreview = "",
  initialEdit = false,
  initialDetails = false,
  onReview,
  onDone,
  navigate,
}: {
  controller: ReturnType<typeof useAppController>;
  initialPreview?: string;
  initialEdit?: boolean;
  initialDetails?: boolean;
  onReview?: (id: string) => void;
  onDone: () => void;
  navigate?: SheetLinks["navigate"];
}) {
  const deadline = useDeadline();
  const {
    characters: allCharacters,
    currentPlayer,
    characterPlayers,
    permissions,
    selectedCharacter,
    selectCharacter,
    refreshRoster,
    rosterRefreshing,
    rosterRefreshError,
    setCharacters,
  } = controller;
  const dm =
    apiBackend === "d1" &&
    !isDemoMode &&
    permissions.isDm &&
    currentPlayer?.role === "dm";
  const characters = useMemo(() => {
    if (!dm) return allCharacters;
    const hidden = new Set(
      characterPlayers.filter((p) => p.role === "dm").map((p) => p.playerId),
    );
    hidden.add(currentPlayer.playerId);
    return allCharacters.filter((c) => !hidden.has(c.playerId));
  }, [dm, currentPlayer, characterPlayers, allCharacters]);
  const [details, inspect] = useState(
    dm && initialDetails ? initialPreview : "",
  );
  const [query, search] = useState("");
  const [visible, show] = useState(pageSize);
  const [preview, setPreview] = useState(initialDetails ? "" : initialPreview);
  const [continueSheet, setContinueSheet] = useState(initialEdit);
  const [notice, setNotice] = useState("");
  const refreshRef = useRef(refreshRoster);
  refreshRef.current = refreshRoster;
  const selected = selectedCharacter?.characterId;
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void refreshRef.current().catch(() => {});
    };
    // A new login just supplied fresh data. An existing session may have
    // changed since the roster last refreshed.
    if (selected || isDemoMode) refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("pcm-decisions-changed", refresh);
    window.addEventListener("sheet-reviewed", refresh);
    window.addEventListener("pcm-finance-changed", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pcm-decisions-changed", refresh);
      window.removeEventListener("sheet-reviewed", refresh);
      window.removeEventListener("pcm-finance-changed", refresh);
    };
  }, [selected]);
  const lookup = useMemo(
    () =>
      new Map(
        characterPlayers.map((p) => [p.playerId, p.displayName || p.playerId]),
      ),
    [characterPlayers],
  );
  const matchingOwner = characters.find(
    (c) => c.characterId === initialPreview,
  )?.playerId;
  const owner = (id: string) => lookup.get(id) || id;
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return characters
      .filter((c) =>
        [c.name, c.class, permissions.isDm ? lookup.get(c.playerId) : ""].some(
          (value) => value?.toLowerCase().includes(term),
        ),
      )
      .sort(
        (a, b) =>
          (dm && a.playerId !== b.playerId
            ? Number(b.playerId === matchingOwner) -
                Number(a.playerId === matchingOwner) ||
              owner(a.playerId).localeCompare(owner(b.playerId)) ||
              a.playerId.localeCompare(b.playerId)
            : 0) ||
          // Keep the requested PC first within the requested player's group.
          Number(b.characterId === initialPreview) -
            Number(a.characterId === initialPreview) ||
          Number(!!b.availability?.trainingRequests) -
            Number(!!a.availability?.trainingRequests) ||
          a.name.localeCompare(b.name) ||
          a.characterId.localeCompare(b.characterId),
      );
  }, [
    characters,
    lookup,
    permissions.isDm,
    query,
    initialPreview,
    dm,
    matchingOwner,
  ]);
  const overview = useOverview(
    dm ? currentPlayer.playerId : "",
    characters,
    details ? matches.filter((c) => c.characterId === details) : matches,
    visible,
  );
  const expanded =
    dm && matches.slice(0, visible).some((c) => c.characterId === details);
  const origin = useRef<HTMLButtonElement | null>(null);
  const scroll = useRef(0);
  const restoreId = useRef("");
  function back() {
    inspect("");
    requestAnimationFrame(() => {
      window.scrollTo(0, scroll.current);
      origin.current?.focus({ preventScroll: true });
    });
  }
  const check = useRef(new Map<string, number>());
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      check.current.clear();
    };
  }, []);
  // A read is observational, including when the sheet belongs to another
  // player. The last selected wallet remains completely independent.
  const onSnapshot = useCallback(
    (sheet: CharacterSheet) => {
      if (!active.current) return;
      const id = sheet.characterId;
      const request = (check.current.get(id) ?? 0) + 1;
      check.current.set(id, request);
      setNotice("");
      void checkCharacterAvailability(id)
        .then((result) => {
          if (request !== check.current.get(id)) return;
          setCharacters((rows) =>
            rows.map((c) =>
              c.characterId === id &&
              (c.sheetRevision ?? 0) <= result.sheetRevision
                ? {
                    ...c,
                    ...(sheet.revision === result.sheetRevision &&
                    (sheet.identityVersion ?? 0) >= (c.version ?? 0)
                      ? {
                          version: sheet.identityVersion,
                          name: sheet.name,
                          class: sheet.classes
                            .map((stage) => stage.label)
                            .join(" / "),
                          classLevels:
                            sheet.classes.length > 1
                              ? sheet.classes.map((stage) => stage.level!)
                              : undefined,
                          level: sheet.classes[0].level ?? c.level,
                        }
                      : {}),
                    sheetRevision: result.sheetRevision,
                    availability: result.availability,
                  }
                : c,
            ),
          );
        })
        .catch(() => {
          if (request !== check.current.get(id)) return;
          setCharacters((rows) =>
            rows.map((c) =>
              c.characterId === id && (c.sheetRevision ?? 0) <= sheet.revision
                ? { ...c, availability: undefined }
                : c,
            ),
          );
          setNotice(
            "Could not verify " +
              sheet.name +
              " for map adventures. Refresh the roster to try again.",
          );
        });
    },
    [setCharacters],
  );
  const playerCards = apiBackend === "d1" && !isDemoMode && !dm;
  function select(c: SheetCharacter) {
    if (c.characterId !== selected) void selectCharacter(c.characterId);
    if (playerCards) controller.setSection("world");
    else if (c.characterId !== selected) controller.setSection("wallet");
    onDone();
  }
  function refresh() {
    setNotice("");
    void refreshRoster().catch(() => {});
  }
  if (!dm && selectedCharacter && initialPreview === selected) {
    const lock = selectedCharacter.availability?.timeLock;
    const { platinum, gold, silver, copper, section } = controller;
    const coins = [
      { amount: platinum, unit: "pp" },
      { amount: gold, unit: "gp" },
      { amount: silver, unit: "sp" },
      { amount: copper, unit: "cp" },
    ];
    return (
      <div className="pc-roster active-sheet">
        <button type="button" className="roster-back" onClick={onDone}>
          <ArrowLeft size={17} />{" "}
          {section === "wallet"
            ? "Wallet"
            : (navItems.find((n) => n.id === section)?.label ?? "Back")}
        </button>
        {notice && (
          <p className="form-error" role="alert">
            {notice}
          </p>
        )}
        <div className="character-modal roster-editor">
          <Sheet
            uploadPortrait={
              isDemoMode ? undefined : controller.saveCharacterPortrait
            }
            key={selected}
            character={selectedCharacter}
            links={
              navigate && !permissions.isDm
                ? {
                    navigate,
                    hirelings: permissions.retainers,
                    availability: lock ? timeLockMessage(lock) : undefined,
                    purse: controller.walletReady
                      ? {
                          count: platinum + gold + silver + copper,
                          text:
                            coins
                              .filter((c) => c.amount > 0)
                              .map(
                                (c) =>
                                  c.amount.toLocaleString("en-US") +
                                  " " +
                                  c.unit,
                              )
                              .join(" · ") || "0 gp",
                        }
                      : undefined,
                  }
                : undefined
            }
            isDm={permissions.isDm}
            startEditing={initialEdit}
            onSnapshot={onSnapshot}
          />
        </div>
      </div>
    );
  }
  return (
    <div className={dm ? "pc-roster dm-roster" : "pc-roster"}>
      <section className="roster-paper" aria-labelledby="roster-title">
        <div className="roster-heading">
          <div>
            {!dm && (
              <>
                <p className="eyebrow">
                  Character roster
                  {currentPlayer?.displayName &&
                    " · " + currentPlayer.displayName}
                  {permissions.isDm && " · DM"}
                </p>
              </>
            )}
            <h1 id="roster-title">
              {dm
                ? expanded
                  ? "Character details"
                  : "Characters"
                : "Choose a character"}
            </h1>
          </div>
          {!permissions.isDm && currentPlayer?.role === "player" && (
            <button
              type="button"
              className="roster-primary"
              disabled={!controller.rosterReady}
              onClick={() => controller.setModal("character")}
            >
              <Plus />
              Add character
            </button>
          )}
        </div>
        {selectedCharacter && !expanded && (
          <button type="button" className="roster-back" onClick={onDone}>
            {dm ? "Return to tools for " : "Return to "}
            {selectedCharacter.name}
          </button>
        )}
        {permissions.isDm && onReview && !expanded && (
          <ReviewInbox open={onReview} />
        )}
        <div className="roster-tools">
          <label>
            <Search />
            <input
              aria-label="Search characters"
              placeholder={
                permissions.isDm ? "Name, class or player" : "Name or class"
              }
              type="search"
              value={query}
              onChange={(e) => {
                inspect("");
                search(e.target.value);
                show(pageSize);
                setPreview("");
                setContinueSheet(false);
                setNotice("");
              }}
            />
          </label>
          <button
            type="button"
            className="roster-refresh"
            disabled={rosterRefreshing}
            aria-label="Refresh roster"
            title="Refresh roster"
            onClick={refresh}
          >
            <RefreshCw />
          </button>
        </div>
        {rosterRefreshError && (
          <p className="form-error" role="alert">
            {rosterRefreshError} Refresh the roster to verify current access.
          </p>
        )}
        {notice && (
          <p className="form-error" role="alert">
            {notice}
          </p>
        )}
        <div className="roster-caption">
          <span>
            {matches.length} {matches.length === 1 ? "character" : "characters"}
          </span>
          {dm || playerCards ? null : selected ? (
            <span>
              You can read and fill in a sheet without switching characters.
            </span>
          ) : (
            !!characters.length && (
              <span>
                Use <b>Select Character</b> to open their wallet and other tabs.{" "}
                <b>Character Sheet</b> lets you view or edit without selecting.
              </span>
            )
          )}
        </div>
        {!matches.length && (
          <p className="roster-empty">
            {characters.length
              ? "No matching characters. Try another name or class."
              : dm
                ? "No characters registered yet."
                : "Choose Add character to register your first character."}
          </p>
        )}
        {matches.slice(0, visible).map((c, index) => {
          if (expanded && details !== c.characterId) return null;
          const info = dm ? overview(c) : undefined;
          const newOwner =
            dm && !expanded && matches[index - 1]?.playerId !== c.playerId;
          const viewing = preview === c.characterId;
          const state = status(
            rosterRefreshError ? { ...c, availability: undefined } : c,
            deadline,
          );
          const Symbol = state.ready
            ? CheckCircle2
            : c.availability?.commitment
              ? Clock
              : ScrollText;
          return (
            <Fragment key={c.characterId}>
              {newOwner && (
                <h2 className="pc-owner" data-player={c.playerId}>
                  {owner(c.playerId)}
                  {Array.from(lookup).some(
                    ([id, name]) =>
                      id !== c.playerId && name === owner(c.playerId),
                  ) && <small>{c.playerId}</small>}
                </h2>
              )}
              <article
                className={
                  "roster-entry" +
                  (viewing ? " viewing" : "") +
                  (dm ? " dm-entry" : "") +
                  (playerCards ? " player-card" : "")
                }
                aria-label={c.name}
              >
                <div className="roster-row">
                  <div className="roster-identity">
                    {c.portraitUrl && playerCards ? (
                      <span className="roster-portrait">
                        <img src={c.portraitUrl} alt="" loading="lazy" />
                      </span>
                    ) : c.portraitUrl ? (
                      <button
                        type="button"
                        className="roster-portrait"
                        aria-label={`View ${c.name} portrait full size`}
                        onClick={() => controller.setPortraitViewer(c)}
                      >
                        <img src={c.portraitUrl} alt="" loading="lazy" />
                      </button>
                    ) : (
                      <span aria-hidden="true" className="roster-seal">
                        {c.name.slice(0, 1)}
                      </span>
                    )}
                    <div>
                      <h2>
                        {c.name}
                        {!dm && c.characterId === selected && (
                          <small>Current</small>
                        )}
                      </h2>
                      <p>
                        {classSummary(c)}
                        {dm &&
                          info?.position &&
                          " · " +
                            [
                              info.position.hexId.split("/").pop(),
                              info.position.cellKey,
                            ]
                              .filter(Boolean)
                              .join(" / ")}
                      </p>
                      {permissions.isDm && !dm && (
                        <p>{lookup.get(c.playerId) ?? c.playerId}</p>
                      )}
                    </div>
                  </div>
                  <div className="roster-readiness" id={"readiness-" + index}>
                    <strong className={state.ready ? "ready" : ""}>
                      <Symbol />
                      {state.title}
                    </strong>
                    {state.detail && (!dm || c.availability?.commitment) && (
                      <p>{state.detail}</p>
                    )}
                    {dm && c.availability?.timeLock && (
                      <p>
                        Available {c.availability.timeLock.label} ·{" "}
                        {c.availability.timeLock.day}
                      </p>
                    )}
                    {!!c.availability?.trainingRequests && (
                      <p>
                        <b>
                          {c.availability.trainingRequests} training request
                          {c.availability.trainingRequests === 1
                            ? ""
                            : "s"}{" "}
                          awaiting DM review
                        </b>
                      </p>
                    )}
                    {c.availability?.trainingNotice && (
                      <p>Training · {c.availability.trainingNotice}</p>
                    )}
                    {c.availability?.review === "correction" && (
                      <p>The DM requested a correction to {c.name}’s sheet.</p>
                    )}
                  </div>
                  {playerCards ? (
                    <button
                      type="button"
                      className="roster-open"
                      aria-label={"Select Character · " + c.name}
                      aria-describedby={"readiness-" + index}
                      onClick={() => select(c)}
                    >
                      <ChevronRight size={22} aria-hidden />
                    </button>
                  ) : (
                    <div className="roster-actions">
                      <button
                        type="button"
                        className="roster-preview"
                        ref={(node) => {
                          if (node && c.characterId === restoreId.current)
                            origin.current = node;
                        }}
                        aria-expanded={viewing}
                        onClick={() => {
                          setContinueSheet(false);
                          setPreview(viewing ? "" : c.characterId);
                          setNotice("");
                        }}
                      >
                        <BookOpen />
                        {viewing ? "Close sheet" : "Character Sheet"}
                      </button>
                      {dm ? (
                        viewing &&
                        !expanded && (
                          <button
                            type="button"
                            className="roster-primary pc-details"
                            aria-label={"Details · " + c.name}
                            onClick={(e) => {
                              restoreId.current = c.characterId;
                              origin.current = e.currentTarget;
                              scroll.current = window.scrollY;
                              inspect(c.characterId);
                              setPreview("");
                              setNotice("");
                              window.scrollTo(0, 0);
                              requestAnimationFrame(() =>
                                document
                                  .querySelector<HTMLButtonElement>(
                                    ".pc-info-head button",
                                  )
                                  ?.focus({ preventScroll: true }),
                              );
                            }}
                          >
                            Character tools <ArrowRight />
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          className="roster-primary roster-open"
                          aria-label={"Select Character · " + c.name}
                          onClick={() => select(c)}
                        >
                          Select Character
                          <ArrowRight />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {dm && (viewing || expanded) && <OverviewStats data={info} />}
                {expanded && !viewing && (
                  <RecordDetails
                    characterId={c.characterId}
                    data={info}
                    name={c.name}
                    owner={owner(c.playerId)}
                    close={back}
                    detail={state.detail}
                    edit={() => controller.editProfile(c.characterId)}
                    manage={(target) =>
                      controller.manageRecord(c.characterId, target)
                    }
                  />
                )}
                {viewing && (
                  <div className="character-modal roster-editor">
                    <Sheet
                      uploadPortrait={
                        isDemoMode
                          ? undefined
                          : controller.saveCharacterPortrait
                      }
                      key={c.characterId}
                      character={c}
                      isDm={permissions.isDm}
                      startEditing={continueSheet}
                      onSnapshot={onSnapshot}
                    />
                  </div>
                )}
              </article>
            </Fragment>
          );
        })}
        {!expanded && visible < matches.length && (
          <button
            type="button"
            className="roster-more"
            onClick={() => show((n) => n + pageSize)}
          >
            Show more characters
            <ChevronDown />
          </button>
        )}
      </section>
    </div>
  );
}
