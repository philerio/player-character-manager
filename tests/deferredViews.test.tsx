import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { deferredViews } from "../src/components/deferredViews";

it("03.8a lets a player dismiss a hireling dialog opened directly from recurring expenses while the download stalls", () => {
  const Dialog = ({ close }: { close: () => void }) => (
    <button onClick={close}>Done</button>
  );
  const area = deferredViews(
    "hirelings",
    () => new Promise<{ Dialog: typeof Dialog }>(() => {}),
  );
  const Editor = area.view(
    (m) => m.Dialog,
    (p) => p.close(),
  );
  const close = vi.fn();
  render(<Editor close={close} />);
  expect(screen.getByRole("dialog").textContent).toContain("Loading hirelings");
  fireEvent.click(screen.getByText("Close"));
  expect(close).toHaveBeenCalledOnce();
});

it("03.8a only downloads a requested area, shares its pending request and opens its forms immediately afterwards", async () => {
  const views = {
    Page: ({ name }: { name: string }) => <h2>{name}</h2>,
    Form: () => <h3>New order</h3>,
  };
  let finish!: (value: typeof views) => void;
  const load = vi.fn(
    () =>
      new Promise<typeof views>((resolve) => {
        finish = resolve;
      }),
  );
  const area = deferredViews("map", load);
  const Page = area.view((m) => m.Page),
    Form = area.view((m) => m.Form);
  expect(load).not.toHaveBeenCalled();
  area.preload();
  const { rerender } = render(
    <StrictMode>
      <Page name="First" />
    </StrictMode>,
  );
  expect(screen.getByRole("status").textContent).toContain("Loading map");
  rerender(<Page name="Second" />);
  await act(async () => finish(views));
  expect(screen.getByText("Second")).toBeTruthy();
  expect(screen.queryByText("First")).toBeNull();
  rerender(<Form />);
  expect(screen.getByText("New order")).toBeTruthy();
  expect(load).toHaveBeenCalledOnce();
});

it("03.8a retries a failed download locally with the latest selection and keeps unrelated form edits", async () => {
  const load = vi
    .fn(async () => ({ View: ({ name }: { name: string }) => <h2>{name}</h2> }))
    .mockRejectedValueOnce(new Error("network unavailable"));
  const Map = deferredViews("territories", load).view((m) => m.View);
  const page = (name: string) => (
    <>
      <input aria-label="Notes" />
      <Map name={name} />
    </>
  );
  const { rerender } = render(page("First"));
  fireEvent.change(screen.getByLabelText("Notes"), {
    target: { value: "Watch the gate" },
  });
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Could not download",
  );
  rerender(page("Second"));
  fireEvent.click(
    screen.getByRole("button", { name: "Retry loading territories" }),
  );
  expect(await screen.findByText("Second")).toBeTruthy();
  expect(screen.getByDisplayValue("Watch the gate")).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(2);
});
