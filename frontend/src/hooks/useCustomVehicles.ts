import { useCallback, useEffect, useState } from "react";
import { calculateEvPhysics, CHARGING_HUBS, getWeatherSurface, VEHICLE_SPECS } from "../lib/evPhysics";
import { fetchDrivingRoute, type RoutePlan, type RoutePoint } from "../lib/osrmRoute";
import type {
  CustomVehicle,
  CustomVehicleType,
  DemoSpeed,
  DispatchPoint,
  DispatchWeather,
  FleetAlert,
  TripStatus,
} from "../types";

const STORAGE_KEY = "outlier-custom-evs";
const BASE_SPEED_KMPH = 31;
const TICK_SECONDS = 1;

export type CustomVehicleDraft = {
  vehicle_id: string;
  vehicle_type: CustomVehicleType;
  start_point: DispatchPoint;
  stop_point: DispatchPoint;
  payload_kg: number;
  soc_pct: number;
  weather_input: DispatchWeather;
};

function readStoredVehicles(): CustomVehicle[] {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (!saved) return [];
  try {
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Stored custom EV data is not a list.");
    return parsed as CustomVehicle[];
  } catch (error) {
    console.error("Could not restore custom EV trips from local storage.", error);
    return [];
  }
}

function distanceMeters(a: RoutePoint, b: RoutePoint): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (b.lat - a.lat) * radians;
  const longitudeDelta = (b.lng - a.lng) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function positionAlongRoute(coordinates: [number, number][], fraction: number): [number, number] {
  if (coordinates.length === 0) throw new Error("A dispatched EV requires route coordinates.");
  if (coordinates.length === 1 || fraction <= 0) return coordinates[0];
  if (fraction >= 1) return coordinates[coordinates.length - 1];

  const segmentLengths: number[] = [];
  let totalLength = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const segmentLength = distanceMeters(
      { lat: coordinates[index - 1][0], lng: coordinates[index - 1][1] },
      { lat: coordinates[index][0], lng: coordinates[index][1] },
    );
    segmentLengths.push(segmentLength);
    totalLength += segmentLength;
  }
  const targetDistance = totalLength * fraction;
  let traversed = 0;
  for (let index = 0; index < segmentLengths.length; index += 1) {
    const segmentLength = segmentLengths[index];
    if (traversed + segmentLength >= targetDistance) {
      const ratio = segmentLength === 0 ? 0 : (targetDistance - traversed) / segmentLength;
      return [
        coordinates[index][0] + (coordinates[index + 1][0] - coordinates[index][0]) * ratio,
        coordinates[index][1] + (coordinates[index + 1][1] - coordinates[index][1]) * ratio,
      ];
    }
    traversed += segmentLength;
  }
  return coordinates[coordinates.length - 1];
}

function getPhysics(vehicle: CustomVehicle, progressKm: number, lat: number, lng: number) {
  return calculateEvPhysics({
    vehicle_type: vehicle.vehicle_type,
    soc_pct: vehicle.soc_pct,
    payload_kg: vehicle.payload_kg,
    weather_condition: vehicle.weather_input,
    pack_temp_c: vehicle.pack_temp_c,
    remaining_route_km: Math.max(0, vehicle.route_distance_km - progressKm),
    lat,
    lng,
  });
}

