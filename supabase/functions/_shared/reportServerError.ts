/**
 * Tells Sentry when the server breaks. Sentry already emails the owner.
 *
 * SENTRY_SERVER_DSN (edge function secret) turns it on; without it nothing is sent and one line is logged.
 * It never throws, never waits more than 2 seconds and never sends what people typed: tokens, emails,
 * phone numbers, ids, request bodies and query strings are taken out first.
 */

export type ServerErrorContext = {
  /** Function name, e.g. "fleet-core". */
  where: string;
  method?: string;
  /** Path only. Ids are masked and any query string is dropped. */
  path?: string;
  status?: number;
  requestId?: string;
};

export type SentryMessage = {
  title: string;
  /** Same key = same problem in Sentry. */
  key: string;
  level?: "error" | "warning";
  tags?: Record<string, string>;
  details?: string;
  type?: string;
};

export type Delivery = { delivered: true } | { delivered: false; reason: string };

const TIMEOUT_MS = 2000;
const REPEAT_AFTER_MS = 10 * 60_000;
const MAX_PER_HOUR = 30;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Take out anything that could identify a person or open a door. */
export function scrubText(value: unknown, max = 1000): string {
  return String(value ?? "")
    .slice(0, max * 4)
    .replace(/\bBearer\s+\S+/gi, "Bearer [removed]")
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, "[token]")
    .replace(/\b(?:sb_(?:secret|publishable)_|sk[-_]|AIza|whsec_|re_)[\w-]+/g, "[key]")
    .replace(/\?[^\s"')]*=[^\s"')]*/g, "")
    .replace(/\b(pass(?:word|code)?|secret|token|api[-_]?key|key|authorization|otp|pin)(["']?\s*[:=]\s*["']?)[^\s"',;}]+/gi, "$1$2[removed]")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(UUID, "[id]")
    .replace(/\b[0-9a-f]{24,}\b/gi, "[id]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[number]")
    .slice(0, max);
}

/** "/trips/3f2c…/fuel/42?x=1" → "/trips/:id/fuel/:id" */
export function maskPath(path: string): string {
  return path.split("?")[0].split("/").map((part) => {
    const plain = part.replace(/^make-server-[0-9a-f]+$/, "");
    if (!plain) return part;
    return /\d/.test(plain) && !/^v\d+$/.test(plain) || plain.length > 40 || /[@%]/.test(plain) ? ":id" : part;
  }).join("/");
}

function readDsn(): { url: string; key: string } | null {
  const raw = (Deno.env.get("SENTRY_SERVER_DSN") || "").trim();
  if (!raw) return null;
  try {
    const dsn = new URL(raw);
    const project = dsn.pathname.split("/").filter(Boolean).pop();
    if (dsn.protocol !== "https:" || !dsn.username || !project) return null;
    return { url: `https://${dsn.host}/api/${project}/envelope/`, key: dsn.username };
  } catch {
    return null;
  }
}

/** Send one message and say honestly whether Sentry took it. */
export async function sendToSentry(message: SentryMessage): Promise<Delivery> {
  try {
    const dsn = readDsn();
    if (!dsn) return { delivered: false, reason: "SENTRY_SERVER_DSN is not set or not valid" };
    const eventId = crypto.randomUUID().replaceAll("-", "");
    const title = scrubText(message.title, 300);
    const event = {
      event_id: eventId,
      timestamp: new Date().toISOString(),
      platform: "javascript",
      level: message.level ?? "error",
      logger: "roam-server",
      environment: Deno.env.get("SENTRY_ENVIRONMENT") || "production",
      fingerprint: [message.key],
      tags: Object.fromEntries(Object.entries(message.tags ?? {}).map(([k, v]) => [k, scrubText(v, 200)])),
      exception: { values: [{ type: message.type ?? "ServerError", value: title }] },
      extra: message.details ? { details: scrubText(message.details, 2000) } : undefined,
    };
    const body = [
      JSON.stringify({ event_id: eventId, sent_at: event.timestamp }),
      JSON.stringify({ type: "event", content_type: "application/json" }),
      JSON.stringify(event),
    ].join("\n");
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(dsn.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-sentry-envelope",
          "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=roam-edge/1.0, sentry_key=${dsn.key}`,
        },
        body,
        signal: stop.signal,
      });
      await res.body?.cancel();
      return res.ok ? { delivered: true } : { delivered: false, reason: `Sentry answered ${res.status}` };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return { delivered: false, reason: scrubText(e instanceof Error ? e.message : e, 200) };
  }
}

