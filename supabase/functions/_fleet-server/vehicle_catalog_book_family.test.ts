/**
 * BU-ENG-35 — the family of a car a book adds without a model code.
 *
 * The Pixis Van book (`pixisvan_201112.pdf`) prints no 型式 table, so its car is created with no chassis code and
 * `resolve_vehicle_catalog_links` gives it no family: the book could never be put on it. The family step looks a
 * family up by maker + code and creates it with `(code, label, maker)` — the same shape the RPC uses for a printed
 * code — with the book's model standing in for the code.
 */
import { assertEquals } from "jsr:@std/assert@1";
import { ensureBookModelFamily, familyCodeOf } from "./vehicle_catalog_book_family.ts";

type PlatformRow = { id: string; code: string; label: string; maker: string };

/**
 * The `vehicle_platform` calls this step makes, and the rows it finds. `race: true` is two creates at once: the insert
 * answers the unique `(maker, code)` error, and the family the other create made is there when the step reads again.
 */
function fakeSupabase(rows: PlatformRow[], opts: { race?: boolean } = {}) {
  const inserts: Array<Record<string, unknown>> = [];
  const eqs: Array<[string, unknown]> = [];
  const likes: Array<[string, unknown]> = [];
  let idSeq = rows.length;
  const client = {
    from(table: string) {
      if (table !== "vehicle_platform") throw new Error(`unexpected table ${table}`);
      let matches = [...rows];
      const builder = {
        select() {
          return builder;
        },
        eq(column: string, value: unknown) {
          eqs.push([column, value]);
          matches = matches.filter((row) => String((row as Record<string, unknown>)[column]) === String(value));
          return builder;
        },
        ilike(column: string, value: unknown) {
          likes.push([column, value]);
          const wanted = String(value).toUpperCase();
          matches = matches.filter((row) => String((row as Record<string, unknown>)[column]).toUpperCase() === wanted);
          return builder;
        },
        limit() {
          return builder;
        },
        async maybeSingle() {
          return { data: matches[0] ?? null, error: null };
        },
        insert(row: Record<string, unknown>) {
          inserts.push(row);
          if (opts.race) {
            // The other create won the race: its family is now the one the code holds.
            rows.push({ id: "platform-race", ...row } as PlatformRow);
            return {
              select() {
                return this;
              },
              async single() {
                return {
                  data: null,
                  error: Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" }),
                };
              },
            };
          }
          idSeq += 1;
          const made = { id: `platform-${idSeq}`, ...row } as PlatformRow;
          return {
            select() {
              return this;
            },
            async single() {
              rows.push(made);
              return { data: { id: made.id }, error: null };
            },
          };
        },
      };
      return builder;
    },
  };
  return { client, inserts, eqs, likes };
}

const supabaseOf = (fake: ReturnType<typeof fakeSupabase>) =>
  fake.client as unknown as Parameters<typeof ensureBookModelFamily>[0];

Deno.test("a book with no model code gets a family named after its make and model", async () => {
  const fake = fakeSupabase([]);
  const id = await ensureBookModelFamily(supabaseOf(fake), "Toyota", "Pixis Van");
  assertEquals(id, "platform-1");
  // The same columns `resolve_vehicle_catalog_links` writes for a printed code, with the model standing in for it.
  assertEquals(fake.inserts, [{ code: "PIXIS VAN", label: "Toyota Pixis Van", maker: "Toyota" }]);
  // The lookup is by maker and code, exactly like the RPC's.
  assertEquals(fake.eqs, [["maker", "Toyota"]]);
  assertEquals(fake.likes, [["code", "PIXIS VAN"]]);
});

Deno.test("the family the catalogue already has is reused, never created twice", async () => {
  const existing = { id: "fam-pixis-van", code: "PIXIS VAN", label: "Toyota Pixis Van", maker: "Toyota" };
  const fake = fakeSupabase([existing]);
  assertEquals(await ensureBookModelFamily(supabaseOf(fake), "Toyota", "Pixis Van"), "fam-pixis-van");
  assertEquals(fake.inserts, []);
});

Deno.test("the family is matched the way the RPC matches a code: maker and code", async () => {
  // A family a previous book made with a different spelling of the same code is still this car's family.
  const existing = { id: "fam-pixis-van", code: "Pixis Van", label: "Toyota Pixis Van", maker: "Toyota" };
  const fake = fakeSupabase([existing]);
  assertEquals(await ensureBookModelFamily(supabaseOf(fake), "Toyota", "PIXIS VAN"), "fam-pixis-van");
  // Another maker's family of the same name is not this car's: Toyota's Pixis Van is not a Daihatsu family.
  const other = fakeSupabase([{ id: "fam-daihatsu", code: "PIXIS VAN", label: "Daihatsu Pixis Van", maker: "Daihatsu" }]);
  const made = await ensureBookModelFamily(supabaseOf(other), "Toyota", "Pixis Van");
  assertEquals(made !== null && made !== "fam-daihatsu", true);
  assertEquals(other.inserts, [{ code: "PIXIS VAN", label: "Toyota Pixis Van", maker: "Toyota" }]);
});

Deno.test("two creates at once keep one family: the unique (maker, code) answer is read back", async () => {
  const fake = fakeSupabase([], { race: true });
  const id = await ensureBookModelFamily(supabaseOf(fake), "Toyota", "Pixis Van");
  assertEquals(id, "platform-race");
  assertEquals(fake.inserts.length, 1);
});

Deno.test("a book that names no make or no model gets no family", async () => {
  const fake = fakeSupabase([]);
  assertEquals(await ensureBookModelFamily(supabaseOf(fake), "", "Pixis Van"), null);
  assertEquals(await ensureBookModelFamily(supabaseOf(fake), "Toyota", "  "), null);
  assertEquals(fake.inserts, []);
});

Deno.test("the family's code is the book's model, upper-cased and single-spaced", () => {
  assertEquals(familyCodeOf("Pixis Van"), "PIXIS VAN");
  assertEquals(familyCodeOf("  pixis   van "), "PIXIS VAN");
  assertEquals(familyCodeOf(""), "");
});
