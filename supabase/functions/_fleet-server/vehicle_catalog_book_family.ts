/**
 * The model family of a car a book adds without a model code (BU-ENG-35).
 *
 * `resolve_vehicle_catalog_links` builds a car's family from a printed model code (型式), and the Pixis Van book
 * prints none at all — so its car would be created with no family and the book could never be put on it.
 *
 * This is the same rule that function applies for a printed code, with the book's model standing in for the code: the
 * family is looked up by maker + code, and created with `(code, label, maker)` when it is not there. The label is the
 * book's own make and model ("Toyota Pixis Van"), which is the name the owner reads on the book's row.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** "Pixis Van" → "PIXIS VAN": the family's code when the book prints no model code. */
export function familyCodeOf(model: string): string {
  return String(model ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

/** `ilike` reads `%` and `_` as wildcards; a model name is a plain name, so they are escaped. */
function likeExact(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * The id of the family for a book's make and model, created when no family carries it yet. Null when the book names
 * no make or no model: a family with no name is no family.
 */
export async function ensureBookModelFamily(
  supabase: SupabaseClient,
  make: string,
  model: string,
): Promise<string | null> {
  const maker = String(make ?? "").trim();
  const code = familyCodeOf(model);
  const name = String(model ?? "").replace(/\s+/g, " ").trim();
  if (!maker || !code) return null;

  const find = async (): Promise<string | null> => {
    const { data, error } = await supabase
      .from("vehicle_platform")
      .select("id")
      .eq("maker", maker)
      .ilike("code", likeExact(code))
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    const id = (data as { id?: string } | null)?.id;
    return id ? String(id) : null;
  };

  const found = await find();
  if (found) return found;

  const { data: inserted, error: insertError } = await supabase
    .from("vehicle_platform")
    .insert({ code, label: `${maker} ${name}`.trim(), maker })
    .select("id")
    .single();
  if (insertError) {
    // Two creates at once: the unique `(maker, code)` index keeps one family, and this reads it.
    if (String((insertError as { code?: string }).code ?? "") === "23505") return find();
    throw insertError;
  }
  const id = (inserted as { id?: string } | null)?.id;
  return id ? String(id) : null;
}
