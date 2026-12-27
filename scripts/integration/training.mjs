export async function training(
  app,
  player,
  dm,
  open,
  cap,
  check = async () => {},
) {
  const input = async (user, selector, value) => {
    await user.find(selector);
    await user.evaluate(
      async (selector, v) => {
        const element = document.querySelector(selector);
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(element),
          "value",
        ).set.call(element, v);
        element.dispatchEvent(
          new Event(element.tagName === "SELECT" ? "change" : "input", {
            bubbles: true,
          }),
        );
        await new Promise(requestAnimationFrame);
      },
      selector,
      String(value),
    );
  };
  const show = async (user) => {
    await open(user);
    await user.click(".sheet-pages button", "Training");
    await user.find(".xp-tools fieldset");
  };
  const click = (who, text) => who.click(".xp-tools button", text);
  await show(player);
  await click(player, "Set starting XP");
  await input(player, ".xp-tools input", cap - 1);
  await click(player, "Confirm XP");
  await player.find(".xp-latest", "starting XP");
  await click(player, "Add XP");
  await input(player, ".xp-tools input", 21);
  await player.find(".xp-form", "20 XP lost");
  await check(player, "preview");
  await click(player, "Confirm XP");
  await player.find(".xp-latest", "20 XP lost");
  await click(player, "Request training");
  await player.find(".xp-tools", "Awaiting DM approval");
  await player.leave();
  const approve = async (future) => {
    await show(dm);
    await dm.find(".roster-readiness", "training request");
    await click(dm, "Review training");
    const day = await dm.evaluate(
      () => document.querySelector(".xp-tools input[type=date]").min,
    );
    await input(
      dm,
      ".xp-tools input[type=date]",
      future
        ? new Date(Date.parse(day) + 86400000 * 5).toISOString().slice(0, 10)
        : day,
    );
    await input(dm, ".xp-tools input[type=number]", 25);
    await input(dm, ".xp-tools select", "training:expense");
    await check(dm, "approve");
    await click(dm, "Approve and send bill");
    await dm.find(".xp-tools", "25 gp outstanding");
    await dm.find(".roster-readiness", "In training");
    await dm.leave();
  };
  await approve(true);
  await show(player);
  await click(player, "Cancel training");
  await player.find(".xp-form", "nonrefundable");
  await player.find(".xp-form", "still owe 25 gp");
  await check(player, "cancel");
  await click(player, "Keep training");
  await click(player, "Cancel training");
  await click(player, "Confirm cancellation");
  await player.find(".xp-latest", "Training canceled");
  await click(player, "Request training");
  await player.find(".xp-tools", "Awaiting DM approval");
  await player.leave();
  await show(dm);
  await click(dm, "Cancel training bill");
  await input(dm, ".xp-tools input[placeholder]", "Task for trainer");
  await click(dm, "Confirm waiver");
  await dm.find(".xp-tools", "Waived 25 gp");
  await dm.leave();
  await approve(false);
  await app.tick();
  await show(player);
  await player.find(".xp-latest", "Training complete");
  await player.find(".xp-tools", "25 gp outstanding");
  await check(player, "complete");
  await player.leave();
  console.log(
    "PASS 04.10 cap preview, DM approval, player cancellation, bill waiver and scheduled advancement with a new bill due",
  );
}
