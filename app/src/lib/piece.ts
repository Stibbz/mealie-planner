// What one of something is called ("1 ei", "1 snee"), for the line that says what a standard portion
// weighs. Only when the weight can be that of one piece: 100 g of eggs is a portion, not one egg.

/** Word, lightest and heaviest one piece can be, names it goes by. The last word of the name has to be one of them: tomato paste is no tomato. */
const PIECES: [string, number, number, string[]][] = [
  ['ei', 35, 80, ['ei', 'eieren', 'egg', 'eggs', 'scharreleieren', 'kippenei', 'kippeneieren']],
  ['snee', 18, 60, ['brood', 'volkorenbrood', 'tarwebrood', 'witbrood', 'roggebrood', 'zuurdesembrood', 'meergranenbrood', 'bread']],
  ['boterham', 18, 60, ['boterham', 'boterhammen']],
  ['broodje', 35, 150, ['broodje', 'broodjes']],
  ['wrap', 25, 100, ['wrap', 'wraps', 'tortilla', "tortilla's"]],
  ['cracker', 4, 25, ['cracker', 'crackers']],
  ['beschuit', 6, 15, ['beschuit', 'beschuiten']],
  ['rijstwafel', 5, 20, ['rijstwafel', 'rijstwafels']],
  ['banaan', 70, 180, ['banaan', 'bananen', 'banana', 'bananas']],
  ['appel', 80, 250, ['appel', 'appels', 'apple', 'apples']],
  ['peer', 80, 250, ['peer', 'peren']],
  ['sinaasappel', 90, 280, ['sinaasappel', 'sinaasappels']],
  ['mandarijn', 40, 120, ['mandarijn', 'mandarijnen']],
  ['kiwi', 50, 120, ['kiwi', "kiwi's"]],
  ['citroen', 60, 180, ['citroen', 'citroenen']],
  ['limoen', 40, 120, ['limoen', 'limoenen']],
  ['avocado', 80, 250, ['avocado', "avocado's"]],
  ['tomaat', 50, 180, ['tomaat', 'tomaten']],
  ['paprika', 90, 250, ['paprika', "paprika's"]],
  ['komkommer', 250, 500, ['komkommer', 'komkommers']],
  ['courgette', 150, 400, ['courgette', 'courgettes']],
  ['aubergine', 180, 450, ['aubergine', 'aubergines']],
  ['ui', 50, 180, ['ui', 'uien', 'onion', 'onions']],
  ['wortel', 40, 150, ['wortel', 'wortels']],
  ['aardappel', 50, 200, ['aardappel', 'aardappels', 'aardappelen']],
  ['teen', 2, 10, ['knoflook', 'garlic']],
  ['blokje', 4, 15, ['bouillon', 'groentebouillon', 'kippenbouillon', 'runderbouillon']],
];

/** How to ask whether something is this: "een peer", or "gewoon yoghurt" for what you don't count. */
export function askName(label: string): string {
  const l = label.trim().toLowerCase();
  const hit = PIECES.find(([one, , , names]) => names[0] === one && names.includes(l));
  return hit ? `een ${hit[0]}` : `gewoon ${l}`;
}

/** "1 ei is circa 60 g", or "1 portie is circa 150 g" when there is no word for one of it. */
export function pieceLine(label: string, grams: number): string {
  const words = label.toLowerCase().trim().split(/[\s(,]+/).filter(Boolean);
  const hit = PIECES.find(([, lo, hi, names]) => grams >= lo && grams <= hi && names.includes(words[words.length - 1] ?? ''));
  return `1 ${hit ? hit[0] : 'portie'} is circa ${(Math.round(grams * 10) / 10).toLocaleString('nl-NL')} g`;
}
