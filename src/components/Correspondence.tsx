import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { ArrowLeft, Check, Send, Search } from "lucide-react";
import type {
  AnnouncementInput,
  LetterInput,
  MailContact,
  NpcContacts,
  NpcSuggestion,
  Postage,
  PostageQuote,
  PostalQuery,
  MailReceipt,
  ReplyInput,
} from "../../shared/mail";
import {
  postSheetAction,
  type SheetCharacter,
  type SheetPlayer,
} from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { AppError, errorMessage } from "../app/errors";
import { signature } from "./NpcDirectory";
import { rateLabel } from "../../shared/hospitality";
import { SendAs, dmSender, type Voice } from "./SendAs";
import { deliveryLabel } from "./MailSchedule";
import "./Correspondence.css";

export type ComposeContext = {
  characters: { id: string; name: string }[];
  runningId?: string;
  dm?: { actor: string; players: SheetPlayer[]; roster: SheetCharacter[] };
  draftClose?: RefObject<(() => void) | null>;
  closeInbox?: () => void;
};
export type ComposeTarget =
  | {
      kind: "letter";
      diplomat?: string;
      authority?: string;
      office?: string;
      intro?: string;
      magical?: boolean;
      toNpc?: boolean;
      npc?: NpcSuggestion;
      to?: { playerId: string; characterId: string };
    }
  | { kind: "announcement" }
  | {
      kind: "reply";
      npcMail?: boolean;
      characterId?: string;
      threadId: string;
      replyTo: number;
      subject: string;
      from: string;
      original?: string;
      npcId?: string;
      recipient: string;
      announcement: boolean;
    };
function ReplyNotes({ npcId }: { npcId: string }) {
  const [notes, set] = useState<{ title: string; body: string }[]>();
  const [error, fail] = useState(false);
  useEffect(() => {
    const session = captureSession();
    let active = true;
    void postSheetAction("chronicle.list", {
      section: "notes",
      subject: { kind: "npc", id: npcId },
    }).then(
      (page) => {
        if (active && session.current())
          set(page.items.filter((r) => r.kind === "note"));
      },
      () => {
        if (active && session.current()) fail(true);
      },
    );
    return () => {
      active = false;
    };
  }, [npcId]);
  if (error) return <small>Private notes unavailable.</small>;
  if (!notes?.length) return null;
  return (
    <details className="original-letter">
      <summary>Private notes · DM only</summary>
      {notes.map((note, i) => (
        <section key={i}>
          <strong>{note.title}</strong>
          <p>{note.body}</p>
        </section>
      ))}
    </details>
  );
}
type SendRequest =
  | { action: "mail.send"; input: LetterInput }
  | { action: "mail.reply"; input: ReplyInput }
  | { action: "mail.announce"; input: AnnouncementInput };
