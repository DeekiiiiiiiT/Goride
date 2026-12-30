/**
 * Fleet edge kernel — every fleet function (and the monolith) must boot via createFleetFunction.
 * See docs/adr/0020-fleet-edge-kernel.md.
 *
 * Hono runtime: npm:hono@4.3.11 only (mounts _fleet-server controllers).
 */
import { Hono } from "npm:hono@4.3.11";
import type { Context, Next } from "npm:hono@4.3.11";
import { applyCorsNpm } from "./corsAllowlistNpm.ts";
import { authorizeInternalRequest } from "./requireInternalSecret.ts";
import { secretKeyCandidates } from "./serviceKey.ts";
import { reportInBackground } from "./reportServerError.ts";
import { plainServerError } from "./plainServerError.ts";

export type FleetPathStyle = "slug" | "monolith" | "fleet-core";

export type CreateFleetFunctionOpts = {
  /** Edge function slug, e.g. fleet-fuel or make-server-37f42386 */
  slug: string;
  /**
   * slug: basePath(`/${slug}`) + strip /functions/v1/{slug}
   * monolith: legacy make-server path rewrites (admin/ledger prefixes)
   * fleet-core: map /fleet-core/* → /make-server-37f42386/* then monolith rules
   */
  pathStyle?: FleetPathStyle;
  /** Mounted domain controller (extracted functions) */
  domainApp?: Hono;
  /** Register service-role /internal/* and other parent routes before domain mount */
  registerParentRoutes?: (app: Hono) => void;
  /** Skip Deno.serve (tests / compose) */
  serve?: boolean;
};

function isConnectionError(err: unknown): boolean {
  const e = err as { message?: string; name?: string; code?: string };
  const msg = e?.message ?? "";
  const name = e?.name ?? "";
  return (
    msg.includes("connection closed") ||
    msg.includes("broken pipe") ||
    msg.includes("message completed") ||
    name === "Http" ||
    name === "BrokenPipe" ||
    name === "BadResource" ||
    e?.code === "ECONNRESET" ||
    e?.code === "EPIPE"
  );
}

/** Path rewrite parity with historical make-server gateway quirks. */
export function normalizeMonolithPathname(pathname: string): string {
  if (pathname.startsWith("/functions/v1/make-server-37f42386")) {
    return pathname.slice("/functions/v1".length) || "/make-server-37f42386";
  }
  if (
    pathname === "/make-server-37f42386" ||
    pathname.startsWith("/make-server-37f42386/")
  ) {
    return pathname;
  }
  if (pathname.startsWith("/admin/")) {
    return `/make-server-37f42386${pathname}`;
  }
  if (pathname === "/api-center" || pathname.startsWith("/api-center/")) {
    return `/make-server-37f42386${pathname}`;
  }
  if (
    pathname.startsWith("/ledger/") ||
    pathname.startsWith("/toll-reconciliation/") ||
    pathname.startsWith("/diagnostic/")
  ) {
    return `/make-server-37f42386${pathname}`;
  }
  return pathname;
}

export function normalizeSlugPathname(slug: string, pathname: string): string {
  const prefix = `/functions/v1/${slug}`;
  if (pathname.startsWith(prefix)) {
    return pathname.slice("/functions/v1".length) || `/${slug}`;
  }
  return pathname;
}

