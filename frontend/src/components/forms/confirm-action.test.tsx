import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/action-result";
import { ConfirmAction } from "./confirm-action";

// jsdom has no showModal or close.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

function setup(result: ActionResult) {
  const action = vi.fn(async () => result);
  render(
    <ConfirmAction
      action={action}
      label="Mute 7 days"
      title="Mute this person?"
      description="They can’t post until then."
      fields={{ userId: "u1" }}
      reason={{ label: "Reason" }}
      confirmLabel="Mute"
    />,
  );
  return { action, dialog: () => document.querySelector("dialog")! };
}

async function confirm() {
  await userEvent.click(screen.getByRole("button", { name: "Mute 7 days" }));
  await userEvent.type(screen.getByRole("textbox"), "Spam in reviews");
  await userEvent.click(screen.getByRole("button", { name: "Mute" }));
}

describe("ConfirmAction", () => {
  it("closes when it worked, says so on the page, and starts empty the next time", async () => {
    const { dialog } = setup({ ok: true, message: "Muted for 7 days." });
    await confirm();
    expect(await screen.findByText("Muted for 7 days.")).toBeVisible();
    expect(dialog().open).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Mute 7 days" }));
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("stays open with the error and what was typed when it failed", async () => {
    const { dialog } = setup({ ok: false, message: "Try again later." });
    await confirm();
    expect(await screen.findByText("Try again later.")).toBeVisible();
    expect(dialog().open).toBe(true);
    expect(screen.getByRole("textbox")).toHaveValue("Spam in reviews");
  });
});
