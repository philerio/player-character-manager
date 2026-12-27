import { Camera } from "lucide-react";
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { deferredViews } from "./deferredViews";
import { sourcesFor } from "../../shared/spellSlots";
import {
  abilities,
  equipmentFields,
  skillFields,
  fieldNames,
  type CharacterSheet,
  type CareerPlan,
  type RuleDecision,
  sequential,
  type FieldKey,
  type SheetPatch,
} from "../../shared/characterSheet";
import { AbilityModifiers, strengthText } from "./AbilityModifiers";
import { sheetValues } from "./sheetValues";
import { proficiencies } from "../../shared/weaponProfiles";
import { useGear } from "../app/services/gear";

import { GearPanel } from "./GearPanel";
import { useConditions } from "../app/services/conditions";
import { useDeadline } from "../app/deadlines";
import { effectText, phase, castingSheet } from "../../shared/conditions";
import { CharacterCombat } from "./CharacterCombat";
import { CurrentHp } from "./CurrentHp";

import { CareerFields, RuleChecks, SpecialAbilities } from "./CharacterRules";
import "./CharacterSheetView.css";
import {
  BookOpen,
  ChevronRight,
  GraduationCap,
  Printer,
  Swords,
  UsersRound,
  Wallet,
} from "lucide-react";
import "./SheetLayout.css";
export type SheetLinks = {
  navigate: (target: "journal" | "wallet" | "retainers") => void;
  hirelings: boolean;
  availability?: string;
  purse?: { count: number; text: string };
};
const Transport = lazy(() => import("./Transport"));
const pages = [
  "Overview",
  "Equipment",
  "Mounts & vehicles",
  "Combat",
  "Training",
] as const;
type Page = (typeof pages)[number];
const scoreLabels: Partial<Record<FieldKey, string>> = {
  strength: "STR",
  intelligence: "INT",
  wisdom: "WIS",
  dexterity: "DEX",
  constitution: "CON",
  charisma: "CHA",
  armorClass: "AC",
};

const MagicPanel = deferredViews("magic", () => import("./MagicPanel")).view(
  (m) => m.MagicPanel,
);
const ConditionPanel = deferredViews(
  "conditions",
  () => import("./ConditionPanel"),
).view((m) => m.ConditionPanel);
const TrainingPanel = deferredViews(
  "training",
  () => import("./TrainingPanel"),
).view((m) => m.TrainingPanel);

const PrintSheet = deferredViews(
  "print preview",
  () => import("./PrintSheet"),
).view(
  (m) => m.PrintSheet,
  (p) => p.close(),
);
function Fold({
  title,
  editing,
  children,
}: {
  title: string;
  editing: boolean;
  children: ReactNode;
}) {
  if (editing) return <>{children}</>;
  return (
    <details className="record-fold">
      <summary>{title}</summary>
      {children}
    </details>
  );
}