/** fleet-core alias: accept /fleet-core/* as the make-server residual paths. */
export function normalizeFleetCorePathname(pathname: string): string {
  if (pathname.startsWith("/functions/v1/fleet-core")) {
    pathname = pathname.slice("/functions/v1".length) || "/fleet-core";
  }
  // Kernel routes stay on the slug path (not rewritten onto make-server prefixes).
  if (
    pathname === "/fleet-core/health" ||
    pathname === "/fleet-core/ready" ||
    pathname === "/fleet-core/ping" ||
    pathname === "/fleet-core/v1/extraction-status"
  ) {
    return pathname.slice("/fleet-core".length) || "/";
  }
  if (pathname === "/fleet-core" || pathname.startsWith("/fleet-core/")) {
    const rest = pathname.slice("/fleet-core".length);
    // Clients that still append the legacy make-server prefix after the
    // fleet-core slug must not get a double /make-server-37f42386/… path
    // (that 404s — Week Reconciliation /recon/weeks was hit this way).
    if (
      rest === "/make-server-37f42386" ||
      rest.startsWith("/make-server-37f42386/")
    ) {
      pathname = rest;
    } else {
      pathname = `/make-server-37f42386${rest}`;
    }
  }
  return normalizeMonolithPathname(pathname);
}

function maintenanceExempt(path: string): boolean {
  return (
    path.includes("/admin/") ||
    path.includes("/login") ||
    path.includes("/signup") ||
    path.includes("/platform-status") ||
    path.includes("/platform-feature-flags") ||
    path.includes("/health") ||
    path.includes("/ready") ||
    path === "/ping" ||
    path.includes("/internal/")
  );
}

/**
 * Build a fleet Hono app with platform middleware in fixed order.
 * Domain routes must be registered via domainApp / registerParentRoutes / returned app
 * AFTER createFleetFunction returns (callers that register later still get middleware
 * because middleware is installed first on the parent).
 */
