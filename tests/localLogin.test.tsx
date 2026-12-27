// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://127.0.0.1:5174/"}
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { LoginScreen } from "../src/components/AccountViews";

const runtime = vi.hoisted(() => ({
  apiBackend: "d1",
  apiUrl: "http://127.0.0.1:8788",
  isDemoMode: false,
}));
vi.mock("../src/app/runtime", () => runtime);

function showLogin() {
  const onLogin = vi.fn().mockRejectedValue(new Error("Test error"));
  render(
    <LoginScreen
      onLogin={onLogin}
      onRegister={vi.fn()}
      onResetPassword={vi.fn()}
      onLoadRecoveryQuestion={vi.fn()}
    />,
  );
  return onLogin;
}

it.each(["DM", "Player"])(
  "passes the synthetic %s account through normal login",
  async (role) => {
    const login = showLogin();
    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: "Quick Login as " + role,
    });
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    expect(login).toHaveBeenCalledWith({
      email: role.toLowerCase() + "@example.test",
      password: "local-test-password",
    });
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Test error"),
    );
    expect(button.disabled).toBe(false);
  },
);

it.each([
  ["development", "https://example.invalid", 0],
  ["development", window.location.origin + "/api", 0],
  ["inbox-preview", "https://example.invalid", 0],
  ["inbox-preview", "http://127.0.0.1:5175/api", 0],
  ["inbox-preview", window.location.origin + "/api", 2],
] as const)(
  "limits shortcuts in %s with backend %s",
  (mode, apiUrl, expected) => {
    const originalUrl = runtime.apiUrl;
    vi.stubEnv("MODE", mode);
    vi.stubEnv("DEV", mode === "development");
    runtime.apiUrl = apiUrl;
    try {
      showLogin();
      expect(screen.queryAllByText(/Quick Login/)).toHaveLength(expected);
    } finally {
      runtime.apiUrl = originalUrl;
      vi.unstubAllEnvs();
    }
  },
);
