import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BatteryCharging, MapPinned, Route as RouteIcon, X, Zap } from "lucide-react";
import { estimateTripEnergy, type CustomVehicleDraft } from "../hooks/useCustomVehicles";
import { CHARGING_HUBS, VEHICLE_SPECS } from "../lib/evPhysics";
import { fetchDrivingRoute, type RoutePlan, type RoutePoint } from "../lib/osrmRoute";
import type { CustomVehicleType, DispatchPoint, DispatchWeather } from "../types";
import { formatNumber } from "./ui";

const LANDMARKS: DispatchPoint[] = [
  { label: "Majestic · Kempegowda Bus Station", lat: 12.9766, lng: 77.5713 },
  { label: "MG Road · Metro Station", lat: 12.9757, lng: 77.6050 },
  { label: "Indiranagar · 100 Feet Road", lat: 12.9784, lng: 77.6408 },
  { label: "Bellandur · Outer Ring Road", lat: 12.9304, lng: 77.6784 },
  { label: "Whitefield · Hope Farm", lat: 12.9698, lng: 77.7500 },
  { label: "Electronic City · Phase 1", lat: 12.8456, lng: 77.6603 },
  ...CHARGING_HUBS.map((hub) => ({
    label: `${hub.name} · Charging hub`,
    lat: hub.lat,
    lng: hub.lng,
    hub_id: hub.id,
  })),
];

type MapPick = { mode: "start" | "stop"; point: DispatchPoint; token: number };