// Reading mode uses the confirmed sheet even if a draft exists on this device.
export function CharacterSheetView({
  uploadPortrait,
  isDm = false,
  reload,
  sheet,
  portrait,
  field,
  preview,
  plan,
  disabled,
  onPlan,
  decide,
  action,
  review,
  links,
}: {
  sheet: CharacterSheet;
  isDm?: boolean;
  reload?: () => void;
  uploadPortrait?: (file: File, id: string) => Promise<void>;
  portrait?: string;
  field?: (key: FieldKey) => ReactNode;
  preview?: SheetPatch;
  plan?: CareerPlan;
  disabled: boolean;
  onPlan: (plan: CareerPlan) => void;
  decide?: (decision: RuleDecision) => void;
  action: ReactNode;
  review?: ReactNode;
  links?: SheetLinks;
}) {
  const { fields } = sheet;
  const portraitFile = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [portraitError, setPortraitError] = useState("");
  const [magicOpen, showMagic] = useState(false);
  const deadline = useDeadline();
  const [showXP, toggleXP] = useState(false);
  const navigation = useRef<HTMLElement>(null);
  const [page, setPage] = useState<Page>("Overview");
  function select(next: Page) {
    if (next === "Training") toggleXP(true);
    setPage(next);
    navigation.current
      ?.querySelector<HTMLButtonElement>('button[data-page="' + next + '"]')
      ?.focus();
  }
  const visible = (name: Page) => !!field || page === name;
  const [showConditions, toggleConditions] = useState(false);
  const conditions = useConditions(sheet.characterId, sheet.revision, reload);
  const book = conditions.book;
  const [printing, print] = useState(false);
  const casting = sourcesFor(sheet.classes);
  const inventory = useGear(sheet.characterId);
  const model = sheetValues(sheet, book, inventory.book, preview, plan);
  const {
    effects,
    values,
    classes,
    rules,
    modifiers,
    load,
    temporaryMovement,
  } = model;
  const display = (values: typeof fields, key: FieldKey) =>
    key === "strength" ? strengthText(values) : values[key];
  const showPercentile = preview?.strength === 18;
  function saved(key: FieldKey) {
    const value = display(effects.fields, key),
      before = display(fields, key);
    return (
      <div key={key}>
        <span title={fieldNames[key]}>
          {scoreLabels[key] ?? fieldNames[key]}
        </span>
        <div className="record-value">{value ?? "—"}</div>
        {value !== before &&
          !(key === "armorClass" && (load?.armor || load?.shield)) && (
            <small>Base {before ?? "—"}</small>
          )}
      </div>
    );
  }
  const entry = field ?? saved;
  const balance = links?.purse && inventory.book ? links.purse.text : undefined;
  const shortcuts = !field && (
    <div className="sheet-shortcuts">
      <button type="button" onClick={() => select("Combat")}>
        <Swords />
        Combat and saving throws
        <ChevronRight />
      </button>
      <button type="button" onClick={() => select("Training")}>
        <GraduationCap />
        <span>
          Experience and training
          {sheet.classes.some((c) => c.xp !== null) && (
            <small>
              {sheet.classes
                .map(
                  (c) =>
                    c.label +
                    " · " +
                    (c.xp === null
                      ? "XP unknown"
                      : c.xp.toLocaleString("en-US") + " XP"),
                )
                .join(" / ")}
            </small>
          )}
        </span>
        <ChevronRight />
      </button>
    </div>
  );
  const destinations = links && !field && (
    <div className="sheet-shortcuts sheet-destinations">
      <button type="button" onClick={() => links.navigate("wallet")}>
        <Wallet />
        <span>Wallet{balance && <small>{balance} available</small>}</span>
        <ChevronRight />
      </button>
      {links.hirelings && (
        <button type="button" onClick={() => links.navigate("retainers")}>
          <UsersRound />
          Hirelings
          <ChevronRight />
        </button>
      )}
      <button type="button" onClick={() => links.navigate("journal")}>
        <BookOpen />
        Journal
        <ChevronRight />
      </button>
    </div>
  );
  const conditionsPanel = !field && (
    <section className="sheet-magic sheet-conditions" aria-label="Conditions">
      <button
        type="button"
        className="conditions-toggle combat-line"
        aria-label={showConditions ? "Close conditions" : "Manage conditions"}
        aria-expanded={showConditions}
        onClick={() => toggleConditions((open) => !open)}
      >
        Conditions{" "}
        <b>
          {effects.active.length
            ? effects.active.length + " active"
            : book
              ? "None"
              : "…"}
        </b>
        <ChevronRight aria-hidden="true" />
      </button>
      {!book && !conditions.stale && !conditions.error && (
        <p role="status">Checking conditions…</p>
      )}
      {(conditions.error || conditions.stale) && (
        <p role="alert">
          {conditions.error || "The sheet changed."}{" "}
          {!book && "Showing base values."}{" "}
          <button
            type="button"
            onClick={() => {
              reload?.();
              void conditions.refresh();
            }}
          >
            Refresh conditions
          </button>
        </p>
      )}
      {!showConditions &&
        effects.active.map((c) => (
          <p key={c.id}>
            <strong>{c.name}</strong>
            {c.scope ? " · Only " + c.scope : ""}
            {c.adjustments.length
              ? " · " + c.adjustments.map(effectText).join(", ")
              : ""}
            {c.blocks ? " · Cannot join map adventures" : ""}
            {c.until !== null ? " · Until " + deadline(c.until) : ""}
          </p>
        ))}
      {!showConditions &&
        book?.entries.some((c) => phase(c, book.now) === "Scheduled") && (
          <p>Upcoming conditions on file.</p>
        )}
      {effects.warnings.map((w) => (
        <p role="alert" key={w}>
          {w}
        </p>
      ))}
      {showConditions && book && (
        <ConditionPanel
          key={sheet.characterId}
          book={book}
          disabled={disabled || conditions.busy}
          dm={isDm}
          save={conditions.save}
          refresh={conditions.refresh}
        />
      )}
    </section>
  );
  return (
    <>
      <header>
        {uploadPortrait ? (
          <>
            <input
              hidden
              ref={portraitFile}
              type="file"
              aria-label="Portrait image"
              accept="image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = "";
                if (!file || uploading) return;
                setUploading(true);
                setPortraitError("");
                try {
                  await uploadPortrait(file, sheet.characterId);
                } catch (err) {
                  setPortraitError(
                    err instanceof Error
                      ? err.message
                      : "Could not save the portrait.",
                  );
                } finally {
                  setUploading(false);
                }
              }}
            />
            <button
              className="sheet-portrait"
              type="button"
              title={portrait ? "Replace portrait" : "Add portrait"}
              aria-label={portrait ? "Replace portrait" : "Add portrait"}
              disabled={uploading || disabled}
              onClick={() => portraitFile.current?.click()}
            >
              {portrait && (
                <img src={portrait} alt={sheet.name + " portrait"} />
              )}
              <span>
                <Camera size={18} aria-hidden />
                {uploading ? "Saving…" : !portrait ? "Add portrait" : null}
              </span>
            </button>
          </>
        ) : (
          portrait && <img src={portrait} alt={sheet.name + " portrait"} />
        )}
        <div>
          <h3>{sheet.name || "Unnamed character"}</h3>
          {portraitError && (
            <p role="alert" className="form-error">
              {portraitError}
            </p>
          )}
          <div className="sheet-identity">
            {sequential(classes)
              ? "Sequential · "
              : classes.length > 1
                ? "Multiclass · "
                : ""}
            {classes
              .map(
                (c) =>
                  (c.label || "Class unknown") +
                  (c.level == null ? "" : " · Level " + c.level),
              )
              .join(sequential(classes) ? " → " : " / ")}
            {!field && (
              <div className="record-details identity-details">
                {entry("race")}
                {entry("alignment")}
              </div>
            )}
          </div>
          {!field && (
            <small className="record-revision">
              {sheet.review === "approved"
                ? "Reviewed by DM"
                : sheet.review === "correction"
                  ? "Correction requested"
                  : "Saved sheet"}
            </small>
          )}
        </div>
        <nav aria-label="Sheet actions" className="record-commands">
          {action}
          {!field && (
            <button
              type="button"
              className="print-trigger"
              aria-label="Print sheet"
              disabled={
                disabled ||
                inventory.busy ||
                conditions.busy ||
                !book ||
                !inventory.book
              }
              onClick={(e) => {
                e.currentTarget.focus({ preventScroll: true });
                print(true);
              }}
            >
              <Printer size={16} aria-hidden="true" />{" "}
              <span>
                Print<span className="record-sr"> sheet</span>
              </span>
            </button>
          )}
        </nav>
      </header>
      {printing && !field && book && inventory.book && (
        <PrintSheet
          key={"print-" + sheet.characterId + "-" + sheet.revision}
          sheet={sheet}
          portrait={portrait}
          displayedGear={inventory.book}
          displayedConditions={book}
          close={() => print(false)}
        />
      )}
      {links?.availability && (
        <p className="record-hint">{links.availability}</p>
      )}
      {(isDm || sheet.review !== "approved" || sheet.reviewMessage?.feedback) &&
        review}
      {!field && (
        <nav
          ref={navigation}
          aria-label="Sheet sections"
          className="sheet-pages"
        >
          {pages
            .filter(
              (name) => name !== "Mounts & vehicles" || (!isDm && !preview),
            )
            .map((name) => (
              <button
                key={name}
                data-page={name}
                aria-label={name}
                type="button"
                aria-current={page === name ? "page" : undefined}
                onClick={() => select(name)}
              >
                {name === "Mounts & vehicles" ? (
                  <>
                    Mounts<span className="vehicle-label"> &amp; vehicles</span>
                  </>
                ) : (
                  name
                )}
              </button>
            ))}
        </nav>
      )}
      {field && (
        <p className="record-hint">
          Changes save automatically. Choose Done to finish.
        </p>
      )}
      <div
        hidden={!visible("Overview")}
        className={field ? "sheet-edit" : "sheet-overview"}
      >
        <div>
          <div
            className={field ? "record-details" : "record-details quick-stats"}
          >
            {field && (
              <>
                {entry("race")}
                {entry("alignment")}
                {entry("heightInches")}
                {entry("weightLb")}
              </>
            )}
            <div>
              <span>{field ? "HP · current / max" : "HP"}</span>
              {field ? (
                <div className="record-pair">
                  {field("currentHp")}
                  <span aria-hidden="true"> / </span>
                  {field("maximumHp")}
                </div>
              ) : (
                <div className="record-value">
                  <CurrentHp
                    key={sheet.characterId}
                    sheet={sheet}
                    values={effects.fields}
                    editable={!isDm && !disabled}
                  />
                </div>
              )}
              {!field &&
                (fields.currentHp !== effects.fields.currentHp ||
                  fields.maximumHp !== effects.fields.maximumHp) && (
                  <small>
                    Base {fields.currentHp ?? "—"} / {fields.maximumHp ?? "—"}
                  </small>
                )}
            </div>
            {entry("armorClass")}
            {!field && (
              <div>
                <span>Move</span>
                <strong className="quick-movement">{model.speedText}</strong>
              </div>
            )}
          </div>
          {field && (
            <CareerFields
              classes={classes}
              disabled={disabled}
              onPlan={onPlan}
              protectedCount={
                sheet.classes.some((c) => c.xp !== null)
                  ? sheet.classes.length
                  : 0
              }
            />
          )}
          <h4 className={field ? "" : "record-scores-label"}>Ability scores</h4>
          {field && (
            <p>
              Use the adjusted scores from your paper sheet.
              {showPercentile &&
                " For exceptional Strength, enter 01–99 or 00 after the slash."}
            </p>
          )}
          <div className="record-abilities">
            {abilities.map((k) =>
              field && k === "strength" ? (
                <div key={k}>
                  <span>{fieldNames.strength}</span>
                  <div className="record-pair">
                    {field("strength")}
                    {showPercentile && (
                      <>
                        <span aria-hidden="true"> / </span>
                        {field("exceptionalStrength")}
                      </>
                    )}
                  </div>
                </div>
              ) : (
                entry(k)
              ),
            )}
          </div>
          {shortcuts}
        </div>
        {destinations}
      </div>
      <div hidden={!visible("Overview")}>
        {!field && (fields.heightInches || fields.weightLb) ? (
          <div className="sheet-measurements">
            {fields.heightInches ? entry("heightInches") : null}
            {fields.weightLb ? entry("weightLb") : null}
          </div>
        ) : null}
        {(rules.profileNeeded || values.strengthProfile) &&
          entry("strengthProfile")}
        <RuleChecks rules={rules} decide={decide} />
        {!field &&
          (effects.active.length > 0 ||
            conditions.error ||
            conditions.stale ||
            effects.warnings.length > 0) && (
            <button
              className="condition-summary"
              type="button"
              onClick={() => select("Combat")}
            >
              {effects.active.map((c) => c.name).join(" · ") ||
                "Check conditions"}
              <ChevronRight />
            </button>
          )}
        <div className="record-workflows">
          {field ? (
            <p className="record-hint">
              Editing permanent values. Choose Done to see temporary effects.
            </p>
          ) : null}
          {field
            ? sheet.classes.some((c) => c.xp !== null) && (
                <p>
                  Choose Done, then open Experience and training to adjust
                  recorded levels.
                </p>
              )
            : null}
          {!!casting.length && (
            <section className="sheet-magic" aria-label="Magic">
              <div className="magic-heading">
                <h4>Magic</h4>
                <button
                  type="button"
                  className="magic-toggle"
                  aria-expanded={magicOpen}
                  onClick={() => showMagic((v) => !v)}
                >
                  {magicOpen ? "Hide spells" : "Open spells"}
                </button>
              </div>
              {magicOpen && (
                <MagicPanel
                  key={sheet.characterId + "-" + sheet.revision}
                  sheet={
                    book ? castingSheet(sheet, book.entries, book.now) : sheet
                  }
                  dm={isDm}
                  reload={reload}
                  editing={!!field}
                  disabled={disabled || !book}
                />
              )}
            </section>
          )}
        </div>
        <Fold title="Ability modifiers" editing={!!field}>
          <AbilityModifiers
            fields={values}
            results={modifiers}
            sequential={rules.sequence}
            waiting={rules.active.length < classes.length}
            bard={rules.bard}
            preview={!!preview}
          />
        </Fold>
        <Fold title="Race and class abilities" editing={!!field}>
          <SpecialAbilities fields={values} classes={classes} rules={rules} />
        </Fold>
      </div>
      {!field && !isDm && !preview && page === "Mounts & vehicles" && (
        <Suspense fallback={<p>Checking mounts &amp; vehicles…</p>}>
          <Transport
            key={sheet.characterId}
            characterId={sheet.characterId}
            onChanged={() => void inventory.refresh()}
          />
        </Suspense>
      )}
      <div hidden={!visible("Equipment")}>
        <GearPanel
          key={"gear-" + sheet.characterId}
          inventory={inventory}
          onTransport={
            !isDm && !preview && !field
              ? () => select("Mounts & vehicles")
              : undefined
          }
          load={load}
          temporaryMovement={temporaryMovement}
          links={links}
          balance={balance}
          preview={!!preview}
        />
        <Fold title="Equipment notes" editing={!!field}>
          <h4>Equipment notes</h4>
          <p>
            Paper lists are for reference. Only inventory above counts toward
            load.
          </p>
          <div className="record-lists">{equipmentFields.map(entry)}</div>
        </Fold>
        <Fold title="Proficiencies and skills" editing={!!field}>
          <h4>Proficiencies and skills</h4>
          {proficiencies(rules.active).map((t, i) => (
            <p key={i}>
              {t.name} · {t.slots} weapon{" "}
              {t.slots === 1 ? "proficiency" : "proficiencies"} · {t.penalty} to
              hit when untrained
            </p>
          ))}
          {field && (
            <p>
              Enter one trained weapon per line. Carrying a weapon never grants
              proficiency.
            </p>
          )}
          <div className="record-lists">{skillFields.map(entry)}</div>
        </Fold>
      </div>
      <div hidden={!visible("Combat")}>
        <CharacterCombat
          model={model}
          preview={!!preview}
          conditions={conditionsPanel}
        />
      </div>
      {!field && showXP && (
        <section
          hidden={page !== "Training"}
          className="sheet-magic sheet-xp"
          aria-label="Experience and training"
        >
          <h4>Experience and training</h4>
          <TrainingPanel
            key={sheet.characterId + "-" + sheet.revision}
            sheet={sheet}
            dm={isDm}
            disabled={disabled}
            reload={reload}
          />
        </section>
      )}
    </>
  );
}
