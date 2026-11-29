import { useEffect, useMemo, useState } from "react";
import { Activity, Moon, Plus, Sun, X } from "lucide-react";
import { DispatchVehicleModal } from "./components/DispatchVehicleModal";
import { AlertsView } from "./components/AlertsView";
import { DispatchAIView } from "./components/DispatchAIView";
import { HubsView } from "./components/HubsView";
import { LiveFleetView } from "./components/LiveFleetView";
import { OverviewView } from "./components/OverviewView";
import { RangeIntelligenceView } from "./components/RangeIntelligenceView";
import { Sidebar } from "./components/Sidebar";
import { formatIstTime } from "./components/ui";
import { useCustomVehicles } from "./hooks/useCustomVehicles";
import { useLiveSnapshot } from "./hooks/useLiveSnapshot";
import { CHARGING_HUBS } from "./lib/evPhysics";
import { curateFleetVehicles } from "./lib/fleetCurator";
import type { DashboardSnapshot, DispatchPoint, Theme, Vehicle, ViewName } from "./types";

const EMPTY_VEHICLES: Vehicle[] = [];
const THEME_STORAGE_KEY = "outlier-theme";
type PickMode = "start" | "stop";
type MapPick = { mode: PickMode; point: DispatchPoint; token: number };

const viewTitles: Record<ViewName, { title: string; eyebrow: string }> = {
  overview: { title: "Overview", eyebrow: "CONTROL TOWER" },
  fleet: { title: "Live Fleet", eyebrow: "VEHICLE TELEMETRY" },
  range: { title: "Range Intelligence", eyebrow: "FLEET EFFICIENCY" },
  hubs: { title: "Hubs & Geofences", eyebrow: "CHARGING NETWORK" },
  alerts: { title: "Alerts", eyebrow: "DISPATCH ALERT STREAM" },
  dispatch: { title: "Dispatch AI", eyebrow: "FLEET ASSISTANT" },
};

function currentIstDate(): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date());
}

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (lat2 - lat1) * radians;
  const longitudeDelta = (lng2 - lng1) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function mergeCustomVehicles(
  snapshot: DashboardSnapshot | null,
  customVehicles: ReturnType<typeof useCustomVehicles>["vehicles"],
): DashboardSnapshot | null {
  if (!snapshot && customVehicles.length === 0) return null;
  const baseHubs = snapshot?.hubs ?? CHARGING_HUBS.map((hub) => ({
    ...hub,
    vehicles_inside: [] as string[],
    recommended_for: 0,
  }));
  const curatedVehicles = curateFleetVehicles(snapshot?.vehicles ?? []);
  const vehicles: Vehicle[] = [...curatedVehicles, ...customVehicles];
  const curatedVehicleIds = new Set(curatedVehicles.map((vehicle) => vehicle.vehicle_id));
  const customAlerts = customVehicles.flatMap((vehicle) => vehicle.custom_alerts);
  const customGeofenceEvents = customVehicles.flatMap((vehicle) => vehicle.custom_geofence_events ?? []);
  const alerts = [
    ...(snapshot?.alerts ?? []).filter((alert) => curatedVehicleIds.has(alert.vehicle_id)),
    ...customAlerts,
  ]
    .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp));
  const geofenceEvents = [
    ...customGeofenceEvents,
    ...(snapshot?.geofence_events ?? []).filter((event) => curatedVehicleIds.has(event.vehicle_id)),
  ].sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp));
  const lossBreakdown = vehicles.reduce((totals, vehicle) => ({
    load: totals.load + vehicle.range_loss_load_km,
    weather: totals.weather + vehicle.range_loss_weather_km,
    terrain: totals.terrain + vehicle.range_loss_terrain_km,
    thermal: totals.thermal + vehicle.range_loss_thermal_km,
  }), { load: 0, weather: 0, terrain: 0, thermal: 0 });
  const activeCustomVehicles = customVehicles.filter((vehicle) => (
    vehicle.trip_status === "EN_ROUTE" || vehicle.trip_status === "CHARGING"
  )).length;
  const average = (field: "soc_pct" | "true_range_km") => vehicles.length
    ? vehicles.reduce((sum, vehicle) => sum + vehicle[field], 0) / vehicles.length
    : 0;
  const hubs = baseHubs.map((hub) => {
    const vehiclesInside = vehicles.filter((vehicle) => (
      vehicle.current_hub_id === hub.id
      || distanceMeters(vehicle.lat, vehicle.lng, hub.lat, hub.lng) <= 500
    )).map((vehicle) => vehicle.vehicle_id);
    const recommendedFor = vehicles.filter((vehicle) => vehicle.recommended_hub?.hub_id === hub.id).length;
    return {
      ...hub,
      vehicles_inside: vehiclesInside,
      recommended_for: recommendedFor,
    };
  });
  const now = new Date().toISOString();
  return {
    generated_at: snapshot?.generated_at ?? now,
    stats: {
      kafkaConnected: snapshot?.stats.kafkaConnected ?? false,
      telemetryCount: snapshot?.stats.telemetryCount ?? 0,
      alertCount: alerts.length,
      geofenceCount: geofenceEvents.length,
    },
    kpis: {
      active_vehicles: curatedVehicles.length + activeCustomVehicles,
      critical_vehicles: vehicles.filter((vehicle) => (
        vehicle.risk_score >= 60 || vehicle.pack_temp_c >= 48 || vehicle.range_deficit_km > 0
      )).length,
      high_temp_vehicles: vehicles.filter((vehicle) => vehicle.pack_temp_c >= 45).length,
      avg_soc_pct: average("soc_pct"),
      avg_true_range_km: average("true_range_km"),
      total_range_loss_km: vehicles.reduce((sum, vehicle) => sum + vehicle.range_loss_total_km, 0),
      loss_breakdown_km: lossBreakdown,
    },
    hubs,
    vehicles,
    alerts,
    geofence_events: geofenceEvents,
  };
}

