export type LatLng = [number, number];

/** The server moves ships once per second. */
const UPDATE_SECONDS = 1;

/** How far above its real speed a marker may go to catch up after a delay. */
const CATCH_UP = 1.2;

/** A marker further behind than this has missed updates and is repositioned. */
const RESYNC_SECONDS = 10;

/** Flat-earth distance in nautical miles; accurate enough for short legs. */
export function distanceNm(a: LatLng, b: LatLng): number {
  const midLat = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  return Math.hypot(b[0] - a[0], (b[1] - a[1]) * Math.cos(midLat)) * 60;
}

/** Nautical miles sailed per real second. */
export function realSpeed(knots: number, timeScale: number): number {
  return (knots * timeScale) / 3600;
}

/**
 * Speed (nm per real second) at which a marker should cover `distance` so that
 * it arrives as the next update is due, without outrunning the ship. Returns
 * null if the marker should be placed directly instead.
 */
export function glideSpeed(distance: number, shipSpeed: number): number | null {
  if (distance > shipSpeed * RESYNC_SECONDS) return null;
  return Math.min(distance / UPDATE_SECONDS, shipSpeed * CATCH_UP);
}

/** The point `step` nautical miles from `from` towards `to`, never past it. */
export function moveTowards(from: LatLng, to: LatLng, step: number): LatLng {
  const distance = distanceNm(from, to);
  if (step >= distance) return to;
  const ratio = step / distance;
  return [
    from[0] + (to[0] - from[0]) * ratio,
    from[1] + (to[1] - from[1]) * ratio,
  ];
}
