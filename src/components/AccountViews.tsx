import { LockKeyhole, X } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { type SheetCharacter, type LoginOption } from "../google-sheets-api";
import { apiBackend, apiUrl, isDemoMode } from "../app/runtime";

export function PortraitViewer({
  character,
  onClose,
}: {
  character: SheetCharacter;
  onClose: () => void;
}) {
  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div className="portrait-viewer-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="portrait-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={`${character.name} portrait`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="portrait-viewer-close" type="button" aria-label="Close portrait" onClick={onClose}>
          <X />
        </button>
        <img src={character.portraitUrl} alt={`${character.name} portrait, full size`} />
      </section>
    </div>
  );
}

export function LoginScreen({
  requiresPlayerSelection = false,
  optionsStatus = "ready",
  optionsError = "",
  onRetryOptions,
  players = [],
  onLogin,
  onRegister,
  onLoadRecoveryQuestion,
  onResetPassword,
}: {
  requiresPlayerSelection?: boolean;
  optionsStatus?: "idle" | "loading" | "ready" | "error";
  optionsError?: string;
  onRetryOptions?: () => void;
  players?: LoginOption[];
  onLogin: (input: { playerId?: string; email: string; password: string }) => Promise<void>;
  onRegister: (input: { displayName: string; email: string; setupPassword: string }) => Promise<void>;
  onLoadRecoveryQuestion: (input: { playerId?: string; email: string }) => Promise<{ recoveryQuestion: string }>;
  onResetPassword: (input: {
    playerId?: string;
    email: string;
    recoveryAnswer: string;
    newPassword: string;
  }) => Promise<void>;
}) {
  const [registering, setRegistering] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [recoveryQuestion, setRecoveryQuestion] = useState("");
  const [recoveryAnswer, setRecoveryAnswer] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const localTestAccounts =
    (import.meta.env.DEV &&
      window.location.origin === "http://127.0.0.1:5174" &&
      apiUrl === "http://127.0.0.1:8788") ||
    (import.meta.env.MODE === "inbox-preview" &&
      window.location.protocol === "http:" &&
      window.location.hostname === "127.0.0.1" &&
      apiUrl === window.location.origin + "/api");

  useEffect(() => { if (playerId && !players.some(player => player.playerId === playerId)) setPlayerId(""); }, [players, playerId]);

  async function submit(testAccount?: { email: string; password: string }) {
    if (busy) return;
    if (requiresPlayerSelection && !registering && (optionsStatus !== "ready" || !players.some(player => player.playerId === playerId))) { setError("Load player names and choose a player before continuing."); return; }
    const account = { ...(requiresPlayerSelection ? { playerId } : {}), email: email.trim().toLowerCase() };
    setError("");
    setBusy(true);
    try {
      if (registering) {
        await onRegister({ displayName: displayName.trim(), email: account.email, setupPassword: password });
      } else if (recovering && !recoveryQuestion) {
        const result = await onLoadRecoveryQuestion(account);
        setRecoveryQuestion(result.recoveryQuestion);
      } else if (recovering) {
        if (password.length < 10) throw new Error("Use a password of at least 10 characters.");
        if (password !== confirmation) throw new Error("The passwords do not match.");
        await onResetPassword({
          ...account,
          recoveryAnswer,
          newPassword: password,
        });
        setRecovering(false);
        setRecoveryQuestion("");
        setRecoveryAnswer("");
        setConfirmation("");
        setPassword("");
        setError("Password reset. You can now sign in.");
      } else {
        await onLogin(testAccount ?? { ...account, password });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="seal auth-seal">
          <img
            src="/player-character-manager-icon-192.png"
            alt=""
            className="seal-icon"
          />
        </div>
        <p className="eyebrow">Campaign Manager</p>
        <h1>{registering ? "Set up your account" : recovering ? "Reset your password" : "Sign in"}</h1>
        {localTestAccounts && apiBackend === "d1" && !isDemoMode &&
          !requiresPlayerSelection && !registering && !recovering && (
            <div className="local-login" role="group" aria-label="Local test accounts">
              {(["DM", "Player"] as const).map((role) => (
                <button
                  key={role}
                  type="button"
                  className="primary-button"
                  disabled={busy}
                  onClick={() => void submit({
                    email: role.toLowerCase() + "@example.test",
                    password: "local-test-password",
                  })}
                >
                  Quick Login as {role}
                </button>
              ))}
            </div>
          )}
        {registering ? (
          <label>
            Display name
            <input autoComplete="nickname" disabled={busy} value={displayName} onChange={(event) => setDisplayName(event.target.value)} required />
          </label>
        ) : requiresPlayerSelection ? (
          <label>
            Display name
            <select disabled={optionsStatus !== "ready" || busy || !players.length || Boolean(recoveryQuestion)} value={playerId} onChange={(event) => setPlayerId(event.target.value)} required>
              <option value="">{optionsStatus === "loading" || optionsStatus === "idle" ? "Loading player names…" : optionsStatus === "error" ? "Player names unavailable" : !players.length ? "No players registered" : "Select your name"}</option>
              {players.map((player) => (
                <option value={player.playerId} key={player.playerId}>{player.displayName}</option>
              ))}
            </select>
          </label>
        ) : null}
        {requiresPlayerSelection && !registering && optionsStatus === "error" && <div role="alert"><p>{optionsError}</p><button type="button" disabled={busy} onClick={onRetryOptions}>Retry loading names</button></div>}
        {requiresPlayerSelection && !registering && optionsStatus === "loading" && <progress aria-label="Loading player names" />}
        <label>
          Email
          <input type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} disabled={busy} readOnly={recovering && Boolean(recoveryQuestion)} value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        {recovering && recoveryQuestion && (
          <label>
            {recoveryQuestion}
            <input disabled={busy} value={recoveryAnswer} onChange={(event) => setRecoveryAnswer(event.target.value)} autoComplete="off" required />
          </label>
        )}
        {(!recovering || recoveryQuestion) && (
          <label>
            {registering ? "Shared setup password" : recovering ? "New password" : "Password"}
            <input type="password" name="password" disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={recovering ? "new-password" : "current-password"} required />
          </label>
        )}
        {recovering && recoveryQuestion && (
          <label>
            Confirm new password
            <input type="password" disabled={busy} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" required />
          </label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy || (requiresPlayerSelection && !registering && (optionsStatus !== "ready" || !players.some(player => player.playerId === playerId)))}>
          {busy
            ? "Please wait…"
            : registering
              ? "Create account"
              : recovering && !recoveryQuestion
                ? "Continue"
                : recovering
                  ? "Reset password"
                  : "Sign in"}
        </button>
        {!registering && !recovering && (
          <button
            className="auth-switch-button"
            type="button"
            disabled={busy}
            onClick={() => {
              setRecovering(true);
              setError("");
              setPassword("");
            }}
          >
            Forgot password?
          </button>
        )}
        <button
          className="auth-switch-button"
          type="button"
          disabled={busy}
          onClick={() => {
            if (recovering) {
              setRecovering(false);
              setRecoveryQuestion("");
              setRecoveryAnswer("");
              setConfirmation("");
            } else {
              setRegistering((current) => !current);
            }
            setError("");
            setPassword("");
          }}
        >
          {recovering
            ? "Back to sign in"
            : registering
              ? "Already have an account? Sign in"
              : "First time here? Set up your account"}
        </button>
      </form>
    </main>
  );
}

export function FirstPasswordScreen({
  onSave,
}: {
  onSave: (input: {
    newPassword: string;
    recoveryQuestion: string;
    recoveryAnswer: string;
  }) => Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [recoveryQuestion, setRecoveryQuestion] = useState("");
  const [recoveryAnswer, setRecoveryAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 10) return setError("Use at least 10 characters.");
    if (password !== confirmation) return setError("The passwords do not match.");
    if (recoveryQuestion.trim().length < 5) return setError("Enter a recovery question.");
    if (recoveryAnswer.trim().length < 2) return setError("Enter an answer to your recovery question.");
    setBusy(true);
    setError("");
    try {
      await onSave({
        newPassword: password,
        recoveryQuestion: recoveryQuestion.trim(),
        recoveryAnswer,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="seal auth-seal"><LockKeyhole size={28} /></div>
        <p className="eyebrow">First sign-in</p>
        <h1>Create your password</h1>
        <p>Your temporary password worked. Replace it before continuing.</p>
        <label>
          New password
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required />
        </label>
        <label>
          Confirm new password
          <input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" required />
        </label>
        <label>
          Password recovery question
          <input value={recoveryQuestion} onChange={(event) => setRecoveryQuestion(event.target.value)} placeholder="e.g. What was your first character's name?" required />
        </label>
        <label>
          Recovery answer
          <input value={recoveryAnswer} onChange={(event) => setRecoveryAnswer(event.target.value)} autoComplete="off" required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save password"}</button>
      </form>
    </main>
  );
}
