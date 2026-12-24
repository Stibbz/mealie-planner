// Forgiving search: case, accents, plurals and one typo per word are fine.
export const norm = (x: string) =>
  x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ');

function near(a: string, b: string) {
  const max = a.length >= 7 ? 2 : 1;
  if (Math.abs(a.length - b.length) > max) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) (i++, j++);
    else {
      if (++edits > max) return false;
      if (a[i + 1] === b[j]) i++;
      else if (a[i] === b[j + 1]) j++;
      else (i++, j++);
    }
  }
  return edits + (a.length - i) + (b.length - j) <= max;
}

const SYN: Record<string, string[]> = {
  vega: ['vegetarisch'],
  kippen: ['kip'],
  gehakt: ['kipgehakt', 'rundergehakt'],
  eiwit: ['eiwitrijk'],
  spaghetti: ['pasta'],
  noodles: ['noedels'],
};

export function fuzzy(q: string, ...hay: (string | undefined | null)[]) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const toks = norm(hay.filter(Boolean).join(' ')).split(/\s+/).filter(Boolean);
  return words.every((w) => {
    const alts = [w, ...(SYN[w] ?? []), w.replace(/(en|s)$/, '')];
    return alts.some((a) =>
      toks.some(
        (t) =>
          t.includes(a) ||
          (a.length >= 4 && [t, t.slice(0, a.length), t.slice(0, a.length + 1), t.slice(0, a.length + 2)].some((x) => near(a, x))),
      ),
    );
  });
}

/** Edits between two words (Levenshtein). */
function dist(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** For a search without results: the nearest word you may have meant, or null. */
export function meant(q: string, words: string[]): string | null {
  const w = norm(q).trim();
  if (w.length < 3) return null;
  let best: string | null = null;
  let least = Math.max(2, Math.floor(w.length * 0.45)) + 1;
  for (const x of new Set(words)) {
    if (x.length < 4) continue;
    const d = dist(w, norm(x).trim());
    if (d > 0 && d < least) (least = d), (best = x);
  }
  return best;
}
