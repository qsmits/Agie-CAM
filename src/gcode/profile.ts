/**
 * Post-processor profile: a bundle of formatting decisions that customise
 * the .iso emitter for different downstream consumers / look-and-feel.
 *
 * The default `dxf2gcode` profile reproduces — byte-identical — the output
 * the user's friend has been generating with dxf2gcode + the bundled .cfg
 * (see reference/dxf2gcode-agie.cfg and reference/testprogramma.iso).
 *
 * The `esprit` profile mimics the Esprit-generated samples from the OS/2
 * dump (reference/sample-machine-ISOAK600.iso et al.): tighter line layout,
 * trimmed decimals, four-digit zero-padded sequence numbers, an optional
 * `( WORK.ISO )` comment header, and a ` ;` (space-before-semicolon) line
 * terminator.
 *
 * Adding a new profile is a single-file change: extend the PROFILES table.
 */
export type Profile = {
  id: string;
  name: string;          // human label for the dropdown
  description: string;   // tooltip / help dialog blurb

  // Sequence-number formatting --------------------------------------------
  seqStart: number;       // first N-number (e.g. 5 for dxf2gcode, 1 for Esprit)
  seqStep: number;        // increment between lines (2 vs 1)
  seqPad: number;         // zero-padding width (0 = none, 4 = N0001)

  // Header ----------------------------------------------------------------
  leadingBlankLine: boolean;
  /** Optional comment line emitted at the top.  `{workname}` is replaced
   *  with the geometry filename stem. */
  headerComment?: string;

  // Coordinate formatting (used by formatAxis / formatValue) -------------
  coordPadding: 'aligned' | 'compact';
  coordFractionalDigits: number | 'trimmed';
  positiveSign: 'space' | 'none' | 'plus';

  // Statement terminator: e.g. ';\n', ' ;\n', '; \n' ----------------------
  terminator: string;
};

export const PROFILES: Record<string, Profile> = {
  dxf2gcode: {
    id: 'dxf2gcode',
    name: 'dxf2gcode (Agie classic)',
    description:
      'Matches the dxf2gcode + Agie .cfg output (reference/testprogramma.iso). ' +
      'N-numbers start at N5 and step by 2, axis fields are right-justified to ' +
      '10 characters with 6 fractional digits, positives get a leading space, ' +
      'and every line is terminated with "; ".',
    seqStart: 5,
    seqStep: 2,
    seqPad: 0,
    leadingBlankLine: true,
    coordPadding: 'aligned',
    coordFractionalDigits: 6,
    positiveSign: 'space',
    terminator: '; \n',
  },
  esprit: {
    id: 'esprit',
    name: 'Esprit',
    description:
      'Mimics the Esprit-generated samples from the machine dump ' +
      '(reference/sample-machine-ISOAK600.iso). Optional "( WORK.ISO )" ' +
      'comment header, N-numbers start at N0001 and step by 1 (zero-padded ' +
      'to 4 digits), coordinates are compact with trailing zeros trimmed, ' +
      'positives carry no sign, and lines end with " ;".',
    seqStart: 1,
    seqStep: 1,
    seqPad: 4,
    leadingBlankLine: false,
    headerComment: '( {workname}.ISO )',
    coordPadding: 'compact',
    coordFractionalDigits: 'trimmed',
    positiveSign: 'none',
    terminator: ' ;\n',
  },
};

export const DEFAULT_PROFILE_ID = 'dxf2gcode';

/** Look up a profile by id, falling back to the default if unknown. */
export function getProfile(id: string | undefined | null): Profile {
  if (id && PROFILES[id]) return PROFILES[id];
  return PROFILES[DEFAULT_PROFILE_ID];
}
