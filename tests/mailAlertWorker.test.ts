import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { it, expect, vi } from "vitest";

it("05.10 uses fixed private text and a same-origin inbox link, regardless of payload or click data", async () => {
  const events: Record<string, (event: object) => void> = {};
  const showNotification = vi.fn().mockResolvedValue(undefined),
    openWindow = vi.fn().mockResolvedValue(undefined),
    close = vi.fn(),
    waitUntil = vi.fn();
  const self = {
    location: { origin: "https://app.example.test" },
    registration: { showNotification },
    clients: { openWindow },
    addEventListener: (name: string, listener: (event: object) => void) => {
      events[name] = listener;
    },
  };
  runInNewContext(readFileSync("public/mail-alert-worker.js", "utf8"), {
    self,
    URL,
  });
  expect(Object.keys(events)).toEqual(["push", "notificationclick"]);
  const data = {
    body: "Private financial information",
    url: "https://other.example.test",
  };
  events.push({ data, waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(showNotification).toHaveBeenCalledWith("Campaign Manager", {
    body: "You have new campaign mail.",
    tag: "campaign-mail",
    icon: "/player-character-manager-icon-192.png",
  });
  events.notificationclick({ notification: { close, data }, waitUntil });
  await waitUntil.mock.calls[1][0];
  expect(close).toHaveBeenCalledOnce();
  expect(openWindow).toHaveBeenCalledWith("https://app.example.test/#inbox");
});
