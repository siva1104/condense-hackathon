import type { DashboardSnapshot, FleetAlert, GeofenceEvent, Hub, RecommendedHub, Vehicle } from "../types";

export const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:4000").replace(/\/+$/, "");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hasNumbers(record: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((key) => typeof record[key] === "number" && Number.isFinite(record[key]));
}

function isRecommendedHub(value: unknown): value is RecommendedHub {
  return isRecord(value)
    && typeof value.hub_id === "string"
    && typeof value.hub_name === "string"
    && hasNumbers(value, ["distance_km", "max_kw"])
    && typeof value.covered === "boolean"
    && typeof value.reason === "string";
}

function isHub(value: unknown): value is Hub {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.name === "string"
    && hasNumbers(value, ["lat", "lng", "max_kw", "recommended_for"])
    && typeof value.covered === "boolean"
    && Array.isArray(value.vehicles_inside)
    && value.vehicles_inside.every((vehicleId) => typeof vehicleId === "string");
}

function isVehicle(value: unknown): value is Vehicle {
  if (!isRecord(value)) return false;
  const numericFields = [
    "lat", "lng", "speed_kmph", "soc_pct", "oem_range_km", "true_range_km",
    "adjusted_wh_per_km", "range_loss_total_km", "range_loss_load_km",
    "range_loss_weather_km", "range_loss_terrain_km", "range_loss_thermal_km",
    "remaining_route_km", "range_deficit_km", "pack_temp_c", "cell_delta_mv", "risk_score",
  ];
  return typeof value.vehicle_id === "string"
    && typeof value.vehicle_type === "string"
    && hasNumbers(value, numericFields)
    && typeof value.charging_state === "string"
    && typeof value.weather_condition === "string"
    && (typeof value.current_hub_id === "string" || value.current_hub_id === null)
    && (value.recommended_hub === null || isRecommendedHub(value.recommended_hub));
}

function isAlert(value: unknown): value is FleetAlert {
  return isRecord(value)
    && typeof value.alert_type === "string"
    && typeof value.severity === "string"
    && typeof value.vehicle_id === "string"
    && typeof value.recommended_action === "string"
    && typeof value.timestamp === "string"
    && Number.isFinite(Date.parse(value.timestamp));
}

function isGeofenceEvent(value: unknown): value is GeofenceEvent {
  return isRecord(value)
    && typeof value.event_type === "string"
    && typeof value.vehicle_id === "string"
    && typeof value.hub_name === "string"
    && hasNumbers(value, ["soc_pct", "pack_temp_c"])
    && typeof value.charging_state === "string"
    && typeof value.timestamp === "string"
    && Number.isFinite(Date.parse(value.timestamp));
}

function isDashboardSnapshot(value: unknown): value is DashboardSnapshot {
  if (!isRecord(value) || typeof value.generated_at !== "string" || !Number.isFinite(Date.parse(value.generated_at))) {
    return false;
  }
  if (!isRecord(value.stats) || !isRecord(value.kpis) || !isRecord(value.kpis.loss_breakdown_km)) {
    return false;
  }
  return typeof value.stats.kafkaConnected === "boolean"
    && hasNumbers(value.stats, ["telemetryCount", "alertCount", "geofenceCount"])
    && hasNumbers(value.kpis, [
      "active_vehicles", "critical_vehicles", "high_temp_vehicles", "avg_soc_pct",
      "avg_true_range_km", "total_range_loss_km",
    ])
    && hasNumbers(value.kpis.loss_breakdown_km, ["load", "weather", "terrain", "thermal"])
    && Array.isArray(value.hubs) && value.hubs.every(isHub)
    && Array.isArray(value.vehicles) && value.vehicles.every(isVehicle)
    && Array.isArray(value.alerts) && value.alerts.every(isAlert)
    && Array.isArray(value.geofence_events) && value.geofence_events.every(isGeofenceEvent);
}

export function parseSnapshot(value: unknown): DashboardSnapshot {
  if (!isDashboardSnapshot(value)) {
    throw new Error("The live API returned an invalid snapshot payload.");
  }
  return value;
}

export async function fetchSnapshot(signal?: AbortSignal): Promise<DashboardSnapshot> {
  const response = await fetch(`${API_BASE}/api/snapshot`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    throw new Error(`Snapshot request failed (${response.status}).`);
  }
  return parseSnapshot(await response.json());
}

export async function askDispatchAgent(question: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(`${API_BASE}/api/agent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
    signal,
  });
  if (!response.ok) {
    throw new Error(`Dispatch AI request failed (${response.status}).`);
  }
  const data: unknown = await response.json();
  if (!isRecord(data) || typeof data.answer !== "string") {
    throw new Error("Dispatch AI returned an invalid response.");
  }
  return data.answer;
}
