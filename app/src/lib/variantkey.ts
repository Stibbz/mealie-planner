/** "12:ah:7602" is product ah:7602 filed under food 12; a NEVO entry without a food yet is "n:120". */
const product = (key: string) => key.replace(/^n:/, '0:nevo:').replace(/^\d+:/, '');
/** The same product, also after its food was merged with another or it got a food of its own. */
export const sameVariant = (a: string, b: string) => !!a && !!b && product(a) === product(b);
