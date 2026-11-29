const METERS_PER_LATITUDE_DEGREE = 111_320;
const DEGREES_TO_RADIANS = Math.PI / 180;

export type RoadPolyline = readonly (readonly number[])[];

export function snapToNearestRoad(
  lat: number,
  lng: number,
  polylines: readonly RoadPolyline[],
): [number, number] {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new TypeError("Vehicle coordinates must be finite numbers.");
  }

  const metersPerLongitudeDegree = METERS_PER_LATITUDE_DEGREE * Math.cos(lat * DEGREES_TO_RADIANS);
  let nearest: [number, number] | null = null;
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;

  for (const polyline of polylines) {
    for (let index = 0; index < polyline.length - 1; index += 1) {
      const start = polyline[index];
      const end = polyline[index + 1];
      const startLat = start[0];
      const startLng = start[1];
      const endLat = end[0];
      const endLng = end[1];
      if (![startLat, startLng, endLat, endLng].every(Number.isFinite)) continue;

      const startX = (startLng - lng) * metersPerLongitudeDegree;
      const startY = (startLat - lat) * METERS_PER_LATITUDE_DEGREE;
      const segmentX = (endLng - startLng) * metersPerLongitudeDegree;
      const segmentY = (endLat - startLat) * METERS_PER_LATITUDE_DEGREE;
      const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;
      const projection = segmentLengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, -(startX * segmentX + startY * segmentY) / segmentLengthSquared));
      const snappedLat = startLat + projection * (endLat - startLat);
      const snappedLng = startLng + projection * (endLng - startLng);
      const offsetX = (snappedLng - lng) * metersPerLongitudeDegree;
      const offsetY = (snappedLat - lat) * METERS_PER_LATITUDE_DEGREE;
      const distanceSquared = offsetX * offsetX + offsetY * offsetY;

      if (distanceSquared < nearestDistanceSquared) {
        nearestDistanceSquared = distanceSquared;
        nearest = [snappedLat, snappedLng];
      }
    }
  }

  if (!nearest) {
    throw new Error("No usable Bengaluru road segments are available for snapping.");
  }
  return nearest;
}
