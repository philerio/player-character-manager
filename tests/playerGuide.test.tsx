import { it, expect, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { PlayerGuide } from "../src/components/PlayerGuide";

it("offers a searchable player guide and a standalone illustrated edition", () => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
  };
  const close = vi.fn();
  const view = render(<PlayerGuide onClose={close} />);
  const topics = () => view.container.querySelectorAll("details");
  expect(topics().length).toBe(15);
  expect(view.getByText("Illustrated PDF").getAttribute("href")).toBe(
    "/Players-Guide.pdf",
  );
  expect(view.container.textContent).not.toMatch(
    /DM Home|Needs your decision|administra|hidden roll|local-test-password/i,
  );
  const search = view.getByLabelText("Search player’s guide");
  fireEvent.change(search, { target: { value: "saddleBags LOAD" } });
  expect(topics().length).toBe(1);
  expect(topics()[0].open).toBe(true);
  expect(view.getByText("Saddle up")).toBeTruthy();
  fireEvent.change(search, { target: { value: "qwerty" } });
  expect(topics().length).toBe(0);
  fireEvent.change(search, { target: { value: "" } });
  expect(topics().length).toBe(15);
  fireEvent.click(view.getByLabelText("Close player’s guide"));
  expect(close).toHaveBeenCalledOnce();
});