export default function App() {
  const { snapshot, connection, error } = useLiveSnapshot();
  const custom = useCustomVehicles();
  const [activeView, setActiveView] = useState<ViewName>("overview");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [pickMode, setPickMode] = useState<PickMode | null>(null);
  const [pickedLocation, setPickedLocation] = useState<MapPick | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => (
    window.localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark"
  ));
  const dashboardSnapshot = useMemo(
    () => mergeCustomVehicles(snapshot, custom.vehicles),
    [snapshot, custom.vehicles],
  );
  const vehicles = dashboardSnapshot?.vehicles ?? EMPTY_VEHICLES;
  const selectedVehicle = vehicles.find((vehicle) => vehicle.vehicle_id === selectedVehicleId) ?? null;
  const page = viewTitles[activeView];
  const customSequence = custom.vehicles.reduce((max, vehicle) => {
    const match = /^BLR-CUSTOM-(\d+)$/i.exec(vehicle.vehicle_id);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0) + 1;
  const suggestedCustomId = `BLR-CUSTOM-${String(customSequence).padStart(2, "0")}`;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    if (vehicles.length === 0) {
      if (selectedVehicleId !== null) setSelectedVehicleId(null);
      return;
    }
    if (!selectedVehicleId || !vehicles.some((vehicle) => vehicle.vehicle_id === selectedVehicleId)) {
      setSelectedVehicleId(vehicles[0].vehicle_id);
    }
  }, [selectedVehicleId, vehicles]);

  const selectVehicle = (vehicleId: string) => {
    setSelectedVehicleId(vehicleId);
    setActiveView("overview");
  };

  const handleMapPick = (lat: number, lng: number) => {
    if (!pickMode) return;
    const nearbyHub = CHARGING_HUBS
      .map((hub) => ({ hub, distance: distanceMeters(lat, lng, hub.lat, hub.lng) }))
      .sort((left, right) => left.distance - right.distance)[0];
    const point: DispatchPoint = nearbyHub && nearbyHub.distance <= 100
      ? { label: nearbyHub.hub.name, lat: nearbyHub.hub.lat, lng: nearbyHub.hub.lng, hub_id: nearbyHub.hub.id }
      : { label: `Map point · ${lat.toFixed(5)}, ${lng.toFixed(5)}`, lat, lng };
    setPickedLocation({ mode: pickMode, point, token: Date.now() });
    setPickMode(null);
  };

  const handleDivert = async (vehicleId: string) => {
    setActionError(null);
    try {
      const route = await custom.divertToRecommendedHub(vehicleId);
      if (route.warning) setActionError(route.warning);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not divert the custom EV.");
    }
  };

  return (
    <div className="app-shell">
      <Sidebar
        activeView={activeView}
        onNavigate={setActiveView}
        connection={connection}
        snapshot={snapshot}
        error={error}
      />
      <main className="main-area">
        <header className="topbar">
          <div className="topbar-title">
            <span className="topbar-brandmark"><Activity size={18} /></span>
            <div><span className="eyebrow">VoltIQ · {page.eyebrow}</span><h1>{page.title}</h1></div>
          </div>
          <div className="topbar-meta">
            <span className={`topbar-live ${connection}`}><i />{connection === "live" ? "LIVE" : connection === "unreachable" ? "OFFLINE" : "CONNECTING"}</span>
            <span className="topbar-divider" />
            <span className="topbar-date">{currentIstDate()}<small>{formatIstTime(new Date().toISOString())}</small></span>
            <button
              className="theme-toggle"
              type="button"
              aria-label={theme === "dark" ? "Light" : "Dark"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            <button type="button" className="dispatch-open-button" onClick={() => setDispatchOpen(true)}>
              <Plus size={15} /> Dispatch EV
            </button>
          </div>
        </header>
        <div className="page-content">
          {actionError && (
            <div className="dispatch-action-notice" role="status">
              <span>{actionError}</span>
              <button type="button" aria-label="Dismiss message" onClick={() => setActionError(null)}><X size={14} /></button>
            </div>
          )}
          {activeView === "overview" && (
            <OverviewView
              snapshot={dashboardSnapshot}
              selectedVehicle={selectedVehicle}
              selectedVehicleId={selectedVehicleId}
              selectedHubId={selectedHubId}
              onSelectVehicle={selectVehicle}
              onSelectHub={setSelectedHubId}
              pickMode={pickMode}
              onMapPick={handleMapPick}
              onTogglePause={(vehicle) => custom.setPaused(vehicle.vehicle_id, !vehicle.paused)}
              onSetDemoSpeed={custom.setDemoSpeed}
              onDivert={handleDivert}
              onRemoveVehicle={custom.removeVehicle}
            />
          )}
          {activeView === "fleet" && (
            <LiveFleetView
              vehicles={vehicles}
              selectedVehicleId={selectedVehicleId}
              onSelectVehicle={selectVehicle}
              snapshotTime={snapshot?.generated_at ?? null}
              onTogglePause={(vehicle) => custom.setPaused(vehicle.vehicle_id, !vehicle.paused)}
              onSetDemoSpeed={custom.setDemoSpeed}
              onDivert={handleDivert}
              onRemoveVehicle={custom.removeVehicle}
            />
          )}
          {activeView === "range" && <RangeIntelligenceView vehicles={vehicles} />}
          {activeView === "hubs" && <HubsView hubs={dashboardSnapshot?.hubs ?? []} events={dashboardSnapshot?.geofence_events ?? []} />}
          {activeView === "alerts" && <AlertsView alerts={dashboardSnapshot?.alerts ?? []} />}
          {activeView === "dispatch" && <DispatchAIView />}
          <footer className="app-footer">
            <span>VoltIQ <i /> Real-Time EV Range &amp; Fleet Intelligence</span>
            <span>Condense Streaming API <b className={connection} /></span>
          </footer>
        </div>
      </main>
      <DispatchVehicleModal
        open={dispatchOpen}
        onClose={() => {
          setDispatchOpen(false);
          setPickMode(null);
        }}
        nextVehicleId={suggestedCustomId}
        onDispatch={(draft, route) => {
          custom.dispatchVehicle(draft, route);
          setSelectedVehicleId(draft.vehicle_id);
          setActiveView("overview");
        }}
        pickMode={pickMode}
        onPickMode={(mode) => {
          setPickMode(mode);
          if (mode) setActiveView("overview");
        }}
        pickedLocation={pickedLocation}
      />
    </div>
  );
}
