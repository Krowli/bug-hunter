import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Minimal Chrome DevTools Protocol client. No Playwright, no chrome-remote-interface —
 * just a launched system Chrome + Node's built-in global WebSocket talking raw
 * JSON-RPC. This is the whole "supply-chain-free driver" premise: the only runtime
 * requirement is a Chrome/Chromium binary present on the machine.
 */
export interface CdpClientOptions {
  /** Path to a Chrome/Chromium binary. Defaults to macOS Google Chrome. */
  chromePath?: string;
  /** Remote-debugging port. Default 9222. */
  port?: number;
  /** Headed (visible) when false; headless ("new") otherwise. Default headless. */
  headless?: boolean;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

const DEFAULT_CHROME =
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export class CdpClient {
  private ws: WebSocket | null = null;
  private chrome: ChildProcess | null = null;
  private userDataDir: string | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Map<string, Set<(params: unknown) => void>>();

  constructor(private readonly opts: CdpClientOptions = {}) {}

  /** Launch Chrome (fresh profile) and attach to its first page target. */
  async connect(): Promise<void> {
    const port = this.opts.port ?? 9222;
    await this.launchChrome(port);
    const wsUrl = await this.discoverPageTarget(port);
    await this.openSocket(wsUrl);
  }

  private async launchChrome(port: number): Promise<void> {
    const chromePath =
      this.opts.chromePath ?? process.env["CHROME_PATH"] ?? DEFAULT_CHROME;
    this.userDataDir = mkdtempSync(join(tmpdir(), "bug-hunter-chrome-"));
    const args = [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${this.userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-component-update",
      "about:blank",
    ];
    if (this.opts.headless !== false) args.unshift("--headless=new");
    this.chrome = spawn(chromePath, args, { stdio: "ignore" });
    await this.waitForEndpoint(port);
  }

  private async waitForEndpoint(port: number): Promise<void> {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (res.ok) return;
      } catch {
        // endpoint not up yet
      }
      await delay(150);
    }
    throw new Error("Chrome remote-debugging endpoint did not come up within 10s");
  }

  private async discoverPageTarget(port: number): Promise<string> {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      const targets = (await res.json()) as Array<{
        type: string;
        webSocketDebuggerUrl?: string;
      }>;
      const page = targets.find(
        (t) => t.type === "page" && Boolean(t.webSocketDebuggerUrl),
      );
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
      await delay(150);
    }
    throw new Error("No CDP page target became available");
  }

  private openSocket(wsUrl: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", () =>
        reject(new Error("CDP websocket failed to open")),
      );
      ws.addEventListener("message", (ev: MessageEvent) =>
        this.onMessage(String(ev.data)),
      );
    });
  }

  private onMessage(raw: string): void {
    const msg = JSON.parse(raw) as {
      id?: number;
      result?: unknown;
      error?: { message: string };
      method?: string;
      params?: unknown;
    };
    if (typeof msg.id === "number") {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method) {
      const set = this.listeners.get(msg.method);
      if (set) for (const fn of set) fn(msg.params);
    }
  }

  /** Send a CDP command and await its result. */
  send<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<T> {
    const ws = this.ws;
    if (!ws) return Promise.reject(new Error("CDP not connected"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Subscribe to a CDP event; returns an unsubscribe function. */
  on<T = unknown>(method: string, handler: (params: T) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) {
      set = new Set();
      this.listeners.set(method, set);
    }
    const wrapped = (p: unknown) => handler(p as T);
    set.add(wrapped);
    return () => set?.delete(wrapped);
  }

  async close(): Promise<void> {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    try {
      this.chrome?.kill();
    } catch {
      // ignore
    }
    if (this.userDataDir) {
      try {
        rmSync(this.userDataDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
