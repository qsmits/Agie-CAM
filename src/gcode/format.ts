// Width of the value field after the axis letter: matches
// pre_decimals(3) + '.' + post_decimals(6) = 10 in the .cfg.
// Field widens past 10 chars when |v| >= 100 (negative) or >= 1000 (positive);
// this is cosmetic only (controller parses on whitespace).
const VALUE_WIDTH = 10;
const FRACTION_DIGITS = 6;

export function formatValue(v: number): string {
  // Normalise -0 to 0 so we never emit "-0.000000".
  const n = Object.is(v, -0) ? 0 : v;
  let s = n.toFixed(FRACTION_DIGITS);
  // Small negatives that round to zero ("-0.000000") become "0.000000".
  if (s.startsWith('-') && parseFloat(s) === 0) s = s.slice(1);
  return s.length >= VALUE_WIDTH ? s : ' '.repeat(VALUE_WIDTH - s.length) + s;
}

export function formatAxis(letter: 'X' | 'Y' | 'I' | 'J', v: number): string {
  return letter + formatValue(v);
}
