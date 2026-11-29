export type Theme = "dark" | "light";

export type Vehicle = {
  vehicle_id: string;
  vehicle_type: string;
  lat: number;
  lng: number;
  speed_kmph: number;
  soc_pct: number;
  oem_range_km: number;
  true_range_km: number;
  adjusted_wh_per_km: number;
  range_loss_total_km: number;
  range_loss_load_km: number;
  range_loss_weather_km: number;
  range_loss_terrain_km: number;
  range_loss_thermal_km: number;
  remaining_route_km: number;
  range_deficit_km: number;
  pack_temp_c: number;
  cell_delta_mv: number;
  risk_score: number;
  charging_state: string;
  weather_condition: string;
  current_hub_id: string | null;
  recommended_hub: RecommendedHub | null;
};

export type RecommendedHub = {
  hub_id: string;
  hub_name: string;
  distance_km: number;
  covered: boolean;
  max_kw: number;
  reason: string;
};

export type Hub = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  covered: boolean;
  max_kw: number;
  vehicles_inside: string[];
  recommended_for: number;
};

export type FleetAlert = {
  alert_type: string;
  severity: string;
  vehicle_id: string;
  recommended_action: string;
  timestamp: string;
};

export type GeofenceEvent = {
  event_type: string;
  vehicle_id: string;
  hub_name: string;
  soc_pct: number;
  pack_temp_c: number;
  charging_state: string;
  timestamp: string;
};

export type DashboardSnapshot = {
  generated_at: string;
  stats: {
    kafkaConnected: boolean;
    telemetryCount: number;
    alertCount: number;
    geofenceCount: number;
  };
  kpis: {
    active_vehicles: number;
    critical_vehicles: number;
    high_temp_vehicles: number;
    avg_soc_pct: number;
    avg_true_range_km: number;
    total_range_loss_km: number;
    loss_breakdown_km: {
      load: number;
      weather: number;
      terrain: number;
      thermal: number;
    };
  };
  hubs: Hub[];
  vehicles: Vehicle[];
  alerts: FleetAlert[];
  geofence_events: GeofenceEvent[];
};

export type ConnectionStatus = "connecting" | "live" | "unreachable";
export type ViewName =
  | "overview"
  | "fleet"
  | "range"
  | "hubs"
  | "alerts"
  | "dispatch";
