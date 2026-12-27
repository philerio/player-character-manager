// Drive only the headless test process created here, in a fresh profile.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function browser() {
  const executable = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find((p) => p && existsSync(p));
  if (!executable) throw Error("Set CHROME_PATH to Chrome or Chromium");
  const profile = mkdtempSync(join(tmpdir(), "pcm-performance-"));
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--disable-background-networking",
      "--disable-sync",
      "--disable-extensions",
      "--no-first-run",
      "--no-default-browser-check",
      "--user-data-dir=" + profile,
      "--remote-debugging-port=0",
      "--remote-debugging-address=127.0.0.1",
      "about:blank",
    ],
    { stdio: "ignore", windowsHide: true },
  );
  const stopped = once(child, "exit");
  let socket,
    id = 0,
    sessionId;
  const pending = new Map();
  function send(method, params = {}, session = sessionId) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Timeout: " + method)),
        15000,
      );
      pending.set(++id, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(Error(msg.error.message));
        else resolve(msg.result);
      });
      socket.send(JSON.stringify({ id, method, params, sessionId: session }));
    });
  }
  async function close() {
    if (socket?.readyState === 1) {
      socket.send(JSON.stringify({ id: ++id, method: "Browser.close" }));
      socket.close();
    }
    if (child.exitCode === null)
      await Promise.race([stopped, delay(1600, undefined, { ref: false })]);
    if (child.exitCode === null) child.kill();
    await stopped;
    rmSync(profile, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 150,
    });
  }
  try {
    const file = join(profile, "DevToolsActivePort");
    for (
      let i = 0;
      i < 200 && !existsSync(file) && child.exitCode === null;
      i++
    )
      await delay(50);
    const [port, route] = readFileSync(file, "utf8").trim().split(/\r?\n/);
    if (!/^\d+$/.test(port) || !route.startsWith("/devtools/browser/"))
      throw Error("Invalid test browser");
    socket = new WebSocket("ws://127.0.0.1:" + port + route);
    const trace = new Map();
    let finish;
    socket.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.method === "Tracing.dataCollected")
        for (const e of msg.params.value) {
          if (
            e.dur &&
            ["v8.parseOnBackgroundParsing", "v8.compileModule"].includes(e.name)
          )
            trace.set(e.name, (trace.get(e.name) || 0) + e.dur);
        }
      if (msg.method === "Tracing.tracingComplete") finish?.();
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
    };
    await once(socket, "open");
    const { targetId } = await send("Target.createTarget", {
      url: "about:blank",
    });
    ({ sessionId } = await send("Target.attachToTarget", {
      targetId,
      flatten: true,
    }));
    await send("Page.enable");
    await send("Network.enable");
    await send("Performance.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 80,
      downloadThroughput: 625000,
      uploadThroughput: 125000,
    });
    return {
      send,
      close,
      async traceStart() {
        trace.clear();
        await send("Tracing.start", {
          categories: "devtools.timeline,v8",
          transferMode: "ReportEvents",
        });
      },
      async traceEnd() {
        const done = new Promise((resolve) => {
          finish = resolve;
        });
        await send("Tracing.end");
        await Promise.race([
          done,
          delay(10000, undefined, { ref: false }).then(() => {
            throw Error("Missing performance trace");
          }),
        ]);
        return Object.fromEntries(trace);
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}
