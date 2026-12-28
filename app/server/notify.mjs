// Tells you about a problem, before someone in the house does: posts a line of text to NOTIFY_URL
// (an ntfy topic, or anything that takes plain text). Only what went wrong and where, never what
// someone sent. The same problem is told once an hour at most.
const HOUR = 3600_000;

export function createNotify(url, { send = fetch, now = Date.now } = {}) {
  const told = new Map();
  return async (problem) => {
    if (!url || now() - (told.get(problem) ?? -HOUR) < HOUR) return false;
    told.set(problem, now());
    try {
      const r = await send(url, { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8', Title: 'Foodplanner' }, body: problem, signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`answered ${r.status}`);
      return true;
    } catch (e) {
      told.delete(problem);
      console.error('notification not sent:', e.message);
      return false;
    }
  };
}

/** Says it when Mealie has been away for two checks in a row, and when it is back. */
export function createWatch(check, notify) {
  let misses = 0;
  return async () => {
    const ok = await check().catch(() => false);
    if (!ok) {
      if (++misses === 2) await notify('Mealie is niet bereikbaar voor Foodplanner.');
      return;
    }
    if (misses >= 2) await notify('Mealie is weer bereikbaar voor Foodplanner.');
    misses = 0;
  };
}
