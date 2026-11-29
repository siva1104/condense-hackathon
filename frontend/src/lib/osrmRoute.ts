import bengaluruRoads from "../data/bengaluruRoads.json";
import { snapToNearestRoad } from "./roadSnap";

export type RoutePoint = { lat: number; lng: number };
export type RoutePlan = {
  coordinates: [number, number][];
  distance_km: number;
  duration_sec: number;
  used_fallback: boolean;
  warning: string | null;
};

const ROAD_POLYLINES = bengaluruRoads.routes.map((route) => route.coordinates);
const METERS_PER_DEGREE = 111_320;

function haversineMeters(a: RoutePoint, b: RoutePoint): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (b.lat - a.lat) * radians;
  const longitudeDelta = (b.lng - a.lng) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function cumulativeDistances(polyline: readonly (readonly number[])[]): number[] {
  const distances = [0];
  for (let index = 1; index < polyline.length; index += 1) {
    distances.push(distances[index - 1] + haversineMeters(
      { lat: polyline[index - 1][0], lng: polyline[index - 1][1] },
      { lat: polyline[index][0], lng: polyline[index][1] },
    ));
  }
  return distances;
}

type Projection = {
  coordinate: [number, number];
  distance_m: number;
  along_m: number;
};

function projectToPolyline(
  point: RoutePoint,
  polyline: readonly (readonly number[])[],
  cumulative: readonly number[],
): Projection {
  const metersPerLongitudeDegree = METERS_PER_DEGREE * Math.cos((point.lat * Math.PI) / 180);
  let nearest: Projection | null = null;

  for (let index = 0; index < polyline.length - 1; index += 1) {
    const start = polyline[index];
    const end = polyline[index + 1];
    const startX = (start[1] - point.lng) * metersPerLongitudeDegree;
    const startY = (start[0] - point.lat) * METERS_PER_DEGREE;
    const segmentX = (end[1] - start[1]) * metersPerLongitudeDegree;
    const segmentY = (end[0] - start[0]) * METERS_PER_DEGREE;
    const lengthSquared = segmentX ** 2 + segmentY ** 2;
    const fraction = lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, -(startX * segmentX + startY * segmentY) / lengthSquared));
    const coordinate: [number, number] = [
      start[0] + fraction * (end[0] - start[0]),
      start[1] + fraction * (end[1] - start[1]),
    ];
    const distance = haversineMeters(point, { lat: coordinate[0], lng: coordinate[1] });
    const along = cumulative[index] + haversineMeters(
      { lat: start[0], lng: start[1] },
      { lat: coordinate[0], lng: coordinate[1] },
    );
    if (!nearest || distance < nearest.distance_m) {
      nearest = { coordinate, distance_m: distance, along_m: along };
    }
  }

  if (!nearest) throw new Error("The local Bengaluru road data has no usable segments.");
  return nearest;
}

function pointsBetween(
  polyline: readonly (readonly number[])[],
  cumulative: readonly number[],
  start: Projection,
  stop: Projection,
): [number, number][] {
  const forward = start.along_m <= stop.along_m;
  const low = forward ? start : stop;
  const high = forward ? stop : start;
  const points: [number, number][] = [low.coordinate];
  for (let index = 1; index < polyline.length - 1; index += 1) {
    if (cumulative[index] > low.along_m && cumulative[index] < high.along_m) {
      points.push([polyline[index][0], polyline[index][1]]);
    }
  }
  points.push(high.coordinate);
  return forward ? points : points.reverse();
}

function totalPolylineDistanceKm(points: readonly (readonly number[])[]): number {
  let distance = 0;
  for (let index = 1; index < points.length; index += 1) {
    distance += haversineMeters(
      { lat: points[index - 1][0], lng: points[index - 1][1] },
      { lat: points[index][0], lng: points[index][1] },
    );
  }
  return distance / 1000;
}

function fallbackRoute(start: RoutePoint, stop: RoutePoint): RoutePlan {
  let best: { points: [number, number][]; score_m: number } | null = null;
  for (const polyline of ROAD_POLYLINES) {
    const cumulative = cumulativeDistances(polyline);
    const startProjection = projectToPolyline(start, polyline, cumulative);
    const stopProjection = projectToPolyline(stop, polyline, cumulative);
    const points = pointsBetween(polyline, cumulative, startProjection, stopProjection);
    const score = startProjection.distance_m + stopProjection.distance_m
      + totalPolylineDistanceKm(points) * 1000;
    if (!best || score < best.score_m) best = { points, score_m: score };
  }

  if (!best || best.score_m > 50_000) {
    throw new Error("No suitable local Bengaluru road corridor connects these points.");
  }
  const distanceKm = totalPolylineDistanceKm(best.points);
  return {
    coordinates: best.points,
    distance_km: Number(distanceKm.toFixed(2)),
    duration_sec: Math.round((distanceKm / 30) * 3600),
    used_fallback: true,
    warning: "OSRM is unavailable; using the nearest local Bengaluru road corridor estimate.",
  };
}

export async function fetchDrivingRoute(
  start: RoutePoint,
  stop: RoutePoint,
  signal?: AbortSignal,
): Promise<RoutePlan> {
  const url = `https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${stop.lng},${stop.lat}?overview=full&geometries=geojson`;
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`OSRM returned HTTP ${response.status}`);
    const data = await response.json() as {
      routes?: Array<{ distance?: number; duration?: number; geometry?: { coordinates?: number[][] } }>;
    };
    const route = data.routes?.[0];
    const geometry = route?.geometry?.coordinates;
    if (
      typeof route?.distance !== "number"
      || typeof route.duration !== "number"
      || !Array.isArray(geometry)
      || geometry.length < 2
      || geometry.some((point) => point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]))
    ) {
      throw new Error("OSRM returned an invalid driving route.");
    }
    return {
      coordinates: geometry.map(([lng, lat]) => [lat, lng]),
      distance_km: route.distance / 1000,
      duration_sec: route.duration,
      used_fallback: false,
      warning: null,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    const localStart = snapToNearestRoad(start.lat, start.lng, ROAD_POLYLINES);
    const localStop = snapToNearestRoad(stop.lat, stop.lng, ROAD_POLYLINES);
    return fallbackRoute(
      { lat: localStart[0], lng: localStart[1] },
      { lat: localStop[0], lng: localStop[1] },
    );
  }
}