function submit(request: SendRequest) {
  switch (request.action) {
    case "mail.send":
      return postSheetAction(request.action, request.input);
    case "mail.reply":
      return postSheetAction(request.action, request.input);
    case "mail.announce":
      return postSheetAction(request.action, request.input);
  }
}
type Props = ComposeContext & {
  target: ComposeTarget;
  cancel: () => void;
  sent: (receipt: MailReceipt & { scheduled?: boolean }) => void;
};
type PlayerOption = { id: string; label: string };
export function dmOptions(dm: ComposeContext["dm"]) {
  if (!dm) return { players: [], addresses: [] };
  const players = dm.players
    .filter((p) => p.role === "player" && p.active && p.playerId !== dm.actor)
    .map((p) => ({ id: p.playerId, label: p.displayName }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const names = new Map(players.map((p) => [p.id, p.label]));
  const addresses = dm.roster
    .filter((c) => names.has(c.playerId))
    .map((c) => ({
      characterId: c.characterId,
      playerId: c.playerId,
      label:
        c.name +
        " · " +
        names.get(c.playerId) +
        " · " +
        c.class +
        " " +
        c.level,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return { players, addresses };
}
function Audience({
  players,
  all,
  chooseAll,
  selected,
  choose,
}: {
  players: PlayerOption[];
  all: boolean;
  chooseAll: (value: boolean) => void;
  selected: string[];
  choose: (ids: string[]) => void;
}) {
  const [filter, search] = useState("");
  const matches = players.filter((p) =>
    p.label.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  return (
    <div className="letter-audience">
      <div className="letter-options">
        <label>
          <input
            type="radio"
            name="audience"
            checked={!all}
            onChange={() => chooseAll(false)}
          />
          Selected players ({selected.length})
        </label>
        <label>
          <input
            type="radio"
            name="audience"
            checked={all}
            onChange={() => chooseAll(true)}
          />
          All players ({players.length})
        </label>
      </div>
      {!players.length ? (
        <p role="alert">No active players are available.</p>
      ) : (
        !all && (
          <>
            {players.length > 7 && (
              <input
                type="search"
                aria-label="Find a player"
                placeholder="Find a player"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
            )}
            <div
              role="group"
              aria-label="Player recipients"
              className="letter-checks"
            >
              {matches.map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    value={p.id}
                    checked={selected.includes(p.id)}
                    onChange={(e) =>
                      choose(
                        e.target.checked
                          ? [...selected, p.id]
                          : selected.filter((id) => id !== p.id),
                      )
                    }
                  />
                  {p.label}
                </label>
              ))}
              {!matches.length && <span>No matching players.</span>}
            </div>
          </>
        )
      )}
      <p>Each player gets one copy. Replies go privately to you.</p>
    </div>
  );
}

export function Correspondence({
  target,
  characters,
  dm,
  runningId,
  draftClose,
  closeInbox,
  cancel,
  sent,
}: Props) {
  const { players, addresses } = useMemo(() => dmOptions(dm), [dm]);
  const reply = target.kind === "reply" ? target : undefined;
  const announcing = target.kind === "announcement";
  const npc = target.kind === "letter" ? target.npc : undefined;
  const [voice, speak] = useState<Voice>({
    name: npc?.name ?? "",
    title: "",
    npc,
  });
  const [contactQuery, searchContacts] = useState("");
  const [contacts, list] = useState<NpcContacts>();
  const [npcId, addressNpc] = useState(
    target.kind === "letter" ? target.office || "" : "",
  );
  const magical = !dm && target.kind === "letter" && target.magical;
  const [useNpc, selectNpc] = useState(
    !!magical || (!dm && target.kind === "letter" && !!target.toNpc),
  );
  const [contactError, report] = useState(false);
  const [choices, offer] = useState<string[]>([]);
  const authority =
    target.kind === "letter" && !target.office ? target.authority : undefined;
  const [toDm, addressDm] = useState(
    !dm && (!characters.length || !!authority),
  );
  const [from, writeAs] = useState(() =>
    dm
      ? "dm"
      : target.kind === "letter" &&
          target.diplomat &&
          characters.some((c) => c.id === target.diplomat)
        ? "pc:" + target.diplomat
        : characters.some((c) => c.id === runningId)
          ? "pc:" + runningId
          : characters.length === 1
            ? "pc:" + characters[0].id
            : characters.length
              ? ""
              : "account",
  );
  const [name, typeName] = useState("");
  const [contact, verify] = useState<MailContact>();
  const [checking, checkingName] = useState(false);
  const [lookupError, lookupFailed] = useState("");
  const lookup = useRef(0);
  const [choice, setChoice] = useState<(typeof addresses)[number] | undefined>(
    () =>
      target.kind === "letter" && target.to
        ? addresses.find(
            (c) =>
              c.characterId === target.to?.characterId &&
              c.playerId === target.to.playerId,
          )
        : undefined,
  );
  const [all, chooseAll] = useState(false);
  const [selected, choose] = useState<string[]>([]);
  const [review, setReview] = useState<PlayerOption[]>();
  const [subject, title] = useState(
    authority
      ? (
          "For " +
          authority.replace(/^Local authority of /, "the local authority of ")
        ).slice(0, 240)
      : "",
  );
  const [body, write] = useState(
    target.kind === "letter" ? target.intro || "" : "",
  );
  const [error, fail] = useState("");
  const [pending, setPending] = useState(false);
  const [retry, uncertain] = useState<SendRequest>();
  const [leaving, ask] = useState<"back" | "close">();
  const active = useRef(true),
    lock = useRef(false);
  const [session] = useState(captureSession);
  const page = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const discard = useRef<HTMLButtonElement>(null);
  const dirty = !!(
    body ||
    subject ||
    retry ||
    choices.some(Boolean) ||
    voice.name !== (npc?.name ?? "") ||
    voice.title
  );
  const characterId = from.startsWith("pc:") ? from.slice(3) : "";
  useEffect(() => {
    list(undefined);
    report(false);
    if (!useNpc || !characterId || dm || announcing || reply) return;
    let disposed = false;
    postSheetAction("mail.contacts", { characterId }).then(
      (r) => {
        if (!disposed && session.current()) list(r);
      },
      () => {
        if (!disposed && session.current()) report(true);
      },
    );
    return () => {
      disposed = true;
    };
  }, [characterId, dm, announcing, reply, session, useNpc]);
  const known = contacts?.characterId === characterId ? contacts.contacts : [];
  const contactMatches = known
    .filter((n) =>
      signature(n).toLowerCase().includes(contactQuery.trim().toLowerCase()),
    )
    .filter((n, i) => i < 5 || n.npcId === npcId);
  const selectedNpc = contactMatches.find(
    (n) => n.npcId === npcId && n.mode === "contact",
  );
  const distinct = new Set(choices.map((c) => c.trim().toLowerCase()));
  const valid =
    choices.every((c) => c.trim()) && distinct.size === choices.length;
  const address = addresses.find(
    (r) =>
      r.characterId === choice?.characterId &&
      r.playerId === choice.playerId &&
      r.label === choice.label,
  );
  const audience = all
    ? players
    : players.filter((p) => selected.includes(p.id));
  const sender: LetterInput["from"] | undefined = dm
    ? dmSender(voice)
    : toDm && from === "account"
      ? { voice: "account" }
      : characters.some((c) => "pc:" + c.id === from)
        ? { voice: "character", characterId: from.slice(3) }
        : undefined;
  const recipient = toDm
    ? { dm: true as const }
    : dm
      ? address && {
          characterId: address.characterId,
          playerId: address.playerId,
        }
      : useNpc
        ? selectedNpc && { npcId: selectedNpc.npcId }
        : contact;
  const postalAddress: PostalQuery | undefined = reply
    ? reply.npcMail
      ? { threadId: reply.threadId, replyTo: reply.replyTo }
      : undefined
    : !announcing &&
        sender &&
        recipient &&
        (sender.voice === "npc" ||
          sender.voice === "mask" ||
          "npcId" in recipient)
      ? {
          from:
            sender.voice === "mask"
              ? { voice: "mask", name: "Signature" }
              : sender,
          to: recipient,
        }
      : undefined;
  // Keep previews independent of message text and one-off signature edits.
  const postalKey = JSON.stringify(postalAddress);
  const [quotes, setQuotes] = useState<{
    key: string;
    options?: PostageQuote["options"];
    error?: string;
  }>();
  const [method, chooseMethod] = useState<Postage["method"]>("foot");
  const [refresh, refreshQuote] = useState(0);
  useEffect(() => {
    if (!postalKey) return;
    let ignore = false;
    chooseMethod(magical ? "magic" : "foot");
    setQuotes(undefined);
    postSheetAction("mail.postage", JSON.parse(postalKey)).then(
      (result) => {
        if (!ignore) setQuotes({ key: postalKey, options: result.options });
      },
      (e) => {
        if (!ignore)
          setQuotes({
            key: postalKey,
            error: errorMessage(e, "Could not check courier service."),
          });
      },
    );
    return () => {
      ignore = true;
    };
  }, [postalKey, refresh, magical]);
  const quote = postalKey && quotes?.key === postalKey ? quotes : undefined;
  const option = quote?.options?.find((o) => o.method === method);
  const ready = Boolean(
    (!postalKey || option) &&
    valid &&
    body.trim() &&
    (reply ||
      (subject.trim() &&
        (announcing ? audience.length > 0 : sender && recipient))),
  );
  // A roster update must never silently redirect a draft to a different
  // owner, or change a recipient list the DM already reviewed.
  useLayoutEffect(() => {
    if (pending || retry) return;
    if (choice && !address) {
      setChoice(undefined);
      fail("The selected character changed. Choose the recipient again.");
    }
    if (!announcing) return;
    const remaining = selected.filter((id) => players.some((p) => p.id === id));
    if (remaining.length !== selected.length) choose(remaining);
    if (
      (!all && remaining.length !== selected.length) ||
      (review &&
        (review.length !== audience.length ||
          review.some(
            (p, i) =>
              p.id !== audience[i]?.id || p.label !== audience[i]?.label,
          )))
    ) {
      setReview(undefined);
      fail("The player list changed. Review the recipients again.");
    }
  }, [
    choice,
    address,
    announcing,
    all,
    players,
    selected,
    review,
    audience,
    pending,
    retry,
  ]);
  function leave(where: "back" | "close") {
    if (lock.current) return;
    if (dirty) ask(where);
    else if (where === "close") closeInbox?.();
    else cancel();
  }
  useLayoutEffect(() => {
    active.current = true;
    heading.current?.focus();
    return () => {
      active.current = false;
      lookup.current++;
    };
  }, []);
  useLayoutEffect(() => {
    if (!draftClose) return;
    draftClose.current = () => leave("close");
    return () => {
      draftClose.current = null;
    };
  });
  useLayoutEffect(() => {
    if (leaving) discard.current?.focus();
    else if (review) confirm.current?.focus();
    else if (page.current) page.current.scrollTop = 0;
  }, [leaving, review]);

  function changeName(value: string) {
    lookup.current++;
    checkingName(false);
    verify(undefined);
    lookupFailed("");
    typeName(value);
  }
  async function checkName() {
    if (!name.trim() || checking) return;
    const sequence = ++lookup.current;
    checkingName(true);
    lookupFailed("");
    try {
      session.check();
      const result = await postSheetAction("mail.lookup", {
        name: name.trim(),
      });
      if (active.current && session.current() && sequence === lookup.current)
        verify(result.contact);
    } catch (e) {
      if (active.current && session.current() && sequence === lookup.current)
        lookupFailed(errorMessage(e, "Could not confirm this name."));
    } finally {
      if (active.current && sequence === lookup.current) checkingName(false);
    }
  }
  // Freeze the request, including its command ID and audience, until the
  // server confirms it. An uncertain response must never create a second send.
  function build(): SendRequest | undefined {
    const commandId = crypto.randomUUID();
    const dispatch = {
      ...(option
        ? { postage: { method: option.method, price: option.price } }
        : {}),
    };
    if (reply)
      return {
        action: "mail.reply",
        input: {
          commandId,
          ...dispatch,
          threadId: reply.threadId,
          replyTo: reply.replyTo,
          body,
        },
      };
    if (announcing) {
      if (!dm || !review?.length) return;
      return {
        action: "mail.announce",
        input: {
          subject: subject.trim(),
          body,
          commandId,
          ...dispatch,
          audience: { playerIds: review.map((p) => p.id) },
        },
      };
    }
    if (recipient && sender)
      return {
        action: "mail.send",
        input: {
          subject: subject.trim(),
          body,
          commandId,
          ...dispatch,
          from: sender,
          ...(choices.length ? { choices: choices.map((c) => c.trim()) } : {}),
          to: recipient,
        },
      };
  }
  async function send() {
    if (lock.current || leaving) return;
    if (!ready && !retry) return;
    fail("");
    if (announcing && !review) {
      setReview(audience);
      return;
    }
    const request = retry ?? build();
    if (!request) return;
    lock.current = true;
    setPending(true);
    try {
      session.check();
      const result = await submit(request);
      if (
        session.current() &&
        !dm &&
        "postage" in request.input &&
        request.input.postage?.price
      ) {
        const characterId =
          reply?.characterId ??
          (sender?.voice === "character" ? sender.characterId : undefined);
        window.dispatchEvent(
          new CustomEvent("pcm-wallet-changed", { detail: characterId }),
        );
      }
      if (active.current && session.current())
        sent(
          request.input.releaseMs || result.arrival
            ? { ...result, scheduled: true }
            : result,
        );
    } catch (e) {
      if (!active.current || !session.current()) return;
      if (
        !(e instanceof AppError) ||
        ["uncertain", "validation", "server", "timeout"].includes(e.code)
      ) {
        uncertain(request);
        fail(
          "Delivery is unconfirmed. Retry this same message safely or check Sent before writing it again.",
        );
      } else {
        if (e.code === "not-found" && request.action === "mail.send" && contact)
          verify(undefined);
        if (!retry) setReview(undefined);
        fail(errorMessage(e, "Could not send this message."));
      }
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }
  const label = reply ? "Reply" : announcing ? "Announcement" : "New letter";
  const submitText = retry
    ? "Retry same message"
    : announcing
      ? review
        ? "Send announcement"
        : "Review announcement"
      : reply
        ? "Send reply"
        : "Send letter";
  return (
    <form
      className="letter-composer"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <header>
        <button
          type="button"
          aria-label="Back to inbox"
          disabled={pending}
          onClick={() => leave("back")}
        >
          <ArrowLeft size={20} />
        </button>
        <h2 ref={heading} tabIndex={-1}>
          {label}
        </h2>
      </header>
      {leaving && (
        <div className="letter-discard" role="alert">
          <strong>
            {retry
              ? "Leave this unconfirmed message? Check Sent before sending again."
              : "Discard this unsent draft?"}
          </strong>
          <button type="button" ref={discard} onClick={() => ask(undefined)}>
            Keep writing
          </button>
          <button
            type="button"
            onClick={() => (leaving === "close" ? closeInbox?.() : cancel())}
          >
            Discard
          </button>
        </div>
      )}
      <div className="letter-paper" ref={page}>
        {review ? (
          <section className="letter-review">
            <h3>
              Send to {all ? "all " : ""}
              {review.length} {review.length === 1 ? "player" : "players"}?
            </h3>
            <p className="letter-recipients">
              {review.map((p) => p.label).join(", ")}
            </p>
            <h3>{subject.trim()}</h3>
            <p dir="auto">{body}</p>
          </section>
        ) : (
          <fieldset disabled={pending || !!retry || !!leaving}>
            {reply ? (
              <div className="letter-reply">
                <h3>{reply.subject}</h3>
                <p>
                  From <strong>{reply.from}</strong> to{" "}
                  <strong>{reply.recipient}</strong>
                </p>
                <details className="original-letter" open>
                  <summary>Previous message</summary>
                  <p dir="auto">{reply.original}</p>
                </details>
                {dm && reply.npcId && (
                  <ReplyNotes key={reply.npcId} npcId={reply.npcId} />
                )}
                {reply.announcement && (
                  <p>Only the DM will receive this reply.</p>
                )}
              </div>
            ) : announcing ? (
              <Audience
                players={players}
                selected={selected}
                choose={choose}
                all={all}
                chooseAll={chooseAll}
              />
            ) : (
              <>
                <div
                  className="letter-route"
                  data-authority={!!authority && toDm}
                >
                  {dm ? (
                    <SendAs
                      voice={voice}
                      change={(v) => {
                        speak(v);
                        if (v.characterId) offer([]);
                      }}
                      characters={characters}
                    />
                  ) : (
                    <label>
                      From
                      <select
                        name="from"
                        value={sender ? from : ""}
                        onChange={(e) => {
                          writeAs(e.target.value);
                          addressNpc("");
                          searchContacts("");
                        }}
                      >
                        {!sender && (
                          <option value="">Choose a character</option>
                        )}
                        {characters.map((c) => (
                          <option key={c.id} value={"pc:" + c.id}>
                            {c.name}
                          </option>
                        ))}
                        {toDm && <option value="account">My account</option>}
                      </select>
                    </label>
                  )}
                  {dm ? (
                    <label className="letter-dm">
                      To
                      <select
                        name="to"
                        required
                        value={address?.characterId ?? ""}
                        onChange={(e) =>
                          setChoice(
                            addresses.find(
                              (r) => r.characterId === e.target.value,
                            ),
                          )
                        }
                      >
                        <option value="">Choose a character</option>
                        {addresses.map((c) => (
                          <option value={c.characterId} key={c.characterId}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label>
                      To
                      <select
                        name="to"
                        value={toDm ? "dm" : useNpc ? "npc" : "character"}
                        onChange={(e) => {
                          const master = e.target.value === "dm";
                          addressDm(master);
                          selectNpc(e.target.value === "npc");
                          searchContacts("");
                          addressNpc("");
                          changeName("");
                          if (!master && from === "account")
                            writeAs(
                              characters.length === 1
                                ? "pc:" + characters[0].id
                                : "",
                            );
                        }}
                      >
                        {!!characters.length && (
                          <option value="character">A character</option>
                        )}
                        <option value="dm">
                          {authority ? authority + " · via DM" : "DM"}
                        </option>
                        {!!characters.length && (
                          <option value="npc">Known NPCs</option>
                        )}
                      </select>
                    </label>
                  )}
                </div>
                {contactError && (
                  <small role="alert">
                    NPC contacts could not be loaded. Other addresses are
                    available.
                  </small>
                )}
                {useNpc &&
                  !contactError &&
                  (!characterId ? (
                    <small>Choose a character first.</small>
                  ) : contacts?.characterId !== characterId ? (
                    <small>Loading contacts…</small>
                  ) : !known.length ? (
                    <small>
                      This character has no NPC contacts yet. You can still
                      reply to letters.
                    </small>
                  ) : (
                    <>
                      {known.length > 5 && (
                        <label>
                          Find a contact
                          <input
                            type="search"
                            value={contactQuery}
                            onChange={(e) => {
                              addressNpc("");
                              searchContacts(e.target.value);
                            }}
                            placeholder="Name or title"
                          />
                        </label>
                      )}
                      <label>
                        NPC contact
                        <select
                          name="npc"
                          value={npcId}
                          onChange={(e) => addressNpc(e.target.value)}
                        >
                          <option value="">Choose a contact</option>
                          {contactMatches.map((n) => (
                            <option
                              key={n.npcId}
                              disabled={n.mode === "known"}
                              value={n.npcId}
                            >
                              {signature(n)}
                              {n.mode === "known"
                                ? " · Cannot start letters"
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  ))}
                {!dm && !toDm && !useNpc && (
                  <div>
                    <div className="letter-check">
                      <label>
                        Exact character name
                        <input
                          name="character"
                          type="text"
                          maxLength={120}
                          value={name}
                          autoComplete="off"
                          onChange={(e) => changeName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              if (!contact) void checkName();
                            }
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={checkName}
                        disabled={checking || !!contact || !name.trim()}
                      >
                        {contact ? <Check size={16} /> : <Search size={16} />}
                        {contact
                          ? "Verified"
                          : checking
                            ? "Checking…"
                            : "Check name"}
                      </button>
                    </div>
                    {lookupError ? (
                      <p className="letter-error" role="alert">
                        {lookupError}
                      </p>
                    ) : (
                      <p className="letter-help" role="status">
                        {contact
                          ? "To " + contact.name
                          : "Use the full name, including capital letters."}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
            {!reply && (
              <label>
                Subject
                <input
                  name="subject"
                  required
                  maxLength={240}
                  value={subject}
                  onChange={(e) => title(e.target.value)}
                />
              </label>
            )}
            {dm &&
              !announcing &&
              !reply &&
              (sender?.voice === "npc" ||
                sender?.voice === "dm" ||
                sender?.voice === "mask") && (
                <div className="decision-options">
                  <button
                    type="button"
                    onClick={() => offer(choices.length ? [] : ["", ""])}
                  >
                    {choices.length ? "Remove decision" : "Request a decision"}
                  </button>
                  {!!choices.length && (
                    <>
                      <small>
                        Offer two to six different choices. The player confirms
                        one. This records their answer only.
                      </small>
                      {choices.map((c, i) => (
                        <label key={i}>
                          Choice {i + 1}
                          <input
                            name={"choice" + i}
                            maxLength={120}
                            required
                            value={c}
                            onChange={(e) =>
                              offer(
                                choices.map((v, j) =>
                                  i === j ? e.target.value : v,
                                ),
                              )
                            }
                          />
                        </label>
                      ))}
                      {distinct.size !== choices.length &&
                        choices.every((c) => c.trim()) && (
                          <span role="alert">
                            Each choice must be different.
                          </span>
                        )}
                      <div className="npc-row">
                        {choices.length < 6 && (
                          <button
                            type="button"
                            onClick={() => offer([...choices, ""])}
                          >
                            Add choice
                          </button>
                        )}
                        {choices.length > 2 && (
                          <button
                            type="button"
                            onClick={() => offer(choices.slice(0, -1))}
                          >
                            Remove last choice
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            {postalKey && (
              <div className="letter-postage">
                {quote?.options?.length ? (
                  <>
                    <label>
                      Delivery
                      <select
                        value={method}
                        onChange={(e) =>
                          chooseMethod(e.target.value as Postage["method"])
                        }
                      >
                        {!option && method === "magic" && (
                          <option disabled value="magic">
                            Magic unavailable · choose delivery
                          </option>
                        )}
                        {quote.options.map((o) => (
                          <option key={o.method} value={o.method}>
                            {o.method === "foot"
                              ? "Foot courier"
                              : o.method === "mounted"
                                ? "Mounted courier"
                                : "Magical delivery"}{" "}
                            ·{" "}
                            {o.method === "magic"
                              ? rateLabel(o.price * 10)
                              : o.price
                                ? o.price + " sp"
                                : "Free"}
                          </option>
                        ))}
                      </select>
                    </label>
                    {option && (
                      <small aria-live="polite">
                        {option.arrival
                          ? "Estimated arrival " +
                            deliveryLabel(option.arrival) +
                            (option.fallback ? " (three-day estimate)" : "")
                          : "Arrives immediately"}
                        .
                        {option.price > 0 &&
                          (dm
                            ? " NPC costs are handled off-screen."
                            : " Sending spends " +
                              (option.method === "magic"
                                ? rateLabel(option.price * 10)
                                : option.price + " sp") +
                              " from this character’s available purse.")}
                        {!quote.options.some((o) => o.method === "magic")
                          ? " Instant magic requires an open magical service here."
                          : ""}
                      </small>
                    )}
                  </>
                ) : (
                  <span role="status">
                    {quote?.error ?? "Checking delivery…"}
                  </span>
                )}
                {quote && (
                  <button
                    type="button"
                    onClick={() => refreshQuote((x) => x + 1)}
                  >
                    Refresh delivery
                  </button>
                )}
              </div>
            )}
            <label className="letter-text">
              Message
              <textarea
                name="body"
                required
                maxLength={16000}
                dir="auto"
                value={body}
                rows={8}
                onChange={(e) => write(e.target.value)}
              />
            </label>
          </fieldset>
        )}
      </div>
      {error && (
        <p role="alert" className="letter-problem">
          {error}
        </p>
      )}
      <footer>
        <button
          type="button"
          disabled={pending || !!leaving}
          onClick={() =>
            review && !retry ? setReview(undefined) : leave("back")
          }
        >
          {review && !retry ? "Edit" : "Cancel"}
        </button>
        <button
          ref={confirm}
          type="submit"
          disabled={(!ready && !retry) || pending || !!leaving}
        >
          <Send size={16} />
          {pending ? "Sending…" : submitText}
        </button>
      </footer>
    </form>
  );
}
