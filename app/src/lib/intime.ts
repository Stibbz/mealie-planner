/** A request that never gets an answer (bad reception, a phone waking up) must fail in the end: others wait for it. */
export const ANSWER_MS = 60_000;
export async function inTime<T>(run: (signal: AbortSignal) => Promise<T>, ms = ANSWER_MS): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    return await run(stop.signal);
  } finally {
    clearTimeout(timer);
  }
}
