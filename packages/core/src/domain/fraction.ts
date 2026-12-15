/** Exact fractions, so 1/3 cup is still exactly 1/3 cup after scaling up and back down. */
export interface Fraction {
  num: number;
  den: number;
}

function gcd(a: number, b: number): number {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}

export function fraction(num: number, den = 1): Fraction {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num <= 0 || den <= 0) {
    throw new RangeError(`Not a positive fraction: ${num}/${den}`);
  }
  const d = gcd(num, den);
  return { num: num / d, den: den / d };
}

/** Accepts a decimal such as 0.5 or 1.25, taken at face value (0.333 is 333/1000, not 1/3), to 9 places. */
export function toFraction(value: number | Fraction): Fraction {
  if (typeof value !== "number") return fraction(value.num, value.den);
  let den = 1;
  while (!Number.isInteger(Number((value * den).toPrecision(15))) && den < 1e9) den *= 10;
  return fraction(Math.round(value * den), den);
}

export function multiply(a: Fraction, b: Fraction): Fraction {
  // Cancel before multiplying to keep the intermediate values small.
  const x = fraction(a.num, b.den);
  const y = fraction(b.num, a.den);
  return fraction(x.num * y.num, x.den * y.den);
}

export function invert(f: Fraction): Fraction {
  return fraction(f.den, f.num);
}