function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes} min`;
}

function toDraftPoint(point: DispatchPoint): RoutePoint {
  return { lat: point.lat, lng: point.lng };
}

export function DispatchVehicleModal({
  open,
  onClose,
  nextVehicleId,
  onDispatch,
  pickMode,
  onPickMode,
  pickedLocation,
}: {
  open: boolean;
  onClose: () => void;
  nextVehicleId: string;
  onDispatch: (draft: CustomVehicleDraft, route: RoutePlan) => void;
  pickMode: "start" | "stop" | null;
  onPickMode: (mode: "start" | "stop" | null) => void;
  pickedLocation: MapPick | null;
}) {
  const [vehicleId, setVehicleId] = useState(nextVehicleId);
  const [vehicleType, setVehicleType] = useState<CustomVehicleType>("e_cargo_van");
  const [startPoint, setStartPoint] = useState<DispatchPoint>(LANDMARKS[3]);
  const [stopPoint, setStopPoint] = useState<DispatchPoint>(
    LANDMARKS.find((point) => point.hub_id === "HUB-KRM") ?? LANDMARKS[0],
  );
  const [payload, setPayload] = useState(180);
  const [soc, setSoc] = useState(85);
  const [weather, setWeather] = useState<DispatchWeather>("CLEAR");
  const [route, setRoute] = useState<RoutePlan | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spec = VEHICLE_SPECS[vehicleType];
  const routeOrigin = useMemo(() => toDraftPoint(startPoint), [startPoint]);
  const routeDestination = useMemo(() => toDraftPoint(stopPoint), [stopPoint]);

  useEffect(() => {
    if (open) setVehicleId(nextVehicleId);
  }, [open, nextVehicleId]);

  useEffect(() => {
    if (!pickedLocation) return;
    if (pickedLocation.mode === "start") setStartPoint(pickedLocation.point);
    else setStopPoint(pickedLocation.point);
    setError(null);
  }, [pickedLocation]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let active = true;
    setRoute(null);
    setRouteLoading(true);
    setError(null);
    fetchDrivingRoute(routeOrigin, routeDestination, controller.signal)
      .then((nextRoute) => {
        if (active) setRoute(nextRoute);
      })
      .catch((reason: unknown) => {
        if (!active || (reason instanceof DOMException && reason.name === "AbortError")) return;
        setError(reason instanceof Error ? reason.message : "Could not calculate a driving route.");
      })
      .finally(() => {
        if (active) setRouteLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, routeOrigin, routeDestination]);

  const feasibility = route
    ? estimateTripEnergy(vehicleType, soc, payload, weather, route.distance_km, routeOrigin)
    : null;
  const insufficientRange = Boolean(feasibility && route && feasibility.true_range_km < route.distance_km);
  const maxPayload = spec.max_payload_kg;

  const updatePayload = (value: string) => {
    const next = Number(value);
    if (Number.isFinite(next)) setPayload(Math.max(0, Math.min(maxPayload, next)));
  };
  const updateSoc = (value: string) => {
    const next = Number(value);
    if (Number.isFinite(next)) setSoc(Math.max(10, Math.min(100, next)));
  };
  const selectPoint = (value: string, setPoint: (point: DispatchPoint) => void) => {
    const point = LANDMARKS.find((candidate) => `${candidate.lat},${candidate.lng},${candidate.hub_id ?? ""}` === value);
    if (point) setPoint(point);
  };
  const pointValue = (point: DispatchPoint) => `${point.lat},${point.lng},${point.hub_id ?? ""}`;

  const depart = () => {
    if (!route) return;
    try {
      onDispatch({
        vehicle_id: vehicleId,
        vehicle_type: vehicleType,
        start_point: startPoint,
        stop_point: stopPoint,
        payload_kg: payload,
        soc_pct: soc,
        weather_input: weather,
      }, route);
      onPickMode(null);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not dispatch this vehicle.");
    }
  };

  if (!open) return null;

  if (pickMode) {
    return (
      <div className="dispatch-pick-banner" role="status">
        <MapPinned size={17} />
        <span>Pick a {pickMode === "start" ? "start" : "stop"} point by clicking the Bengaluru map.</span>
        <button type="button" onClick={() => onPickMode(null)}>Cancel</button>
      </div>
    );
  }

  return (
    <div className="dispatch-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="dispatch-modal" role="dialog" aria-modal="true" aria-labelledby="dispatch-title">
        <header className="dispatch-modal-heading">
          <div>
            <p className="eyebrow">CUSTOM FLEET VEHICLE</p>
            <h2 id="dispatch-title">Dispatch EV</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close dispatch form" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="dispatch-form">
          <label className="form-field">
            <span>Vehicle ID</span>
            <input value={vehicleId} onChange={(event) => setVehicleId(event.target.value)} />
          </label>
          <label className="form-field">
            <span>Vehicle type</span>
            <select
              value={vehicleType}
              onChange={(event) => {
                const nextType = event.target.value as CustomVehicleType;
                setVehicleType(nextType);
                setPayload((current) => Math.min(current, VEHICLE_SPECS[nextType].max_payload_kg));
              }}
            >
              {Object.entries(VEHICLE_SPECS).map(([type, value]) => <option key={type} value={type}>{value.label}</option>)}
            </select>
          </label>
          <div className="dispatch-point-grid">
            <label className="form-field">
              <span>Start point</span>
              <select value={pointValue(startPoint)} onChange={(event) => selectPoint(event.target.value, setStartPoint)}>
                {LANDMARKS.map((point) => <option key={`start-${pointValue(point)}`} value={pointValue(point)}>{point.label}</option>)}
              </select>
              <button type="button" className="map-pick-button" onClick={() => onPickMode("start")}><MapPinned size={13} /> Pick on map</button>
            </label>
            <label className="form-field">
              <span>Stop point</span>
              <select value={pointValue(stopPoint)} onChange={(event) => selectPoint(event.target.value, setStopPoint)}>
                {LANDMARKS.map((point) => <option key={`stop-${pointValue(point)}`} value={pointValue(point)}>{point.label}</option>)}
              </select>
              <button type="button" className="map-pick-button" onClick={() => onPickMode("stop")}><MapPinned size={13} /> Pick on map</button>
            </label>
          </div>
          <div className="dispatch-input-grid">
            <label className="form-field">
              <span>Cargo weight <b className="tabular">{formatNumber(payload)} kg</b></span>
              <div className="range-number-input">
                <input type="range" min="0" max={maxPayload} step="5" value={payload} onChange={(event) => setPayload(Number(event.target.value))} aria-label="Cargo weight slider" />
                <input type="number" min="0" max={maxPayload} value={payload} onChange={(event) => updatePayload(event.target.value)} />
              </div>
              <small>Maximum capacity {formatNumber(maxPayload)} kg</small>
            </label>
            <label className="form-field">
              <span>Starting battery SoC <b className="tabular">{soc}%</b></span>
              <div className="range-number-input">
                <input type="range" min="10" max="100" step="1" value={soc} onChange={(event) => setSoc(Number(event.target.value))} aria-label="Starting battery SoC slider" />
                <input type="number" min="10" max="100" value={soc} onChange={(event) => updateSoc(event.target.value)} />
              </div>
            </label>
          </div>
          <label className="form-field">
            <span>Weather</span>
            <select value={weather} onChange={(event) => setWeather(event.target.value as DispatchWeather)}>
              <option value="CLEAR">Clear</option>
              <option value="RAIN">Rain</option>
              <option value="HEAVY_RAIN">Heavy rain</option>
              <option value="HOT">Hot</option>
            </select>
          </label>

          <section className="feasibility-card" aria-live="polite">
            <div className="feasibility-heading"><span><RouteIcon size={15} /> Pre-departure feasibility</span>{routeLoading && <span className="loading-label">Calculating route…</span>}</div>
            {route && feasibility ? (
              <>
                <div className="feasibility-metrics">
                  <div><span>Road distance</span><strong className="tabular">{formatNumber(route.distance_km, 1)} km</strong></div>
                  <div><span>Estimated ETA</span><strong className="tabular">{formatDuration(route.duration_sec)}</strong></div>
                  <div><span>OEM / true range</span><strong className="tabular">{formatNumber(feasibility.oem_range_km, 1)} / {formatNumber(feasibility.true_range_km, 1)} km</strong></div>
                  <div><span>Predicted arrival SoC</span><strong className={`tabular ${feasibility.arrival_soc_pct <= 0 ? "critical-text" : ""}`}>{formatNumber(feasibility.arrival_soc_pct, 1)}%</strong></div>
                </div>
                <div className="feasibility-losses">
                  <span>Range loss factors</span>
                  <b className="tabular">Load {formatNumber(feasibility.range_loss_load_km, 1)} km</b>
                  <b className="tabular">Weather {formatNumber(feasibility.range_loss_weather_km, 1)} km</b>
                  <b className="tabular">Terrain {formatNumber(feasibility.range_loss_terrain_km, 1)} km</b>
                  <b className="tabular">Thermal {formatNumber(feasibility.range_loss_thermal_km, 1)} km</b>
                </div>
                <div className={`feasibility-status ${insufficientRange ? "critical" : "healthy"}`}>
                  {insufficientRange ? <AlertTriangle size={14} /> : <BatteryCharging size={14} />}
                  <span>{insufficientRange
                    ? `Insufficient range — hub stop needed at ${feasibility.recommended_hub.hub_name}`
                    : "Ready to depart"}</span>
                </div>
                {route.warning && <p className="route-warning">{route.warning}</p>}
              </>
            ) : (
              <p className="route-placeholder">{error ?? (routeLoading ? "Fetching a real Bengaluru driving route." : "Choose start and stop points to calculate feasibility.")}</p>
            )}
          </section>
          {error && route && <p className="dispatch-error" role="alert">{error}</p>}
          <footer className="dispatch-modal-actions">
            <span className="dispatch-spec-note"><Zap size={13} /> {formatNumber(spec.battery_kwh, 1)} kWh · {formatNumber(spec.base_wh_per_km)} Wh/km</span>
            <button type="button" className="dispatch-submit" disabled={!route || routeLoading} onClick={depart}>Depart &amp; Track</button>
          </footer>
        </div>
      </section>
    </div>
  );
}

