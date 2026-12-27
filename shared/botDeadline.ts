// The remote side may ignore cancellation or have committed a write already.
// End our wait even then. Only a fresh pass may act on the saved state.
export class BotTimeout extends Error {
  constructor() {
    super("Campaign Bot request timed out. Resume from saved progress.");
  }
}
export async function withBotDeadline<T>(
  milliseconds: number,
  send: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expires = Date.now() + milliseconds;
  try {
    const result = await Promise.race([
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new BotTimeout());
          controller.abort();
        }, milliseconds);
      }),
      send(controller.signal),
    ]);
    // A suspended process can resume with a queued reply ahead of its timer.
    if (Date.now() >= expires) throw new BotTimeout();
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
