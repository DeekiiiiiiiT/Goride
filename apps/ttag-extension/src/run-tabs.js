/**
 * "Open T-Tag again": bring the active run's T-Tag tab back to the front, or
 * recreate its sign-in tab if the fleet closed it. No run means no tab.
 */
export async function openOrFocusRunTab({
  tabs,
  windows,
  run,
  saveState,
  onTabChanged,
  startUrl,
}) {
  if (!run) return { ok: true, opened: false };

  if (run.ttagTabId != null) {
    let existing = null;
    try {
      existing = await tabs.get(run.ttagTabId);
    } catch (_) {
      existing = null;
    }
    if (existing && existing.id != null) {
      await tabs.update(existing.id, { active: true });
      if (windows?.update && existing.windowId != null) {
        try {
          await windows.update(existing.windowId, { focused: true });
        } catch (_) {
          /* the tab is already active; focusing its window is best effort */
        }
      }
      return { ok: true, opened: true, reused: true };
    }
  }

  const tab = await tabs.create({ url: startUrl || run.ttagOrigin + '/sign-in', active: true });
  if (!tab || tab.id == null) return { ok: false, code: 'TAB_FAILED' };
  run.ttagTabId = tab.id;
  await saveState();
  onTabChanged?.();
  return { ok: true, opened: true, reused: false };
}
