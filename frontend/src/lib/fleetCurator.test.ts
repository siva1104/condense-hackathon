import { describe, expect, it } from "vitest";
import type { Vehicle } from "../types";
import { curateFleetVehicles, getFleetRoute } from "./fleetCurator";

function makeVehicle(vehicleId: string): Vehicle {
  return {
    vehicle_id: vehicleId,
    vehicle_type: "3W_CARGO_EV",
    lat: 12.935,
    lng: 77.69,
    speed_kmph: 36,
    soc_pct: 72,
    oem_range_km: 300,
    true_range_km: 220,
    adjusted_wh_per_km: 150,
    range_loss_total_km: 80,
    range_loss_load_km: 20,
    range_loss_weather_km: 20,
    range_loss_terrain_km: 20,
    range_loss_thermal_km: 20,
    remaining_route_km: 30,
    range_deficit_km: 0,
    pack_temp_c: 34,
    cell_delta_mv: 12,
    risk_score: 10,
    charging_state: "DISCHARGING",
    weather_condition: "CLEAR",
    current_hub_id: null,
    recommended_hub: null,
  };
}

function distanceToRouteMeters(point: [number, number], route: [number, number][]): number {
  const metersPerDegree = 111_320;
  const metersPerLongitudeDegree = metersPerDegree * Math.cos((point[0] * Math.PI) / 180);
  let minimum = Number.POSITIVE_INFINITY;
  for (let index = 0; index < route.length - 1; index += 1) {
    const start = route[index];
    const end = route[index + 1];
    const startX = (start[1] - point[1]) * metersPerLongitudeDegree;
    const startY = (start[0] - point[0]) * metersPerDegree;
    const segmentX = (end[1] - start[1]) * metersPerLongitudeDegree;
    const segmentY = (end[0] - start[0]) * metersPerDegree;
    const lengthSquared = segmentX ** 2 + segmentY ** 2;
    const projection = lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, -(startX * segmentX + startY * segmentY) / lengthSquared));
    minimum = Math.min(minimum, Math.hypot(
      startX + projection * segmentX,
      startY + projection * segmentY,
    ));
  }
  return minimum;
}

function distanceMeters(from: [number, number], to: [number, number]): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (to[0] - from[0]) * radians;
  const longitudeDelta = (to[1] - from[1]) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(from[0] * radians) * Math.cos(to[0] * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

describe("fleet curator", () => {
  it("keeps only the ten live roster IDs and advances their positions along assigned roads", () => {
    const now = 1_000_000;
    const liveVehicles = [
      ...Array.from({ length: 10 }, (_, index) => makeVehicle(`BLR-EV-${String(index + 1).padStart(3, "0")}`)),
      makeVehicle("BLR-EV-011"),
    ];
    const curated = curateFleetVehicles(liveVehicles, now);

    expect(curated.map((vehicle) => vehicle.vehicle_id)).toEqual(
      Array.from({ length: 10 }, (_, index) => `BLR-EV-${String(index + 1).padStart(3, "0")}`),
    );
    expect(curated[0].operating_role).toBe("High-Speed Express");
    expect(curated[0].terrain_profile).toBe("Elevated Highway");

    const moved = curateFleetVehicles([liveVehicles[0]], now + 1000)[0];
    const route = getFleetRoute(moved.vehicle_id);
    if (!route) throw new Error("The curated vehicle has no assigned OSRM route.");
    expect(distanceToRouteMeters([moved.lat, moved.lng], route.coordinates)).toBeLessThan(1);
    expect(distanceMeters([curated[0].lat, curated[0].lng], [moved.lat, moved.lng])).toBeCloseTo(10, 0);
  });

  it("does not synthesize vehicles when the live stream has not reported them", () => {
    expect(curateFleetVehicles([makeVehicle("BLR-EV-011")])).toEqual([]);
    expect(getFleetRoute("BLR-EV-011")).toBeUndefined();
  });
});
