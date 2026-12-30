/** Test only: a tiny in-memory stand-in for the database API, so a test runs the real code. */
export type FakeRow = Record<string, unknown>;

type RpcResult = { data?: unknown; error?: string };

export class FakeDatabase {
  tables = new Map<string, FakeRow[]>();
  rpcs = new Map<string, (args: FakeRow) => RpcResult>();
  /** "GET table", "POST table", "DELETE table", "RPC name", in order. */
  calls: string[] = [];
  /** Any call named here is answered with an error. */
  failing = new Set<string>();
  #real = globalThis.fetch;

  rows(table: string): FakeRow[] {
    if (!this.tables.has(table)) this.tables.set(table, []);
    return this.tables.get(table)!;
  }

  install(): void {
    // Nothing leaves this computer: every call is answered below.
    for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
      if (!Deno.env.get(name)) Deno.env.set(name, name === "SUPABASE_URL" ? "http://localhost:1" : "test");
    }
    globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => this.#answer(new Request(input, init))) as typeof fetch;
  }

  restore(): void {
    globalThis.fetch = this.#real;
  }

  async #answer(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/rest\/v1\//, "");
    const json = (body: unknown, status = 200) =>
      new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const text = await req.text();
    const body = text ? JSON.parse(text) : null;

    if (path.startsWith("rpc/")) {
      const name = path.slice(4);
      this.calls.push(`RPC ${name}`);
      if (this.failing.has(`RPC ${name}`)) return json({ message: "database is down" }, 400);
      const result = this.rpcs.get(name)?.(body ?? {}) ?? {};
      return result.error ? json({ message: result.error }, 400) : json(result.data ?? null);
    }

    const call = `${req.method} ${path}`;
    this.calls.push(call);
    if (this.failing.has(call)) return json({ message: "database is down" }, 400);
    const table = this.rows(path);
    if (req.method === "POST") {
      for (const row of Array.isArray(body) ? body : [body]) {
        const key = row.id !== undefined ? "id" : row.key !== undefined ? "key" : null;
        const at = key ? table.findIndex((r) => r[key] === row[key]) : -1;
        if (at >= 0) table[at] = { ...table[at], ...row };
        else table.push({ id: crypto.randomUUID(), ...row });
      }
      return json([], 201);
    }
    const found = table.filter((r) => matches(r, url.searchParams));
    if (req.method === "DELETE") {
      this.tables.set(path, table.filter((r) => !found.includes(r)));
      return json([]);
    }
    if (req.method === "PATCH") {
      for (const r of found) Object.assign(r, body);
      return json(found);
    }
    const from = Number(url.searchParams.get("offset") ?? 0);
    const page = found.slice(from, from + Math.min(1000, Number(url.searchParams.get("limit") ?? 1000)));
    if (req.headers.get("accept")?.includes("pgrst.object")) {
      return page.length === 1 ? json(page[0]) : json({ code: "PGRST116", message: "not one row", details: "0 rows" }, 406);
    }
    return json(page);
  }
}

function valueAt(row: FakeRow, column: string): unknown {
  return column.split(/->>?/).reduce<unknown>((v, part) => (v as FakeRow | null | undefined)?.[part], row);
}

function matches(row: FakeRow, params: URLSearchParams): boolean {
  for (const [column, test] of params) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(column)) continue;
    const value = valueAt(row, column);
    const dot = test.indexOf(".");
    const [op, wanted] = [test.slice(0, dot), test.slice(dot + 1)];
    if (op === "eq" && String(value) !== wanted) return false;
    if (op === "gt" && !(String(value) > wanted)) return false;
    if (op === "is" && !(wanted === "null" && value == null)) return false;
    if (op === "not" && wanted === "is.null" && value == null) return false;
    if (op === "like" && !String(value).startsWith(wanted.replace(/[%*]+$/, ""))) return false;
    if (op === "in" && !wanted.slice(1, -1).split(",").map((s) => s.replace(/^"|"$/g, "")).includes(String(value))) return false;
  }
  return true;
}
