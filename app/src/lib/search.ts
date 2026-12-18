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
