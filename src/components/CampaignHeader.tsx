import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  CircleUserRound,
  ScrollText,
  ChevronRight,
  LogOut,
  Pencil,
  Settings,
  Shield,
  UserRound,
  Wallet,
  ScanFace,
} from "lucide-react";
import { version } from "../../package.json";
import { destinations, type Destination } from "../app/navigation";
import type { useAppController } from "../app/useAppController";
import { isDemoMode } from "../app/runtime";
import { useChatLauncher } from "./ChatButton";
import { PlayerGuide } from "./PlayerGuide";
import "./CampaignHeader.css";

type Props = {
  controller: ReturnType<typeof useAppController>;
  dm: boolean;
  d1: boolean;
  active: Destination | undefined;
  navigate: (id: Exclude<Destination, "events">) => void;
  openSheet: () => void;
  signOut?: React.MouseEventHandler<HTMLButtonElement>;
  calendar: ReactNode;
  inbox: ReactNode;
  progress: ReactNode;
  status?: string;
};

export function CampaignHeader({
  controller,
  dm,
  d1,
  active,
  navigate,
  openSheet,
  signOut,
  calendar,
  inbox,
  progress,
  status,
}: Props) {
  const {
    currentPlayer,
    selectedCharacter: pc,
    permissions,
    campaignName,
    setPortraitViewer,
    editingCampaignName,
    setEditingCampaignName,
    saveCampaignName,
  } = controller;
  const live = d1 && !!currentPlayer;
  // A player login only supplies a roster. The campaign name arrives with
  // the first character bootstrap, so don't display the demo placeholder.
  const displayCampaign = live && !dm && !pc ? "" : campaignName;
  const identity = dm ? "Dungeon Master" : pc?.name || "Choose character";
  const chats = useChatLauncher(live, permissions.isDm, controller);
  const [expanded, expand] = useState(false);
  const [guideOpen, showGuide] = useState(false);
  const account = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!expanded) return;
    function outside(event: Event) {
      if (!account.current?.contains(event.target as Node)) expand(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        expand(false);
        toggle.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [expanded]);

  function choose(id: Destination) {
    expand(false);
    if (id === "events") {
      if (!chats.open) chats.launch();
    } else if (chats.leavePage()) navigate(id);
  }

  const hasRoster = d1 || isDemoMode;
  function bar(mobile: boolean, leave?: () => boolean) {
    return (
      <nav
        className={mobile ? "mobile-nav" : "desktop-nav"}
        aria-label={mobile ? "Mobile navigation" : "Main navigation"}
      >
        {destinations(permissions, dm, mobile, hasRoster).map(
          ({ id, label, icon: Icon }) => {
            const event = id === "events";
            const selected = event ? chats.open : !chats.open && active === id;
            const needsPC =
              hasRoster &&
              !pc &&
              (id === "journal" || id === "retainers" || id === "territories");
            const count = event && live ? chats.unread : 0;
            return (
              <button
                type="button"
                key={id}
                className={
                  "nav-link" +
                  (selected ? " active" : "") +
                  (id === "characters" ? " roster-link" : "") +
                  (event ? " chat-trigger" : "")
                }
                aria-label={count ? label + ", " + count + " unread" : label}

                aria-current={selected ? "page" : undefined}
                disabled={needsPC || (event && !live)}
                title={
                  needsPC
                    ? "Choose a character first"
                    : event
                      ? live
                        ? "Active chats"
                        : "Events require a connected campaign"
                      : undefined
                }
                onClick={() => {
                  if (!leave || leave()) choose(id);
                }}
              >
                <Icon aria-hidden size={20} />
                <span>{label}</span>
                {count > 0 && <b aria-hidden>{count > 99 ? "99+" : count}</b>}
              </button>
            );
          },
        )}
      </nav>
    );
  }
  const canRead = !!pc && !dm && hasRoster;
  const walletDisabled = hasRoster && !pc;
  return (
    <>
      <header className="campaign-header">
        <div className="campaign-bar">
          <div className="brand-mark">
            <img
              src="/player-character-manager-icon-192.png"
              alt=""
              width="38"
              height="38"
            />
            <span>Campaign Manager</span>
          </div>
          {bar(false)}
          <div className="campaign-tools">
            {!dm && (
              <button
                type="button"
                className={
                  "wallet-link" +
                  (!chats.open && active === "wallet" ? " active" : "")
                }
                onClick={() => choose("wallet")}
                aria-label="Wallet"
                aria-current={
                  !chats.open && active === "wallet" ? "page" : undefined
                }
                disabled={walletDisabled}
                title={walletDisabled ? "Choose a character first" : "Wallet"}
              >
                <Wallet size={19} aria-hidden />
                <span>Wallet</span>
              </button>
            )}
            {inbox}
          </div>
          <div
            role="group"
            className="character-identity"
            aria-label={identity}
          >
            {dm ? (
              <span className="referee-name">
                <Shield size={18} aria-hidden />
                Dungeon Master
              </span>
            ) : (
              <button
                type="button"
                className="sheet-link"
                title={canRead ? identity + " · Character Sheet" : identity}
                aria-label={
                  canRead ? identity + " · Character Sheet" : identity
                }
                onClick={() =>
                  canRead
                    ? openSheet()
                    : hasRoster
                      ? choose("characters")
                      : pc && controller.editProfile(pc.characterId)
                }
              >
                <ScrollText size={19} aria-hidden />
                <span>
                  {identity}
                  {canRead && <small>Character Sheet</small>}
                </span>
                <ChevronRight size={16} aria-hidden />
              </button>
            )}
            {progress}
          </div>
          <div className="account-options" ref={account}>
            <button
              type="button"
              className="account-toggle"
              ref={toggle}
              onClick={() => expand(!expanded)}
              aria-label="Account menu"
              title="Account menu"
              aria-controls="account-options"
              aria-expanded={expanded}
            >
              <CircleUserRound className="compact-icon" aria-hidden size={22} />
              <CircleUserRound className="wide-icon" aria-hidden size={23} />
            </button>
            <div
              id="account-options"
              hidden={!expanded}
              className="account-popover"
            >
              <div className="session-info">
                <strong>
                  {currentPlayer?.displayName ||
                    (isDemoMode ? "Demo data" : "Account")}
                </strong>
                {displayCampaign && <span>{displayCampaign}</span>}
                {status && <span>{status}</span>}
              </div>
              {dm && (
                <>
                  <button
                    type="button"
                    className="compact-destination"
                    onClick={() => choose("characters")}
                  >
                    <UserRound size={18} /> Characters
                  </button>
                  <button
                    type="button"
                    className="compact-destination"
                    onClick={() => choose("administration")}
                  >
                    <Settings size={18} /> Administration
                  </button>
                </>
              )}
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  expand(false);
                  showGuide(true);
                }}
              >
                <BookOpen size={18} /> Player’s Guide
              </button>
              {!dm && pc && (
                <>
                  {pc.portraitUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        expand(false);
                        setPortraitViewer(pc);
                      }}
                    >
                      <ScanFace size={18} /> View portrait
                    </button>
                  )}
                  <button
                    type="button"
                    className="edit-character-button"
                    aria-label={"Edit " + pc.name}
                    onClick={() => {
                      expand(false);
                      controller.editProfile(pc.characterId);
                    }}
                  >
                    <Pencil size={18} /> Edit character
                  </button>
                </>
              )}
              {permissions.isDm &&
                !dm &&
                (editingCampaignName ? (
                  <input
                    defaultValue={campaignName}
                    autoFocus
                    maxLength={120}
                    aria-label="Campaign name"
                    onBlur={(event) =>
                      void saveCampaignName(event.currentTarget.value)
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                      if (event.key === "Escape") setEditingCampaignName(false);
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingCampaignName(true)}
                  >
                    <Pencil size={18} />
                    {campaignName}
                  </button>
                ))}
              {signOut && (
                <button
                  type="button"
                  className="sign-out-button"
                  onClick={signOut}
                >
                  <LogOut size={18} /> Sign out
                </button>
              )}
              <small
                className="app-version"
                aria-label={"Application version " + version}
              >
                Campaign Manager · Version {version.replace(/\.0$/, "")}
              </small>
            </div>
          </div>
        </div>
        <div className="campaign-strip">
          <span className="campaign-name" title={displayCampaign}>
            {displayCampaign}
          </span>
          {live && calendar}
          {status && <span className="account-status">{status}</span>}
        </div>
      </header>
      {bar(true)}
      {guideOpen && (
        <PlayerGuide
          onClose={() => {
            showGuide(false);
            toggle.current?.focus();
          }}
        />
      )}
      {chats.dialogs((leave) => bar(true, leave))}
    </>
  );
}
