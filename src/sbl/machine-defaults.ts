/**
 * Controller/editor defaults decoded from the Agie hard-disk dump.
 *
 * Primary source:
 *   /NCNC/VMI/OBJC/INI/JOBED_.INI
 *
 * These are job-editor schema limits, not a complete safety model.  Keep
 * higher-level export checks in the exporter where geometry context exists.
 */
export const AGIE_JOBED_LIMITS = {
  startPoint: {
    x: { min: -9999.9999, max: 9999.9999 },
    y: { min: -9999.9999, max: 9999.9999 },
    z: { min: -9999.9999, max: 9999.9999 },
    diameter: { min: 0, max: 100, default: 5.25, agieDefault: 2 },
  },
  entry: {
    pointSelector: { min: 0, max: 99999, default: 0 },
    commonPointEntry: { default: 0.0, agieDefault: 3.0 },
    commonPointExit: { default: 3.0, agieDefault: 3.0 },
  },
} as const;

/** Observed in generated SBL samples from the dump for entry start points. */
export const AGIE_DEFAULT_STARTPOINT_PLANE = '4';

/** Observed piece strategy used by the complete sample scripts. */
export const AGIE_DEFAULT_PIECE_STRATEGY = 'EW';

/**
 * Conservative application-level clearance used to catch accidental
 * on-contour pierce points. This is not a decoded controller limit.
 */
export const MIN_PIERCE_TO_CONTOUR_CLEARANCE_MM = 0.05;
