import * as turf from '@turf/turf';

export interface LatLngInput {
  lat: number;
  lng?: number;
  long?: number;
}

export function createSafetyBuffer(
  leafletPolygonCoords: LatLngInput[],
  bufferRadiusKm = 0.2,
): [number, number][] {
  // 1. Map to standard number array (No 'any' used here)
  const geoJsonCoords: number[][] = leafletPolygonCoords.map((c) => {
    const lng = c.lng !== undefined ? c.lng : c.long;
    if (lng === undefined) {
      throw new Error('Invalid coordinate: missing longitude.');
    }
    return [lng, c.lat];
  });

  // 2. GeoJSON polygons must be closed
  const firstPoint = geoJsonCoords[0];
  const lastPoint = geoJsonCoords[geoJsonCoords.length - 1];
  if (firstPoint[0] !== lastPoint[0] || firstPoint[1] !== lastPoint[1]) {
    geoJsonCoords.push([...firstPoint]);
  }

  // FIX 1: Removed the extra brackets!
  // turf.polygon expects an array of rings. [geoJsonCoords] is exactly one ring.
  const poly = turf.polygon([geoJsonCoords]);

  // 3. Create the buffer
  const buffered = turf.buffer(poly, bufferRadiusKm, { units: 'kilometers' });

  if (!buffered || !buffered.geometry) {
    throw new Error('Failed to generate a safety buffer.');
  }

  // FIX 2: Instead of forcing a type cast that breaks across Turf versions,
  // we use a Type Guard. This perfectly satisfies TypeScript.
  if (buffered.geometry.type !== 'Polygon') {
    throw new Error('Buffered geometry is not a simple Polygon.');
  }

  // Because of the check above, TS now guarantees this is a Position[][]
  const newCoords = buffered.geometry.coordinates[0];

  // FIX 3: Explicitly type the return of the map function to satisfy ESLint's no-unsafe-return
  return newCoords.map((coord: number[]): [number, number] => {
    return [coord[1], coord[0]];
  });
}

/**
 * Calculates the great-circle distance between two lat/lng coordinates in kilometers using Turf.
 */
export function calculateDistanceKm(
  coord1: LatLngInput,
  coord2: LatLngInput,
): number {
  const lng1 = coord1.lng !== undefined ? coord1.lng : coord1.long;
  const lng2 = coord2.lng !== undefined ? coord2.lng : coord2.long;
  if (lng1 === undefined || lng2 === undefined) {
    throw new Error('Invalid coordinates: missing longitude.');
  }
  const from = turf.point([lng1, coord1.lat]);
  const to = turf.point([lng2, coord2.lat]);
  return turf.distance(from, to, { units: 'kilometers' });
}

/**
 * Checks if a point (lat/lng) is within a polygonal zone using Turf.
 */
export function isPointInZone(
  point: LatLngInput,
  polygonCoords: LatLngInput[],
): boolean {
  if (!polygonCoords || polygonCoords.length < 3) {
    return false;
  }
  const ptLng = point.lng !== undefined ? point.lng : point.long;
  if (ptLng === undefined) {
    throw new Error('Invalid point: missing longitude.');
  }
  const pt = turf.point([ptLng, point.lat]);

  const geoJsonCoords: number[][] = polygonCoords.map((c) => {
    const lng = c.lng !== undefined ? c.lng : c.long;
    if (lng === undefined) {
      throw new Error('Invalid polygon coordinate: missing longitude.');
    }
    return [lng, c.lat];
  });

  const firstPoint = geoJsonCoords[0];
  const lastPoint = geoJsonCoords[geoJsonCoords.length - 1];
  if (firstPoint[0] !== lastPoint[0] || firstPoint[1] !== lastPoint[1]) {
    geoJsonCoords.push([...firstPoint]);
  }

  const poly = turf.polygon([geoJsonCoords]);
  return turf.booleanPointInPolygon(pt, poly);
}

/** A [lat, lng] pair, the format used for paths, ports and grid polygons. */
export type LatLngTuple = [number, number];

/** Ray-casting test for a [lat, lng] point against a [lat, lng] ring. */
export function isPointInRing(
  [lat, lng]: LatLngTuple,
  ring: LatLngTuple[],
): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [latI, lngI] = ring[i];
    const [latJ, lngJ] = ring[j];
    if (
      latI > lat !== latJ > lat &&
      lng < ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/** True if the segment a-b crosses any edge of the ring. */
export function segmentCrossesRing(
  a: LatLngTuple,
  b: LatLngTuple,
  ring: LatLngTuple[],
): boolean {
  const side = (p: LatLngTuple, q: LatLngTuple, r: LatLngTuple) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const c = ring[j];
    const d = ring[i];
    if (
      side(a, b, c) * side(a, b, d) < 0 &&
      side(c, d, a) * side(c, d, b) < 0
    ) {
      return true;
    }
  }
  return false;
}

/** True if any part of the segment a-b lies inside the ring. */
export function segmentTouchesArea(
  a: LatLngTuple,
  b: LatLngTuple,
  ring: LatLngTuple[],
): boolean {
  return (
    isPointInRing(a, ring) ||
    isPointInRing(b, ring) ||
    segmentCrossesRing(a, b, ring)
  );
}

/** Flat-earth distance in nautical miles; accurate enough for short legs. */
export function legNm(a: LatLngTuple, b: LatLngTuple): number {
  const midLat = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  return Math.hypot(b[0] - a[0], (b[1] - a[1]) * Math.cos(midLat)) * 60;
}

/** Compass bearing in degrees (0 = north, 90 = east). */
export function compassHeading(a: LatLngTuple, b: LatLngTuple): number {
  const midLat = ((a[0] + b[0]) / 2) * (Math.PI / 180);
  const angle =
    Math.atan2((b[1] - a[1]) * Math.cos(midLat), b[0] - a[0]) * (180 / Math.PI);
  return Math.round(angle + 360) % 360;
}

/**
 * Accepts a flat or ring-nested list of {lat, lng|long} points and returns a
 * clean open ring. Throws if it is not a usable polygon.
 */
export function parseZoneCoordinates(input: unknown): LatLngInput[] {
  const list =
    Array.isArray(input) && Array.isArray(input[0]) ? input[0] : input;
  if (!Array.isArray(list)) {
    throw new Error('Zone coordinates must be a list of points.');
  }

  const points = (list as LatLngInput[]).map((p) => ({
    lat: Number(p?.lat),
    lng: Number(p?.lng ?? p?.long),
  }));
  if (points.some((p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lng))) {
    throw new Error('Zone coordinates must have numeric lat and lng values.');
  }

  const first = points[0];
  const last = points[points.length - 1];
  if (points.length > 1 && first.lat === last.lat && first.lng === last.lng) {
    points.pop();
  }
  if (points.length < 3) {
    throw new Error('A zone needs at least three points.');
  }

  const ring = [...points, points[0]].map((p) => [p.lng, p.lat]);
  const polygon = turf.polygon([ring]);
  if (turf.area(polygon) === 0 || turf.kinks(polygon).features.length > 0) {
    throw new Error('Zone edges must not cross each other.');
  }
  return points;
}
