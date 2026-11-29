import type {
  CustomVehicleType,
  DispatchWeather,
  RecommendedHub,
} from "../types";

export type VehicleSpec = {
  label: string;
  simulatorType: string;
  battery_kwh: number;
  curb_weight_kg: number;
  base_wh_per_km: number;
  max_payload_kg: number;
};

export const VEHICLE_SPECS: Record<CustomVehicleType, VehicleSpec> = {
  e_cargo_van: {
    label: "Electric cargo van",
    simulatorType: "4W_DELIVERY_VAN",
    battery_kwh: 38,
    curb_weight_kg: 2200,
    base_wh_per_km: 195,
    max_payload_kg: 500,
  },
  e_3w_loader: {
    label: "Electric 3W loader",
    simulatorType: "3W_CARGO_EV",
    battery_kwh: 14.5,
    curb_weight_kg: 650,
    base_wh_per_km: 110,
    max_payload_kg: 350,
  },
  e_light_truck: {
    label: "Electric light truck",
    simulatorType: "4W_FLEET_CAB",
    battery_kwh: 40.5,
    curb_weight_kg: 1800,
    base_wh_per_km: 155,
    max_payload_kg: 300,
  },
};

export const CHARGING_HUBS = [
  { id: "HUB-WFD", name: "Whitefield Fast Hub", lat: 12.9698913, lng: 77.7495283, covered: true, max_kw: 60 },
  { id: "HUB-KRM", name: "Koramangala Charge Bay", lat: 12.9354854, lng: 77.6243304, covered: true, max_kw: 30 },
  { id: "HUB-ORR", name: "ORR Bellandur Depot", lat: 12.927616, lng: 77.6763605, covered: false, max_kw: 60 },
  { id: "HUB-ECY", name: "Electronic City Slow Hub", lat: 12.845743, lng: 77.6595703, covered: true, max_kw: 15 },
] as const;

export type EvPhysicsInput = {
  vehicle_type: CustomVehicleType;
  soc_pct: number;
  payload_kg: number;
  weather_condition: DispatchWeather;
  pack_temp_c: number;
  cell_delta_mv?: number;
  remaining_route_km: number;
  lat: number;
  lng: number;
};

export type EvPhysicsResult = {
  oem_range_km: number;
  true_range_km: number;
  adjusted_wh_per_km: number;
  range_loss_total_km: number;
  range_loss_load_km: number;
  range_loss_weather_km: number;
  range_loss_terrain_km: number;
  range_loss_thermal_km: number;
  range_deficit_km: number;
  range_margin_km: number;
  range_margin_shortfall_km: number;
  risk_score: number;
  recommended_hub: RecommendedHub;
};

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (lat2 - lat1) * radians;
  const longitudeDelta = (lng2 - lng1) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function transformWeather(weather: DispatchWeather): "CLEAR" | "HEAVY_RAIN" | "EXTREME_SUN" {
  if (weather === "HEAVY_RAIN") return "HEAVY_RAIN";
  if (weather === "HOT") return "EXTREME_SUN";
  return "CLEAR";
}

export function recommendChargingHub(
  lat: number,
  lng: number,
  weather: DispatchWeather,
  packTempC: number,
): RecommendedHub {
  const pipelineWeather = transformWeather(weather);
  let bestHub: (typeof CHARGING_HUBS)[number] | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestDistance = 0;

  for (const hub of CHARGING_HUBS) {
    const distance = haversineKm(lat, lng, hub.lat, hub.lng);
    let penalty = distance * 10;
    if (pipelineWeather === "HEAVY_RAIN" && !hub.covered) penalty += 60;
    if (packTempC > 45 && hub.max_kw >= 50) penalty += 80;
    if (packTempC > 45 && hub.max_kw <= 30) penalty -= 15;
    if (penalty < bestScore) {
      bestScore = penalty;
      bestHub = hub;
      bestDistance = distance;
    }
  }

  if (!bestHub) throw new Error("No charging hubs are available for recommendation.");
  return {
    hub_id: bestHub.id,
    hub_name: bestHub.name,
    distance_km: Number(bestDistance.toFixed(2)),
    covered: bestHub.covered,
    max_kw: bestHub.max_kw,
    reason: packTempC > 45
      ? "Thermal-safe moderate charging"
      : pipelineWeather === "HEAVY_RAIN"
        ? "Weather-protected covered bay"
        : "Nearest available hub",
  };
}