const lastSent = new Map<string, number>();
let hourStart = 0;
let sentThisHour = 0;
let toldAboutDsn = false;

/** Same problem once per 10 minutes, and never more than 30 an hour from one server copy. */
function mayReport(key: string, now: number): boolean {
  if (now - (lastSent.get(key) ?? -Infinity) < REPEAT_AFTER_MS) return false;
  if (now - hourStart >= 3_600_000) {
    hourStart = now;
    sentThisHour = 0;
  }
  if (sentThisHour >= MAX_PER_HOUR) return false;
  if (lastSent.size > 200) lastSent.clear();
  lastSent.set(key, now);
  sentThisHour++;
  return true;
}

/** Report a crash or a 5xx answer. Safe to call without awaiting. */
export async function reportServerError(err: unknown, ctx: ServerErrorContext): Promise<void> {
  try {
    if (!readDsn()) {
      if (!toldAboutDsn) console.warn("[reportServerError] SENTRY_SERVER_DSN is not set, so server errors are only in the logs");
      toldAboutDsn = true;
      return;
    }
    const name = err instanceof Error ? err.name : "ServerError";
    const text = err instanceof Error
      ? err.message
      : typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
      ? String((err as { message: unknown }).message)
      : "";
    const route = [ctx.method, ctx.path ? maskPath(ctx.path) : ""].filter(Boolean).join(" ");
    const title = `${ctx.where}${route ? ` ${route}` : ""}: ${text || `answered ${ctx.status ?? 500}`}`;
    const key = `${ctx.where}|${route}|${ctx.status ?? 500}|${name}|${scrubText(text, 120)}`;
    if (!mayReport(key, Date.now())) return;
    const result = await sendToSentry({
      title,
      key,
      type: name,
      tags: {
        function: ctx.where,
        status: String(ctx.status ?? 500),
        ...(route ? { route } : {}),
        ...(ctx.requestId ? { request_id: ctx.requestId } : {}),
      },
      details: err instanceof Error ? (err.stack ?? "").split("\n").slice(1, 9).join("\n") : undefined,
    });
    if (!result.delivered) console.warn(`[reportServerError] not delivered: ${result.reason}`);
  } catch {
    // Reporting must never be the thing that breaks a request.
  }
}

/** Report without holding up the answer. */
export function reportInBackground(err: unknown, ctx: ServerErrorContext): void {
  const work = reportServerError(err, ctx);
  try {
    (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(work);
  } catch {
    // Outside the edge runtime the send simply runs on its own.
  }
}

/**
 * Wrap a plain Deno.serve handler so crashes and 5xx answers are reported. A handler that already
 * reported its own error says so with an X-Error-Reported header. Every answer names its function,
 * because a database job only gets the answer back, not the address it called.
 */
export function withErrorReports(
  where: string,
  handler: (req: Request) => Response | Promise<Response>,
): (req: Request) => Promise<Response> {
  const named = (res: Response) => {
    try {
      res.headers.set("X-Roam-Function", where);
    } catch {
      // Some answers can't be changed; the name is only a help.
    }
    return res;
  };
  return async (req) => {
    const at = { where, method: req.method, path: new URL(req.url).pathname };
    try {
      const res = await handler(req);
      if (res.status >= 500 && !res.headers.has("X-Error-Reported")) reportInBackground(null, { ...at, status: res.status });
      return named(res);
    } catch (e) {
      console.error(`[${where}] crashed:`, e instanceof Error ? e.message : e);
      reportInBackground(e, { ...at, status: 500 });
      return named(
        new Response(JSON.stringify({ error: "Server Error: Internal failure" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
  };
}

/** Tests only. */
export function resetErrorReportMemory(): void {
  lastSent.clear();
  hourStart = 0;
  sentThisHour = 0;
  toldAboutDsn = false;
}
