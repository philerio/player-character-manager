import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CircleTravel } from "../src/components/CircleTravel";
import type { CircleBoard, CircleOrder } from "../shared/circles";
import { postSheetAction } from "../src/google-sheets-api";

vi.mock("../src/google-sheets-api", () => ({ postSheetAction: vi.fn() }));

it("changes the displayed fare when the seventh PC joins and requests exactly the reviewed split", async () => {
  // jsdom doesn't implement the native dialog lifecycle.
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
  };
  const origin = {
    siteId: "printed/I5",
    hexId: "damocles/I5",
    code: "I5",
    name: "Damocles",
  };
  const dest = {
    siteId: "printed/A2",
    hexId: "damocles/A2",
    code: "A2",
    name: "Varum",
  };
  const party: CircleBoard = {
    characterId: "leader",
    leader: "0",
    self: "0",
    availableGp: 1200,
    stamp: "original",
    riders: Array.from({ length: 8 }, (_, i) => ({
      name: "PC " + (i + 1),
      token: String(i),
      here: i !== 7,
    })),
    origin,
    destinations: [dest],
  };
  const api = vi.mocked(postSheetAction);
  api.mockResolvedValueOnce({ ok: true, ...party });
  const { unmount } = render(
    <CircleTravel
      name={origin.name}
      hexId={origin.hexId}
      visit={4}
      characterId="leader"
      close={() => {}}
    />,
  );
  await screen.findByText("2,000 gp total");
  const select = screen.getByRole("combobox");
  fireEvent.change(select, { target: { value: dest.siteId } });
  const review = screen.getByRole("button", {
    name: "Review trip",
  }) as HTMLButtonElement;
  expect(review.disabled).toBe(true);
  expect((screen.getByLabelText("PC 8") as HTMLInputElement).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByLabelText("PC 7"));
  expect(screen.getByText("1,000 gp total")).toBeTruthy();
  expect(review.disabled).toBe(false);
  fireEvent.click(screen.getByLabelText("PC 7"));
  expect(screen.getByText("2,000 gp total")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Split evenly" }));
  expect(screen.getByText("290 gp")).toBeTruthy();
  fireEvent.click(review);
  expect(api).toHaveBeenCalledTimes(1);
  api
    .mockResolvedValueOnce({ ok: true, characterId: "leader" })
    .mockResolvedValueOnce({ ok: true, ...party });
  fireEvent.click(screen.getByRole("button", { name: "Request approval" }));
  await screen.findByText("Shares sent for approval.");
  const [action, input] = api.mock.calls[1];
  expect(action).toBe("world.circle");
  const command = input as CircleOrder;
  expect(command.operation).toBe("propose");
  expect(command.plan?.destination).toBe(dest.siteId);
  expect(command.plan?.shares.map((s) => s.gp)).toEqual([
    290, 285, 285, 285, 285, 285, 285,
  ]);
  unmount();
});