export function calculateEvPhysics(input: EvPhysicsInput): EvPhysicsResult {
  const spec = VEHICLE_SPECS[input.vehicle_type];
  if (!spec) throw new RangeError(`Unsupported EV type: ${input.vehicle_type}`);

  const usableWh = (input.soc_pct / 100) * spec.battery_kwh * 1000;
  const oemRangeKm = usableWh / spec.base_wh_per_km;
  const loadFactor = 0.25 * (input.payload_kg / Math.max(1, spec.max_payload_kg));
  const pipelineWeather = transformWeather(input.weather_condition);
  const weatherFactor = pipelineWeather === "HEAVY_RAIN"
    ? 0.18
    : pipelineWeather === "EXTREME_SUN"
      ? 0.14
      : 0;
  const surfaceFactor = input.weather_condition === "RAIN" || input.weather_condition === "HEAVY_RAIN" ? 0.06 : 0;
  const terrainFactor = surfaceFactor;
  const thermalFactor = input.pack_temp_c > 45 ? 0.08 : 0;
  const totalPenalty = loadFactor + weatherFactor + terrainFactor + thermalFactor;
  const adjustedWhPerKm = spec.base_wh_per_km * (1 + totalPenalty);
  const trueRangeKm = usableWh / adjustedWhPerKm;
  const totalRangeLossKm = Math.max(0, oemRangeKm - trueRangeKm);
  const rangeDeficitKm = Number(Math.max(0, input.remaining_route_km - trueRangeKm).toFixed(2));
  const rangeMarginKm = Number((trueRangeKm - input.remaining_route_km).toFixed(2));
  const rangeMarginShortfallKm = Number(Math.max(0, input.remaining_route_km * 1.15 - trueRangeKm).toFixed(2));
  const share = (factor: number) => totalPenalty > 0
    ? Number(((factor / totalPenalty) * totalRangeLossKm).toFixed(2))
    : 0;

  let riskScore = 0;
  if (rangeDeficitKm > 0) riskScore += Math.min(45, rangeDeficitKm * 2.5);
  if (input.pack_temp_c >= 45) riskScore += Math.min(35, (input.pack_temp_c - 42) * 3);
  const cellDeltaMv = input.cell_delta_mv ?? 30;
  if (cellDeltaMv >= 100) riskScore += Math.min(20, (cellDeltaMv - 80) * 0.25);
  riskScore = Math.min(100, Math.round(riskScore));

  return {
    oem_range_km: Number(oemRangeKm.toFixed(2)),
    true_range_km: Number(trueRangeKm.toFixed(2)),
    adjusted_wh_per_km: Number(adjustedWhPerKm.toFixed(1)),
    range_loss_total_km: Number(totalRangeLossKm.toFixed(2)),
    range_loss_load_km: share(loadFactor),
    range_loss_weather_km: share(weatherFactor),
    range_loss_terrain_km: share(terrainFactor),
    range_loss_thermal_km: share(thermalFactor),
    range_deficit_km: rangeDeficitKm,
    range_margin_km: rangeMarginKm,
    range_margin_shortfall_km: rangeMarginShortfallKm,
    risk_score: riskScore,
    recommended_hub: recommendChargingHub(input.lat, input.lng, input.weather_condition, input.pack_temp_c),
  };
}

export function getWeatherSurface(weather: DispatchWeather): string {
  return weather === "RAIN" || weather === "HEAVY_RAIN" ? "WET_ASPHALT" : "DRY_ASPHALT";
}

