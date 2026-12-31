// What a unit in a recipe weighs, in grams (a millilitre counts as a gram).
export const UNIT_G: Record<string, number> = {
  g: 1, gr: 1, gram: 1, grammen: 1, grams: 1, kg: 1000, kilo: 1000, kilogram: 1000, mg: 0.001, ons: 100, pond: 500,
  oz: 28.35, ounce: 28.35, ounces: 28.35, lb: 454, lbs: 454, pound: 454, pounds: 454,
  ml: 1, milliliter: 1, cl: 10, centiliter: 10, dl: 100, deciliter: 100, l: 1000, liter: 1000, liters: 1000,
  el: 15, eetlepel: 15, eetlepels: 15, tbsp: 15, tablespoon: 15, tablespoons: 15,
  tl: 5, theelepel: 5, theelepels: 5, tsp: 5, teaspoon: 5, teaspoons: 5, kl: 2.5, koffielepel: 2.5, koffielepels: 2.5,
  kop: 240, koppen: 240, kopje: 240, kopjes: 240, cup: 240, cups: 240,
  snufje: 0.5, snufjes: 0.5, snuf: 0.5, pinch: 0.5, mespunt: 1, mespuntje: 1, scheutje: 10, scheutjes: 10, scheut: 15,
  // One of something small, that would otherwise count as a 100 g piece.
  teen: 4, teentje: 4, teentjes: 4, tenen: 4, clove: 4, cloves: 4, takje: 1, takjes: 1, blaadje: 1, blaadjes: 1,
  handje: 30, handjes: 30, handvol: 30, handful: 30,
};
/** Null: no weight of its own, so it counts per piece. */
export function unitGrams(unit: string): number | null {
  const u = unit.trim().toLowerCase().replace(/\.$/, '');
  return Object.prototype.hasOwnProperty.call(UNIT_G, u) ? UNIT_G[u] : null;
}
