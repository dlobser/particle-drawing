/** Camera conventions shared by core, engine and editor. */

/** Sensor height in mm used to turn focal length into a vertical field of view. */
export const SENSOR_HEIGHT_MM = 24;

export function fovYFromFocalLength(focalLengthMm: number): number {
  return 2 * Math.atan(SENSOR_HEIGHT_MM / 2 / Math.max(1e-3, focalLengthMm));
}

/**
 * Distance from a perspective camera to the Home Plane such that one world unit equals one pixel
 * of the project frame at that plane: visible height at distance D is frameHeight units.
 */
export function homePlaneDistance(focalLengthMm: number, frameHeightPx: number): number {
  return frameHeightPx / 2 / Math.tan(fovYFromFocalLength(focalLengthMm) / 2);
}
