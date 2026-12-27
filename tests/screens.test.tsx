import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import App from "../src/App";
import { destinations } from "../src/app/navigation";

it("keeps both player bars in the same order and limits tools by role", () => {
  const player = {
    territories: true,
    retainers: true,
    playerManagement: false,
  };
  const dm = { ...player, playerManagement: true };
  for (const mobile of [true, false]) {
    expect(
      destinations(player, false, mobile, true).map((x) => x.label),
    ).toEqual([
      "World",
      "Characters",
      "Journal",
      "Territories",
      "Events",
      "Hirelings",
    ]);
    expect(
      destinations(
        { ...player, territories: false, retainers: false },
        false,
        mobile,
        true,
      ).map((x) => x.label),
    ).toEqual(["World", "Characters", "Journal", "Events"]);
  }
  expect(destinations(dm, true, false, true).map((x) => x.label)).toEqual([
    "DM Home",
    "World",
    "Characters",
    "Players",
    "Events",
    "Administration",
  ]);
  expect(destinations(dm, true, true, true).map((x) => x.label)).toEqual([
    "DM Home",
    "World",
    "Events",
    "Players",
  ]);
});

it("renders the demo and navigates through all player sections without network calls", async () => {
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected network request"));
  render(<App />);
  expect(
    await screen.findByText("Demo: Player. Changes stay in this browser."),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { hidden: true, name: "Reset demo" }),
  ).toBeTruthy();
  const account = screen.getByRole("button", { name: "Account menu" });
  fireEvent.click(account);
  expect(account.getAttribute("aria-expanded")).toBe("true");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(document.activeElement).toBe(account);
  expect(account.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelectorAll("nav .wallet-link")).toHaveLength(0);
  expect(
    document.querySelectorAll(".campaign-tools .wallet-link"),
  ).toHaveLength(1);
  for (const section of ["Journal", "Hirelings", "Territories", "Wallet"]) {
    const navigation = screen.getAllByRole("button", {
      hidden: true,
      name: section,
    });
    fireEvent.click(navigation[0]);
    await waitFor(() =>
      expect(
        document.querySelector(".campaign-bar button.active")?.textContent,
      ).toContain(section),
    );
  }
  expect(network).not.toHaveBeenCalled();
}, 30_000);
