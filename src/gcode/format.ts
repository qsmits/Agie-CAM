import { getProfile, type Profile } from './profile';

// Width used by the 'aligned' padding mode.  Three integer digits + '.' +
// six fractional digits = 10.  Field widens past 10 chars when |v| >= 100
// (negative) or >= 1000 (positive); this is cosmetic only (controller
// parses on whitespace).
const ALIGNED_VALUE_WIDTH = 10;

// When 'trimmed' fractional-digits mode is requested we format at this many
// digits first and then strip trailing zeros.  5 is the max precision in the
// corpus (spec field format m6p655: ±6 integer digits, 5 decimals).
const TRIMMED_HIGH_PRECISION = 5;

/** Format the absolute-magnitude numeric body according to the profile's
 *  fractional-digits policy.  Returns the body (no sign) and whether the
 *  source value was negative after rounding. */
function renderBody(v: number, profile: Profile): { body: string; negative: boolean } {
  // Normalise -0 to 0 so we never emit "-0.000000".
  const n = Object.is(v, -0) ? 0 : v;

  let s: string;
  if (profile.coordFractionalDigits === 'trimmed') {
    s = n.toFixed(TRIMMED_HIGH_PRECISION);
    // Drop trailing zeros after the decimal point, but always keep at least
    // one decimal digit so integers render as "1.0" rather than "1".  This
    // matches the controller's own emitted samples (e.g. "J1.0", "I0.339").
    if (s.includes('.')) {
      s = s.replace(/0+$/, '');
      if (s.endsWith('.')) s += '0';
    }
  } else {
    s = n.toFixed(profile.coordFractionalDigits);
  }

  // Small negatives that round to zero ("-0.000000") become positive zero.
  if (s.startsWith('-') && parseFloat(s) === 0) s = s.slice(1);

  const negative = s.startsWith('-');
  const body = negative ? s.slice(1) : s;
  return { body, negative };
}

/**
 * Format a coordinate value (no axis letter) per the profile.
 *
 *  - 'aligned' padding: a 10-char right-justified field.  Positives are
 *    unsigned (the leading-space pad does the alignment work) regardless of
 *    `positiveSign`.  Negatives are prefixed with '-' before padding.  When
 *    the body alone already exceeds the column width the field widens (e.g.
 *    `formatValue(1000)` → `'1000.000000'`, `formatValue(-100)` →
 *    `'-100.000000'`).
 *
 *  - 'compact' padding: no leading spaces.  Positives get the prefix the
 *    profile asks for (none / leading-space / literal '+'); negatives get
 *    '-'.  Example: `25` → `'25.0'`, `-10` → `'-10.0'`.
 */
export function formatValue(v: number, profile: Profile = getProfile(null)): string {
  // Never let NaN/Infinity reach a machine file — fail the export instead.
  if (!Number.isFinite(v)) {
    throw new Error(`Non-finite coordinate value in G-code output: ${v}`);
  }
  const { body, negative } = renderBody(v, profile);

  if (profile.coordPadding === 'aligned') {
    // Negative => '-' + body; positive => bare body.  Left-pad with spaces
    // to the column width.  Body alone may already exceed the width.
    const signed = negative ? '-' + body : body;
    return signed.length >= ALIGNED_VALUE_WIDTH
      ? signed
      : ' '.repeat(ALIGNED_VALUE_WIDTH - signed.length) + signed;
  }

  // 'compact'
  if (negative) return '-' + body;
  switch (profile.positiveSign) {
    case 'space': return ' ' + body;
    case 'plus':  return '+' + body;
    case 'none':
    default:      return body;
  }
}

export function formatAxis(
  letter: 'X' | 'Y' | 'I' | 'J',
  v: number,
  profile: Profile = getProfile(null),
): string {
  return letter + formatValue(v, profile);
}
