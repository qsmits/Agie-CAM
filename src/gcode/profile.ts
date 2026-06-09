/**
 * Post-processor profile: a bundle of formatting decisions that customise
 * the .iso emitter.
 *
 * The single built-in profile, `agie-classic`, matches the dominant ISO
 * format the controller already accepts: compact coordinates with trimmed
 * trailing zeros, N0001 step-1 sequence numbers (zero-padded to 4 digits),
 * an optional `( WORKNAME.ISO )` comment header, and a ` ;` (space-before-
 * semicolon) line terminator.  This is the format used by ~92% of the
 * production ISO files captured from the previous owner's workflow.
 *
 * Adding a new profile is a single-file change: extend the PROFILES table.
 */
export type Profile = {
  id: string;
  name: string;          // human label for the dropdown
  description: string;   // tooltip / help dialog blurb

  // Sequence-number formatting --------------------------------------------
  seqStart: number;       // first N-number
  seqStep: number;        // increment between lines
  seqPad: number;         // zero-padding width (0 = none, 4 = N0001)

  // Header ----------------------------------------------------------------
  leadingBlankLine: boolean;
  /** Optional comment line emitted at the top.  `{workname}` is replaced
   *  with the geometry filename stem. Parenthesized headers get corpus-style two-space padding; parens inside the workname are stripped. */
  headerComment?: string;

  // Coordinate formatting (used by formatAxis / formatValue) -------------
  coordPadding: 'aligned' | 'compact';
  coordFractionalDigits: number | 'trimmed';
  positiveSign: 'space' | 'none' | 'plus';

  // Statement terminator: e.g. ';\n', ' ;\n', '; \n' ----------------------
  terminator: string;
};

export const PROFILES: Record<string, Profile> = {
  'agie-classic': {
    id: 'agie-classic',
    name: 'Agie Classic',
    description:
      'Matches the dominant ISO format the AGIE controller is used to ' +
      'accepting from this machine\'s installed CAM toolchain.  Optional ' +
      '"( WORKNAME.ISO )" comment header, N-numbers start at N0001 and ' +
      'step by 1 (zero-padded to 4 digits), coordinates are compact with ' +
      'trailing zeros trimmed, positives carry no sign, lines end with " ;".',
    seqStart: 1,
    seqStep: 1,
    seqPad: 4,
    leadingBlankLine: false,
    headerComment: '( {workname}.ISO )',
    coordPadding: 'compact',
    coordFractionalDigits: 'trimmed',
    positiveSign: 'none',
    terminator: ' ;\r\n',
  },
};

export const DEFAULT_PROFILE_ID = 'agie-classic';

/** Look up a profile by id, falling back to the default if unknown.
 *  Safe for display contexts (settings panels, dropdowns). */
export function getProfile(id: string | undefined | null): Profile {
  if (id && PROFILES[id]) return PROFILES[id];
  return PROFILES[DEFAULT_PROFILE_ID];
}

/**
 * Strict variant for export contexts.
 * Unknown profile id → throws an Error so buildFiles surfaces it as an
 * export error rather than silently using the wrong ISO format.
 */
export function getProfileStrict(id: string | undefined | null): Profile {
  if (id && PROFILES[id]) return PROFILES[id];
  if (!id) {
    return PROFILES[DEFAULT_PROFILE_ID];
  }
  throw new Error(
    `post-processor profile '${id}' not found — check the Piece Setup ` +
    `dropdown.  Known profiles: ${Object.keys(PROFILES).join(', ')}.`,
  );
}
