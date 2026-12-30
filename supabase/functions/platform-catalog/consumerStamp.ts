/** When each app last read the catalogue. Once in five minutes says as much as every single read, without a write for each. */
const EVERY = 5 * 60_000;

/** `save` must only change a row older than `before`: other copies of this function keep their own memory. */
export function consumerStamp(save: (app: string, now: string, before: string) => Promise<void>, clock: () => number = Date.now) {
  const last = new Map<string, number>();
  return async (app: string): Promise<boolean> => {
    const now = clock();
    if (now - (last.get(app) ?? -Infinity) < EVERY) return false;
    last.set(app, now);
    try {
      await save(app, new Date(now).toISOString(), new Date(now - EVERY).toISOString());
      return true;
    } catch (err) {
      last.delete(app);
      console.error("catalog sync stamp failed", err instanceof Error ? err.message : err);
      return false;
    }
  };
}
