import { setTimeout as sleep } from "node:timers/promises";
import { jobIntervalSeconds } from "../shared/jobTiming.ts";

// Exercise the Worker's real scheduled handler in the loopback emulator.
// The URL and clock are intentionally independent of browser input.
export async function runLocalJobs(signal, request = fetch, pause = wait) {
  let ready = false,
    failures = 0;
  while (!signal.aborted) {
    try {
      const response = await request("http://127.0.0.1:8788/__scheduled", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      });
      if (!response.ok || (await response.text()) !== "Ran scheduled event")
        throw Error("Local scheduler unavailable");
      if (!ready || failures >= 3) console.log("Local campaign jobs running.");
      ready = true;
      failures = 0;
    } catch {
      if (signal.aborted) return;
      if (++failures === 3)
        console.warn(
          "Waiting for the local campaign scheduler. Retrying automatically.",
        );
    }
    if (!signal.aborted)
      await pause(ready ? jobIntervalSeconds * 1000 : 2000, signal);
  }
}

async function wait(ms, signal) {
  try {
    await sleep(ms, undefined, { signal });
  } catch (error) {
    if (!signal.aborted) throw error;
  }
}