function createCustomVehicle(draft: CustomVehicleDraft, route: RoutePlan): CustomVehicle {
  const spec = VEHICLE_SPECS[draft.vehicle_type];
  const firstPosition = route.coordinates[0];
  const vehicle: CustomVehicle = {
    vehicle_id: draft.vehicle_id.trim(),
    vehicle_type: draft.vehicle_type,
    lat: firstPosition[0],
    lng: firstPosition[1],
    speed_kmph: BASE_SPEED_KMPH,
    soc_pct: draft.soc_pct,
    oem_range_km: 0,
    true_range_km: 0,
    adjusted_wh_per_km: 0,
    range_loss_total_km: 0,
    range_loss_load_km: 0,
    range_loss_weather_km: 0,
    range_loss_terrain_km: 0,
    range_loss_thermal_km: 0,
    remaining_route_km: route.distance_km,
    range_deficit_km: 0,
    pack_temp_c: draft.weather_input === "HOT" ? 39 : 27,
    cell_delta_mv: 30,
    risk_score: 0,
    charging_state: "MOVING",
    weather_condition: getWeatherSurface(draft.weather_input),
    current_hub_id: null,
    recommended_hub: null,
    is_custom: true,
    payload_kg: draft.payload_kg,
    max_payload_kg: spec.max_payload_kg,
    battery_capacity_kwh: spec.battery_kwh,
    curb_weight_kg: spec.curb_weight_kg,
    base_wh_per_km: spec.base_wh_per_km,
    weather_input: draft.weather_input,
    start_point: draft.start_point,
    stop_point: draft.stop_point,
    route_coordinates: route.coordinates,
    route_distance_km: route.distance_km,
    route_duration_sec: route.duration_sec,
    route_progress_km: 0,
    trip_status: "EN_ROUTE",
    paused: false,
    demo_speed: 1,
    custom_alerts: [],
    custom_geofence_events: [],
    alert_flags: { range_margin: false, thermal: false, soc_critical: false },
  };
  return { ...vehicle, ...getPhysics(vehicle, 0, vehicle.lat, vehicle.lng) };
}

function alertFor(
  vehicle: CustomVehicle,
  type: string,
  severity: string,
  recommendedAction: string,
  timestamp: string,
): FleetAlert {
  return {
    alert_type: type,
    severity,
    vehicle_id: vehicle.vehicle_id,
    recommended_action: recommendedAction,
    timestamp,
  };
}

function withNewAlerts(vehicle: CustomVehicle, timestamp: string): CustomVehicle {
  const physics = getPhysics(vehicle, vehicle.route_progress_km, vehicle.lat, vehicle.lng);
  const flags = { ...vehicle.alert_flags };
  const newAlerts = [...vehicle.custom_alerts];
  if (!flags.range_margin && vehicle.trip_status === "EN_ROUTE" && physics.range_margin_shortfall_km > 0) {
    flags.range_margin = true;
    newAlerts.unshift(alertFor(
      vehicle,
      "RANGE_MARGIN_LOW",
      physics.range_deficit_km > 0 ? "CRITICAL" : "HIGH",
      `Review route feasibility; nearest recommended hub is ${physics.recommended_hub.hub_name}.`,
      timestamp,
    ));
  }
  if (!flags.thermal && vehicle.pack_temp_c >= 48) {
    flags.thermal = true;
    newAlerts.unshift(alertFor(vehicle, "THERMAL_RUNAWAY_RISK", "CRITICAL", "Divert to a thermally suitable charging hub.", timestamp));
  }
  if (!flags.soc_critical && vehicle.soc_pct <= 15) {
    flags.soc_critical = true;
    newAlerts.unshift(alertFor(vehicle, "SOC_CRITICAL", "CRITICAL", "Stop safely and arrange charging support.", timestamp));
  }
  return { ...vehicle, alert_flags: flags, custom_alerts: newAlerts.slice(0, 100) };
}

