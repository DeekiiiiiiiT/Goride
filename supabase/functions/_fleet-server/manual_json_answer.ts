/**
 * R5-02 (Step 5a item 5): ONE tolerant reader for the JSON a model answers with.
 *
 * Both readers — the document reader (`maintenance_manual_identify.ts`) and the page readers
 * (`maintenance_manual_reader.ts`) — used to call `JSON.parse` on the model's whole answer. An answer that put a
 * sentence before the object (or after it) failed with "Unexpected non-whitespace character after JSON", and the
 * owner saw "Could not read" on an upload (the two `toyoacedump` files, 4 Dec).
 *
 * The rules here are the ones the owner asked for:
 *   - take the FIRST complete JSON object (a code fence, a sentence before it or a note after it are ignored);
 *   - when a SECOND complete object follows, the answer holds more than one answer — for a document that means the file
 *     is more than one book, and it is never silently read as the first one: "This file looks like more than one book.
 *     Split it and upload each book.";
 *   - an answer with no complete object is not JSON, and the caller turns that into its own retry / fallback.
 *
 * Nothing here touches the DB or a provider: it is a pure function over the text.
 */

/** The words the upload card shows when a file holds more than one book. */
export const MORE_THAN_ONE_BOOK_MESSAGE =
  "This file looks like more than one book. Split it and upload each book.";

/** The model's answer is not one JSON value (nothing to read, a broken object, or more than one answer). */
export class JsonAnswerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JsonAnswerError";
  }
}

/**
 * The answer held more than one JSON object. For a document that is more than one book (the upload card says so); a
 * page reader treats it as a confused read and asks again.
 */
export class MoreThanOneBookError extends JsonAnswerError {
  constructor() {
    super(MORE_THAN_ONE_BOOK_MESSAGE);
    this.name = "MoreThanOneBookError";
  }
}

/** How many openers are tried before the text is given up as "no JSON here". */
const MAX_STARTS = 20;

/**
 * The first complete JSON value in the text and the index just past it, or null when there is none.
 *
 * The scanner walks the text character by character, so a `}` inside a string ("the } key") never ends the object, and
 * a `{` inside a value never starts a new one. A candidate that does not parse (a truncated object, an unbalanced
 * brace) is dropped and the search moves to the next opener: a model that prints `{oops} {"rows":[...]}` still answers.
 */
export function firstJsonValue(text: string): { value: unknown; end: number } | null {
  const src = String(text ?? "");
  let tried = 0;
  let start = nextOpener(src, 0);
  while (start >= 0) {
    if (++tried > MAX_STARTS) return null;
    const end = endOfJsonValue(src, start);
    if (end > 0) {
      try {
        return { value: JSON.parse(src.slice(start, end)) as unknown, end };
      } catch {
        // A balanced but invalid value (`{not json}`): try the next opener.
      }
    }
    // Not a complete value from here (a truncated object, or an opener that is prose): try the next one.
    start = nextOpener(src, start + 1);
  }
  return null;
}

/** The next '{' or '[' at or after `from`, or -1. */
function nextOpener(src: string, from: number): number {
  for (let i = from; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "{" || ch === "[") return i;
  }
  return -1;
}

/** The index just past the JSON value starting at `start` ('{' or '['), or -1 when it never closes. */
function endOfJsonValue(src: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{" || ch === "[") {
      depth += 1;
    } else if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth === 0) return i + 1;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

/** The next complete JSON value after `from`, used only to answer "is there a second answer?". */
function nextJsonValue(src: string, from: number): { value: unknown; end: number } | null {
  const tail = src.slice(from);
  return firstJsonValue(tail);
}

/** Every complete top-level JSON object in the text, in order (at most 200); a non-object value ends the list. */
function allJsonObjects(src: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  let from = 0;
  while (out.length < 200) {
    const next = nextJsonValue(src, from);
    if (!next) break;
    const v = next.value;
    if (!v || typeof v !== "object" || Array.isArray(v)) break;
    out.push(v as Record<string, unknown>);
    from += next.end;
  }
  return out;
}

/**
 * Read the model's answer as one JSON value.
 *
 * `moreThanOneBook` (default true) is the document reader's rule: a second complete object means the file holds more
 * than one book, and that message is the one the upload card shows. A page reader passes false: a second object is
 * still an answer it cannot use, but it is a bad page read, not another book.
 */
export function readJsonAnswer(raw: string, opts: { moreThanOneBook?: boolean } = {}): unknown {
  const text = String(raw ?? "").trim();
  if (!text) throw new JsonAnswerError("The answer was empty.");

  const first = firstJsonValue(text);
  if (!first) {
    // Not one object with a note around it: the whole text is the answer of an older / plainer caller (a list, a
    // number). Try it as it stands, and say plainly that it is not JSON when it is not.
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new JsonAnswerError("The answer held no complete JSON value.");
    }
  }

  const second = nextJsonValue(text, first.end);
  // Claude review (4 Dec): only a second answer of the SAME shape counts — an object sharing at least one key with
  // the first ({"make":…} twice). A note after the answer that happens to hold "[1]" or "{}" is not another book.
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const sameShape = !!second && isObject(first.value) && isObject(second.value) &&
    Object.keys(second.value).some((key) => key in (first.value as Record<string, unknown>));
  if (second && sameShape) {
    if (opts.moreThanOneBook === false) {
      // Live 4 Dec 12:44: Gemini answered a page's second read as several objects one after another instead of one
      // list. For a PAGE that is one answer in pieces: join them (pieces that each carry lists — `specs`, `rows`,
      // `type_codes` — get each list joined; plain row objects → one array). Anything else is a confused answer.
      const parts = allJsonObjects(text);
      const hasList = (v: Record<string, unknown>) => Object.values(v).some(Array.isArray);
      if (parts.length > 1 && parts.every(hasList)) {
        const joined: Record<string, unknown> = { ...parts[0] };
        for (const part of parts.slice(1)) {
          for (const [key, value] of Object.entries(part)) {
            if (Array.isArray(value)) {
              joined[key] = [...(Array.isArray(joined[key]) ? joined[key] as unknown[] : []), ...value];
            } else if (!(key in joined)) {
              joined[key] = value;
            }
          }
        }
        return joined;
      }
      if (parts.length > 1 && parts.every((p) => !hasList(p))) return parts;
      throw new JsonAnswerError("The reader answered with more than one JSON object.");
    }
    throw new MoreThanOneBookError();
  }

  return first.value;
}