export function createFleetFunction(opts: CreateFleetFunctionOpts): Hono {
  const slug = opts.slug;
  const pathStyle: FleetPathStyle = opts.pathStyle ?? "slug";
  const app =
    pathStyle === "slug" ? new Hono().basePath(`/${slug}`) : new Hono();

  // 1. Path normalization
  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    const fixed =
      pathStyle === "monolith"
        ? normalizeMonolithPathname(url.pathname)
        : pathStyle === "fleet-core"
          ? normalizeFleetCorePathname(url.pathname)
          : normalizeSlugPathname(slug, url.pathname);
    if (fixed !== url.pathname) {
      url.pathname = fixed;
      return app.fetch(new Request(url.toString(), c.req.raw));
    }
    await next();
  });

  // 2. CORS (union defaults)
  applyCorsNpm(app);

  // 3. Correlation / request ID
  app.use("*", async (c, next) => {
    const incoming =
      c.req.header("X-Request-Id") ||
      c.req.header("x-request-id") ||
      crypto.randomUUID();
    c.set("requestId" as never, incoming as never);
    await next();
    try {
      c.res.headers.set("X-Request-Id", String(incoming));
      c.res.headers.set("X-Roam-Function", slug);
    } catch {
      /* response may be locked */
    }
  });

  // 4. Error boundary + payload logging
  app.use("*", async (c, next) => {
    const start = Date.now();
    const at = () => ({ where: slug, method: c.req.method, path: c.req.path, requestId: String(c.get("requestId" as never) ?? "") });
    try {
      await next();
    } catch (err: unknown) {
      if (isConnectionError(err)) {
        console.warn(
          `[Network] Client disconnected prematurely: ${(err as Error).message || (err as Error).name}`,
        );
        return;
      }
      console.error(
        `[Fatal Error] Request crashed: ${(err as Error).message ?? err}`,
      );
      reportInBackground(err, { ...at(), status: 500 });
      try {
        return c.json({ error: "Server Error: Internal failure" }, 500);
      } catch {
        return;
      }
    }
    const ms = Date.now() - start;
    let said = "";
    try {
      const plain = c.res ? await plainServerError(c.res) : null;
      if (plain) {
        said = plain.said;
        console.error(`[Hidden Error] ${c.req.method} ${c.req.path} - ${said}`);
        c.res = plain.res;
      }
    } catch (e) {
      console.warn("[edgeKernel] error answer not tidied:", (e as Error)?.message);
    }
    try {
      const status = c.res?.status;
      // Hono turns a handler's crash into a 500 itself and leaves the error on c.error.
      if (status >= 500 && !c.get("plannedOutage" as never) && !isConnectionError(c.error)) {
        reportInBackground(c.error ?? (said ? new Error(said) : undefined), { ...at(), status });
      }
      const len = c.res?.headers?.get("Content-Length");
      if (len && parseInt(len, 10) > 1024 * 1024) {
        console.warn(
          `[Heavy Payload] ${c.req.method} ${c.req.path} - ${len} bytes - ${ms}ms`,
        );
      } else if (status && status >= 400) {
        console.log(`[Error] ${c.req.method} ${c.req.path} - ${status} - ${ms}ms`);
      }
    } catch {
      /* ignore logging errors */
    }
  });

  // 5. Maintenance-mode gate (fail-open on settings read errors)
  app.use("*", async (c, next) => {
    if (maintenanceExempt(c.req.path)) {
      return next();
    }
    try {
      const { resolveProductLine } = await import(
        "../_fleet-server/product_line.ts"
      );
      const { getPlatformSettingsCached } = await import(
        "../_fleet-server/platform_settings.ts"
      );
      const productLine = resolveProductLine(c);
      const settings = await getPlatformSettingsCached(productLine);
      if (settings.maintenanceMode === true) {
        c.set("plannedOutage" as never, true as never);
        return c.json(
          {
            error: "Platform is under maintenance. Please try again later.",
            maintenanceMode: true,
            maintenanceMessage:
              settings.maintenanceMessage ||
              "We're performing scheduled maintenance. Back soon!",
          },
          503,
        );
      }
    } catch (e: unknown) {
      console.log(
        `[MaintenanceMiddleware] Error reading settings, failing open: ${(e as Error).message}`,
      );
    }
    return next();
  });

  // 6. Health / ready
  app.get("/health", (c) => c.json({ service: slug, status: "ok" }));
  app.get("/ready", (c) => c.json({ service: slug, status: "ready" }));
  // Roam Driver signal probe (driver offline plan 4.3): no database, no user data, 204.
  if (pathStyle === "fleet-core") {
    app.get("/ping", (c) => {
      c.header("Cache-Control", "no-store");
      return c.body(null, 204);
    });
  }

  // 7. Internal-call gate for /internal/* (parent-level; domain may also check).
  //    Accepts a NEW secret key (`sb_secret_…`) or the fleet/rides cron secret. The legacy
  //    service_role JWT is deliberately NOT accepted: it was leaked, so honouring its value
  //    would keep that key working after phase 8 turns the legacy keys off.
  app.use("/internal/*", async (c, next) => {
    const denied = authorizeInternalRequest(c.req.raw, {
      envKeys: ["FLEET_CRON_SECRET", "RIDES_CRON_SECRET"],
      headerNames: [
        "x-fleet-cron-secret",
        "x-rides-cron-secret",
        "x-service-key",
        "apikey",
      ],
      alsoAccept: secretKeyCandidates(),
    });
    if (denied) {
      if (denied.status === 500) {
        // Nothing configured at all — that is an operator problem, not the caller's.
        console.error(
          "[edgeKernel] /internal/* has no secret configured (SUPABASE_SECRET_KEYS / FLEET_CRON_SECRET)",
        );
      }
      return c.json({ error: "unauthorized" }, 401);
    }
    await next();
  });

  opts.registerParentRoutes?.(app);

  // 8. Domain app
  if (opts.domainApp) {
    app.route("/", opts.domainApp);
  }

  if (opts.serve !== false) {
    Deno.serve(
      {
        onError: (e) => {
          if (isConnectionError(e)) {
            return new Response(null, { status: 499 });
          }
          console.error(e);
          reportInBackground(e, { where: slug, status: 500 });
          return new Response("Internal Server Error", { status: 500 });
        },
      },
      app.fetch,
    );
  }

  return app;
}

/** Lint/helpers: detect hand-rolled Hono in mains */
export function assertKernelOnly(_c?: Context, _n?: Next): void {
  /* marker for tooling */
}
