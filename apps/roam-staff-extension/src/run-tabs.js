/**
 * "Open again": bring the active run's JAA tab back to the front, or reopen
 * the report page if staff closed it. No run means no tab.
 * (Same rule as apps/ttag-extension/src/run-tabs.js, with the JAA report page.)
 */
export async function openOrFocusRunTab({ tabs, windows, run, url, saveState, onTabChanged }) {
  if (!run) return { ok: true, opened: false };

  if (run.jaaTabId != null) {
    let existing = null;
    try {
      existing = await tabs.get(run.jaaTabId);
    } catch (_) {
      existing = null;
    }
    if (existing && existing.id != null) {
      await tabs.update(existing.id, { active: true });
      if (windows?.update && existing.windowId != null) {
        try { await windows.update(existing.windowId, { focused: true }); } catch (_) { /* best effort */ }
      }
      return { ok: true, opened: true, reused: true };
    }
  }

  const tab = await tabs.create({ url, active: true });
  if (!tab || tab.id == null) return { ok: false, code: 'TAB_FAILED' };
  run.jaaTabId = tab.id;
  await saveState();
  onTabChanged?.();
  return { ok: true, opened: true, reused: false };
}
