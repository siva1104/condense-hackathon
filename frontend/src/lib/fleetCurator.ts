import routeData from "../data/bengaluruRoutes10.json";
import type { Vehicle } from "../types";

export type FleetRoute = {
  vehicle_id: string;
  id: string;
  corridor: string;
  terrain_profile: string;
  operating_role: string;
  initial_progress_fraction: number;
  source: string;
  distance_m: number;
  duration_s: number;
  coordinates: [number, number][];
};

type RouteProgress = {
  distanceMeters: number;
  direction: 1 | -1;
  updatedAt: number;
};

const FLEET_ROUTES: FleetRoute[] = routeData.routes.map((route) => ({
  ...route,
  coordinates: route.coordinates.map(([lat, lng]): [number, number] => [lat, lng]),
}));
const ROUTES_BY_VEHICLE_ID = new Map(FLEET_ROUTES.map((route) => [route.vehicle_id, route]));
const ROUTE_PROGRESS = new Map<string, RouteProgress>();
const ROUTE_LENGTHS = new Map<string, number>();

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (lat2 - lat1) * radians;
  const longitudeDelta = (lng2 - lng1) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function routeLengthMeters(coordinates: [number, number][]): number {
  return coordinates.slice(1).reduce((total, point, index) => (
    total + distanceMeters(
      coordinates[index][0],
      coordinates[index][1],
      point[0],
      point[1],
    )
  ), 0);
}

function interpolateAlongPolyline(coordinates: [number, number][], distance: number): [number, number] {
  let remaining = Math.max(0, distance);
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const start = coordinates[index];
    const end = coordinates[index + 1];
    const segmentLength = distanceMeters(start[0], start[1], end[0], end[1]);
    if (remaining <= segmentLength || index === coordinates.length - 2) {
      const ratio = segmentLength === 0 ? 0 : Math.min(1, remaining / segmentLength);
      return [
        start[0] + (end[0] - start[0]) * ratio,
        start[1] + (end[1] - start[1]) * ratio,
      ];
    }
    remaining -= segmentLength;
  }
  return coordinates[coordinates.length - 1];
}

function advanceOnRoute(vehicle: Vehicle, route: FleetRoute, now: number): [number, number] {
  let totalLength = ROUTE_LENGTHS.get(route.id);
  if (totalLength === undefined) {
    totalLength = routeLengthMeters(route.coordinates);
    ROUTE_LENGTHS.set(route.id, totalLength);
  }

  const previous = ROUTE_PROGRESS.get(vehicle.vehicle_id);
  const initialFraction = Math.max(0, Math.min(1, route.initial_progress_fraction));
  const progress = previous ?? {
    distanceMeters: totalLength * initialFraction,
    direction: 1 as const,
    updatedAt: now,
  };
  const elapsedSeconds = Math.min(Math.max((now - progress.updatedAt) / 1000, 0), 2);
  const isStationary = vehicle.speed_kmph <= 1 || vehicle.charging_state.toUpperCase() === "CHARGING";
  let distanceAlongRoute = progress.distanceMeters;
  let direction = progress.direction;
  if (!isStationary) {
    let nextDistance = distanceAlongRoute + direction * (vehicle.speed_kmph / 3.6) * elapsedSeconds;
    while (nextDistance < 0 || nextDistance > totalLength) {
      if (nextDistance > totalLength) {
        nextDistance = 2 * totalLength - nextDistance;
        direction = -1;
      } else {
        nextDistance = -nextDistance;
        direction = 1;
      }
    }
    distanceAlongRoute = nextDistance;
  }

  ROUTE_PROGRESS.set(vehicle.vehicle_id, { distanceMeters: distanceAlongRoute, direction, updatedAt: now });
  return interpolateAlongPolyline(route.coordinates, distanceAlongRoute);
}

export function getFleetRoute(vehicleId: string): FleetRoute | undefined {
  return ROUTES_BY_VEHICLE_ID.get(vehicleId);
}

export function curateFleetVehicles(vehicles: Vehicle[], now = Date.now()): Vehicle[] {
  const liveVehicles = new Map(vehicles.map((vehicle) => [vehicle.vehicle_id, vehicle]));
  return FLEET_ROUTES.flatMap((route) => {
    const vehicle = liveVehicles.get(route.vehicle_id);
    if (!vehicle) return [];
    const [lat, lng] = advanceOnRoute(vehicle, route, now);
    return [{
      ...vehicle,
      lat,
      lng,
      fleet_route_id: route.id,
      fleet_corridor: route.corridor,
      terrain_profile: route.terrain_profile,
      operating_role: route.operating_role,
    }];
  });
}
