import type { CdpClient } from "../cdp/client.js";

/**
 * The near-free bug detector. Subscribes to CDP event streams and turns them into
 * candidate findings WITHOUT any LLM tokens or screenshots: console errors,
 * uncaught exceptions, network 4xx/5xx + load failures. White-screen and hang are
 * computed by the caller (they need a render/timeout check, not an event).
 *
 * These deterministic "oracles" are the high-value, high-precision core — for many
 * apps they account for the majority of actionable, reproducible bugs.
 */
export type FindingKind =
  | "console-error"
  | "uncaught-exception"
  | "network-error"
  | "white-screen"
  | "hang"
  | "layout";

export interface Finding {
  kind: FindingKind;
  message: string;
  detail?: Record<string, unknown>;
  /** Epoch ms when observed. */
  at: number;
}

interface ConsoleApiCalled {
  type: string;
  args: Array<{ value?: unknown; description?: string }>;
}
interface ExceptionThrown {
  exceptionDetails: {
    text?: string;
    exception?: { description?: string };
  };
}
interface LogEntryAdded {
  entry: { level: string; text: string; url?: string };
}
interface ResponseReceived {
  response: { status: number; url: string };
}
interface LoadingFailed {
  type: string;
  errorText: string;
  canceled?: boolean;
}

export class OracleCollector {
  private readonly findings: Finding[] = [];
  private readonly unsubs: Array<() => void> = [];

  constructor(private readonly cdp: CdpClient) {}

  async start(): Promise<void> {
    await this.cdp.send("Runtime.enable");
    await this.cdp.send("Network.enable");
    await this.cdp.send("Page.enable");
    await this.cdp.send("Log.enable");

    this.unsubs.push(
      this.cdp.on<ConsoleApiCalled>("Runtime.consoleAPICalled", (p) => {
        if (p.type === "error" || p.type === "assert") {
          this.push({
            kind: "console-error",
            message: p.args.map(argText).join(" ").slice(0, 2000),
          });
        }
      }),
    );

    this.unsubs.push(
      this.cdp.on<ExceptionThrown>("Runtime.exceptionThrown", (p) => {
        const d = p.exceptionDetails;
        this.push({
          kind: "uncaught-exception",
          message: (d.exception?.description ?? d.text ?? "exception").slice(0, 2000),
        });
      }),
    );

    // Browser-surfaced errors (CSP violations, some network/security errors).
    this.unsubs.push(
      this.cdp.on<LogEntryAdded>("Log.entryAdded", (p) => {
        if (p.entry.level !== "error") return;
        // "Failed to load resource: …" is the browser mirroring an HTTP/network
        // failure we already capture precisely via the Network domain — drop the
        // duplicate so a single bad request isn't reported twice.
        if (/^Failed to load resource/i.test(p.entry.text)) return;
        this.push({
          kind: "console-error",
          message: p.entry.text.slice(0, 2000),
          detail: p.entry.url ? { url: p.entry.url } : undefined,
        });
      }),
    );

    this.unsubs.push(
      this.cdp.on<ResponseReceived>("Network.responseReceived", (p) => {
        // favicon.ico is requested by the browser, not the app — ignore its noise.
        if (/\/favicon\.ico(\?|$)/.test(p.response.url)) return;
        if (p.response.status >= 400) {
          this.push({
            kind: "network-error",
            message: `HTTP ${p.response.status} ${p.response.url}`,
            detail: { status: p.response.status, url: p.response.url },
          });
        }
      }),
    );

    this.unsubs.push(
      this.cdp.on<LoadingFailed>("Network.loadingFailed", (p) => {
        // Skip benign user/programmatic aborts.
        if (p.canceled || /aborted|ERR_ABORTED/i.test(p.errorText)) return;
        this.push({
          kind: "network-error",
          message: `Load failed (${p.type}): ${p.errorText}`,
          detail: { type: p.type, errorText: p.errorText },
        });
      }),
    );
  }

  private push(f: Omit<Finding, "at">): void {
    this.findings.push({ ...f, at: Date.now() });
  }

  /** Snapshot of all findings so far. */
  all(): Finding[] {
    return [...this.findings];
  }

  /** Return findings observed since the last drain, clearing the buffer. */
  drain(): Finding[] {
    return this.findings.splice(0, this.findings.length);
  }

  stop(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
  }
}

function argText(a: { value?: unknown; description?: string }): string {
  if (a.description) return a.description;
  if (a.value === undefined) return "";
  return typeof a.value === "string" ? a.value : JSON.stringify(a.value);
}