function advanceVehicle(vehicle: CustomVehicle, timestamp: string): CustomVehicle {
  if (vehicle.paused || vehicle.trip_status === "ARRIVED" || vehicle.trip_status === "STRANDED") return vehicle;

  if (vehicle.trip_status === "CHARGING") {
    const hub = CHARGING_HUBS.find((item) => item.id === vehicle.current_hub_id);
    if (!hub) throw new Error(`Charging EV ${vehicle.vehicle_id} has no matching hub.`);
    const chargedSoc = Math.min(
      100,
      vehicle.soc_pct + ((hub.max_kw * vehicle.demo_speed * TICK_SECONDS) / 3600 / vehicle.battery_capacity_kwh) * 100,
    );
    const next: CustomVehicle = {
      ...vehicle,
      soc_pct: chargedSoc,
      speed_kmph: 0,
      charging_state: chargedSoc >= 100 ? "IDLE" : "CHARGING",
      trip_status: chargedSoc >= 100 ? "ARRIVED" : "CHARGING",
    };
    return withNewAlerts({ ...next, ...getPhysics(next, next.route_progress_km, next.lat, next.lng) }, timestamp);
  }

  const requestedDistanceKm = (BASE_SPEED_KMPH * vehicle.demo_speed * TICK_SECONDS) / 3600;
  const nextProgressKm = Math.min(vehicle.route_distance_km, vehicle.route_progress_km + requestedDistanceKm);
  const distanceCoveredKm = nextProgressKm - vehicle.route_progress_km;
  const nextSoc = Math.max(
    0,
    vehicle.soc_pct
      - ((distanceCoveredKm * vehicle.adjusted_wh_per_km) / (vehicle.battery_capacity_kwh * 1000)) * 100,
  );
  const progressFraction = vehicle.route_distance_km > 0 ? nextProgressKm / vehicle.route_distance_km : 1;
  const [lat, lng] = positionAlongRoute(vehicle.route_coordinates, progressFraction);
  const reachedStop = nextProgressKm >= vehicle.route_distance_km;
  const stranded = nextSoc <= 0 && !reachedStop;
  let tripStatus: TripStatus = stranded ? "STRANDED" : vehicle.trip_status;
  let chargingState = stranded ? "IDLE" : "MOVING";
  let payload = vehicle.payload_kg;
  let currentHubId: string | null = null;
  let speed = stranded ? 0 : BASE_SPEED_KMPH;
  if (reachedStop) {
    payload = 0;
    speed = 0;
    currentHubId = vehicle.stop_point.hub_id ?? null;
    if (currentHubId) {
      tripStatus = "CHARGING";
      chargingState = "CHARGING";
    } else {
      tripStatus = "ARRIVED";
      chargingState = "IDLE";
    }
  }
  const updated: CustomVehicle = {
    ...vehicle,
    lat,
    lng,
    speed_kmph: speed,
    soc_pct: nextSoc,
    payload_kg: payload,
    remaining_route_km: Math.max(0, vehicle.route_distance_km - nextProgressKm),
    route_progress_km: nextProgressKm,
    trip_status: tripStatus,
    charging_state: chargingState,
    current_hub_id: currentHubId,
    custom_geofence_events: reachedStop && currentHubId
      ? [{
        event_type: "HUB_ENTER",
        vehicle_id: vehicle.vehicle_id,
        hub_name: vehicle.stop_point.label,
        soc_pct: nextSoc,
        pack_temp_c: vehicle.pack_temp_c,
        charging_state: "CHARGING",
        timestamp,
      }, ...(vehicle.custom_geofence_events ?? [])].slice(0, 100)
      : vehicle.custom_geofence_events,
  };
  const physics = getPhysics(updated, nextProgressKm, lat, lng);
  return withNewAlerts({ ...updated, ...physics }, timestamp);
}

