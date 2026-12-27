import {
  changeInitialPassword,
  loadRecoveryQuestion,
  login,
  registerPlayer,
  resetForgottenPassword,
} from "../google-sheets-api";
import { apiBackend } from "../app/runtime";
import type { useAppController } from "../app/useAppController";
import { FirstPasswordScreen, LoginScreen } from "./AccountViews";

// Returning players and DMs already have a verified session and can skip
// the sign-in, registration and password reset code entirely.
export function AccountEntry({
  controller: c,
}: {
  controller: ReturnType<typeof useAppController>;
}) {
  const finish = () => {
    c.selectedCharacterIdRef.current = "";
    c.setSelectedCharacterId("");
    c.setAuthenticated(true);
  };
  if (c.passwordChangeToken)
    return (
      <FirstPasswordScreen
        onSave={async (input) => {
          const result = await changeInitialPassword({
            passwordChangeToken: c.passwordChangeToken,
            ...input,
          });
          c.setCurrentPlayer(result.currentPlayer);
          c.setPlayers(result.players || []);
          c.setCharacters(result.characters || []);
          c.setPasswordChangeToken("");
          finish();
        }}
      />
    );
  return (
    <LoginScreen
      requiresPlayerSelection={apiBackend !== "d1"}
      players={c.loginOptions}
      optionsStatus={c.loginOptionsStatus}
      optionsError={c.loginOptionsError}
      onRetryOptions={c.retryLoginOptions}
      onLogin={async (credentials) => {
        const result = await login(credentials);
        if (result.mustChangePassword && result.passwordChangeToken) {
          c.setPasswordChangeToken(result.passwordChangeToken);
          return;
        }
        if (result.currentPlayer) {
          c.setCurrentPlayer(result.currentPlayer);
          c.setPermissions(c.accountPermissions(result.currentPlayer));
        }
        c.setPlayers(result.players || []);
        c.setCharacters(result.characters || []);
        finish();
      }}
      onRegister={async (registration) => {
        const result = await registerPlayer(registration);
        c.setPasswordChangeToken(result.passwordChangeToken);
      }}
      onLoadRecoveryQuestion={loadRecoveryQuestion}
      onResetPassword={async (input) => {
        await resetForgottenPassword(input);
      }}
    />
  );
}
