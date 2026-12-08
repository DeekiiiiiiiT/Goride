/**
 * Maintenance manual reader settings — `kv_store_37f42386.key = 'maintenance_manual:settings'`.
 *
 * Same small kv_store pattern as `part_pictures_settings.ts` (which lives next to this file): one object, a
 * default for every missing field, and the worker reading it fresh on every run. Nothing here is compiled
 * into the code, so which reader reads the pages can be changed without a deploy.
 *
 * `manual_reader` is one of the two page readers:
 *   - "deepseek" — DeepSeek (docs/maintenance-enterprise-rebuild-review.md B4). The default.
 *   - "gemini"   — Gemini, the original reader, and the backup a failed DeepSeek page falls back to.
 */
import * as kv from "./kv_store.tsx";

export const MANUAL_SETTINGS_KEY = "maintenance_manual:settings";

export type ManualReaderName = "deepseek" | "gemini";

export type ManualSettingsKv = {
  /** Which reader reads the pages. Default "deepseek"; anything else falls back to the default. */
  manual_reader?: string | null;
  /**
   * Step 3: may Roam put a proved waiting value live by itself? OFF unless it is stored as true. Read fresh by the
   * worker and by the admin routes, the same way `manual_reader` is; the dry run works whether it is on or off.
   */
  auto_approve?: boolean | null;
  /**
   * Plan F (8 Dec 2026): the final checker. "dry" (the default) only writes what it would do to mm_final_log;
   * "on" approves, fixes and closes; "off" stops it. Only works while auto_approve is on.
   */
  final_check?: string | null;
  /** Plan G1 (8 Dec 2026): the final checker's pass over a book's waiting service-schedule rules. Same words as final_check. */
  final_rules?: string | null;
  /** Plan G2 (8 Dec 2026): versions a book prints that Dominion's car catalogue lacks are added from the book. */
  final_cars?: string | null;
};

export type ManualSettings = {
  manual_reader: ManualReaderName;
  auto_approve: boolean;
  final_check: FinalCheckMode;
  final_rules: FinalCheckMode;
  final_cars: FinalCheckMode;
};

export type FinalCheckMode = "off" | "dry" | "on";

export const DEFAULT_MANUAL_SETTINGS: ManualSettings = {
  manual_reader: "deepseek",
  auto_approve: false,
  final_check: "dry",
  final_rules: "dry",
  final_cars: "dry",
};

function readerName(raw: unknown): ManualReaderName {
  const text = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return text === "gemini" || text === "deepseek" ? text : DEFAULT_MANUAL_SETTINGS.manual_reader;
}

/** Only the literal true turns the decide step on: a string, a 1 or a stale value never does. */
function autoApprove(raw: unknown): boolean {
  return raw === true;
}

/** Plan F: only the exact words "on" / "off" change the final checker; anything else is the safe "dry". */
export function finalCheckMode(raw: unknown): FinalCheckMode {
  const text = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return text === "on" || text === "off" ? text : "dry";
}

/** Merge a stored object over the defaults. A missing, blank or unknown reader is the default, never an error. */
export function mergeManualSettings(raw: ManualSettingsKv | null | undefined): ManualSettings {
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    manual_reader: readerName(base.manual_reader),
    auto_approve: autoApprove(base.auto_approve),
    final_check: finalCheckMode(base.final_check),
    final_rules: finalCheckMode(base.final_rules),
    final_cars: finalCheckMode(base.final_cars),
  };
}

/**
 * Read the setting for one worker run. A kv hiccup must not stop the reader: it answers the default and the
 * page still gets read (with the default reader), instead of the whole run failing.
 */
export async function loadManualSettings(): Promise<ManualSettings> {
  // Tests only (same shape as maintenance_manual_storage's setManualStorageEnabledForTests): answer these without kv.
  if (settingsForTests != null) return { ...settingsForTests };
  try {
    const raw = await kv.get(MANUAL_SETTINGS_KEY);
    return mergeManualSettings(
      raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as ManualSettingsKv) : {},
    );
  } catch (err) {
    console.warn("[maintenance-manual-settings] settings unreadable, using the default reader", err);
    return { ...DEFAULT_MANUAL_SETTINGS };
  }
}

/** Save a patch over the stored settings (used by the settings route; never by the worker). */
export async function saveManualSettings(patch: Partial<ManualSettingsKv>): Promise<ManualSettings> {
  const current = settingsForTests ?? await loadManualSettings();
  const next = mergeManualSettings({ ...current, ...patch });
  if (settingsForTests != null) {
    settingsForTests = next;
    return { ...next };
  }
  await kv.set(MANUAL_SETTINGS_KEY, next);
  return next;
}

let settingsForTests: ManualSettings | null = null;

/** Tests only: make load/save answer this object instead of the kv store. `null` restores the real store. */
export function setManualSettingsForTests(
  value: (Omit<ManualSettings, "final_check" | "final_rules" | "final_cars"> & Partial<Pick<ManualSettings, "final_check" | "final_rules" | "final_cars">>) | null,
): void {
  settingsForTests = value ? { final_check: "dry", final_rules: "dry", final_cars: "dry", ...value } : null;
}