export function useCustomVehicles() {
  const [vehicles, setVehicles] = useState<CustomVehicle[]>(readStoredVehicles);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(vehicles));
    } catch (error) {
      console.error("Could not save custom EV trips to local storage.", error);
    }
  }, [vehicles]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const timestamp = new Date().toISOString();
      setVehicles((current) => {
        let changed = false;
        const next = current.map((vehicle) => {
          const updated = advanceVehicle(vehicle, timestamp);
          if (updated !== vehicle) changed = true;
          return updated;
        });
        return changed ? next : current;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const dispatchVehicle = useCallback((draft: CustomVehicleDraft, route: RoutePlan) => {
    const id = draft.vehicle_id.trim();
    if (!id) throw new Error("Enter a vehicle ID before dispatching.");
    if (!route.coordinates || route.coordinates.length < 2) throw new Error("A valid road route is required before dispatching.");
    if (vehicles.some((vehicle) => vehicle.vehicle_id.toLowerCase() === id.toLowerCase())) {
      throw new Error(`A custom EV with ID ${id} already exists.`);
    }
    const vehicle = withNewAlerts(createCustomVehicle({ ...draft, vehicle_id: id }, route), new Date().toISOString());
    setVehicles((current) => [vehicle, ...current]);
  }, [vehicles]);

  const removeVehicle = useCallback((vehicleId: string) => {
    setVehicles((current) => current.filter((vehicle) => vehicle.vehicle_id !== vehicleId));
  }, []);

  const setPaused = useCallback((vehicleId: string, paused: boolean) => {
    setVehicles((current) => current.map((vehicle) => vehicle.vehicle_id === vehicleId
      ? { ...vehicle, paused, speed_kmph: paused ? 0 : vehicle.trip_status === "EN_ROUTE" ? BASE_SPEED_KMPH : 0 }
      : vehicle));
  }, []);

  const setDemoSpeed = useCallback((vehicleId: string, demoSpeed: DemoSpeed) => {
    setVehicles((current) => current.map((vehicle) => vehicle.vehicle_id === vehicleId ? { ...vehicle, demo_speed: demoSpeed } : vehicle));
  }, []);

  const divertToRecommendedHub = useCallback(async (vehicleId: string) => {
    const vehicle = vehicles.find((item) => item.vehicle_id === vehicleId);
    if (!vehicle) throw new Error(`Custom EV ${vehicleId} was not found.`);
    if (vehicle.trip_status !== "EN_ROUTE") throw new Error("Only an en-route custom EV can be diverted.");
    const recommendedHub = vehicle.recommended_hub;
    if (!recommendedHub) throw new Error("There is no recommended hub for this EV.");
    const hub = CHARGING_HUBS.find((item) => item.id === recommendedHub.hub_id);
    if (!hub) throw new Error(`Recommended hub ${recommendedHub.hub_id} was not found.`);
    const wasPaused = vehicle.paused;
    setVehicles((current) => current.map((item) => item.vehicle_id === vehicleId
      ? { ...item, paused: true, speed_kmph: 0 }
      : item));
    let route: RoutePlan;
    try {
      route = await fetchDrivingRoute({ lat: vehicle.lat, lng: vehicle.lng }, { lat: hub.lat, lng: hub.lng });
    } catch (error) {
      setVehicles((current) => current.map((item) => item.vehicle_id === vehicleId
        ? { ...item, paused: wasPaused, speed_kmph: wasPaused ? 0 : BASE_SPEED_KMPH }
        : item));
      throw error;
    }
    const nextStart: DispatchPoint = { label: `Current position · ${vehicle.vehicle_id}`, lat: vehicle.lat, lng: vehicle.lng };
    const nextStop: DispatchPoint = { label: hub.name, lat: hub.lat, lng: hub.lng, hub_id: hub.id };
    setVehicles((current) => current.map((item) => item.vehicle_id === vehicleId ? {
      ...item,
      start_point: nextStart,
      stop_point: nextStop,
      route_coordinates: route.coordinates,
      route_distance_km: route.distance_km,
      route_duration_sec: route.duration_sec,
      route_progress_km: 0,
      remaining_route_km: route.distance_km,
      trip_status: "EN_ROUTE",
      paused: wasPaused,
      charging_state: "MOVING",
      current_hub_id: null,
      speed_kmph: wasPaused ? 0 : BASE_SPEED_KMPH,
      ...calculateEvPhysics({
        vehicle_type: item.vehicle_type,
        soc_pct: item.soc_pct,
        payload_kg: item.payload_kg,
        weather_condition: item.weather_input,
        pack_temp_c: item.pack_temp_c,
        remaining_route_km: route.distance_km,
        lat: item.lat,
        lng: item.lng,
      }),
    } : item));
    return route;
  }, [vehicles]);

  return {
    vehicles,
    dispatchVehicle,
    removeVehicle,
    setPaused,
    setDemoSpeed,
    divertToRecommendedHub,
  };
}

export function estimateTripEnergy(
  vehicleType: CustomVehicleType,
  socPct: number,
  payloadKg: number,
  weather: DispatchWeather,
  routeDistanceKm: number,
  start: RoutePoint,
) {
  const initial = calculateEvPhysics({
    vehicle_type: vehicleType,
    soc_pct: socPct,
    payload_kg: payloadKg,
    weather_condition: weather,
    pack_temp_c: weather === "HOT" ? 39 : 27,
    remaining_route_km: routeDistanceKm,
    lat: start.lat,
    lng: start.lng,
  });
  const spec = VEHICLE_SPECS[vehicleType];
  const arrivalSoc = socPct - (
    (routeDistanceKm * initial.adjusted_wh_per_km) / (spec.battery_kwh * 1000)
  ) * 100;
  return { ...initial, arrival_soc_pct: Math.max(0, arrivalSoc), spec };
}

