import { AlertTriangle, ArrowUpRight, BatteryCharging, Gauge, Pause, Route, Thermometer, Zap } from "lucide-react";
import type { DashboardSnapshot, DemoSpeed, Hub, Vehicle } from "../types";
import {
  CustomVehicleControls,
  EmptyState,
  formatIstTime,
  formatNumber,
  getVehicleOperationalState,
  isAtRisk,
  Panel,
  riskLevel,
  riskLevelLabel,
  VehicleStatusBadge,
} from "./ui";
import { LeafletMap } from "./LeafletMap";

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  critical = false,
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Zap;
  critical?: boolean;
}) {
  return (
    <article className={`metric-card ${critical ? "critical" : ""}`}>
      <div className="metric-label"><span>{label}</span><Icon size={16} strokeWidth={1.7} /></div>
      <strong className="metric-value tabular">{value}</strong>
      <span className="metric-detail">{detail}</span>
    </article>
  );
}

function LiveAlerts({ snapshot }: { snapshot: DashboardSnapshot | null }) {
  const alerts = [...(snapshot?.alerts ?? [])]
    .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp))
    .slice(0, 6);

  return (
    <Panel title="Active alerts" eyebrow="LIVE STREAM" className="alerts-panel">
      {alerts.length === 0 ? (
        <EmptyState
          title={snapshot ? "No active alerts" : "Waiting for alert stream"}
          detail={snapshot ? "No alerts are present in the latest snapshot." : "Alerts will appear here as soon as the API connects."}
        />
      ) : (
        <div className="alert-feed">
          {alerts.map((alert, index) => {
            const critical = alert.severity.toUpperCase() === "CRITICAL";
            return (
              <article className={`alert-row ${critical ? "critical" : ""}`} key={`${alert.vehicle_id}-${alert.timestamp}-${index}`}>
                <span className={`alert-mark ${critical ? "critical" : ""}`}><AlertTriangle size={15} /></span>
                <div className="alert-main">
                  <div className="alert-title-row">
                    <strong>{alert.alert_type}</strong>
                    <span className={`severity-label ${critical ? "critical" : ""}`}>{alert.severity}</span>
                  </div>
                  <span className="alert-vehicle tabular">{alert.vehicle_id}</span>
                  <p>{alert.recommended_action}</p>
                  <time className="tabular">{formatIstTime(alert.timestamp)}</time>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {snapshot && (
        <div className="panel-footnote">
          <span>{formatNumber(snapshot.stats.alertCount)} curated fleet alerts</span>
          <span className="tabular">{formatIstTime(snapshot.generated_at)}</span>
        </div>
      )}
    </Panel>
  );
}

function LossRow({ label, value, total }: { label: string; value: number; total: number }) {
  const width = total > 0 ? Math.min((value / total) * 100, 100) : 0;
  return (
    <div className="loss-row">
      <div className="loss-row-label"><span>{label}</span><strong className="tabular">{formatNumber(value, 1)} km</strong></div>
      <div className="loss-track"><span className="loss-fill" style={{ width: `${width}%` }} /></div>
    </div>
  );
}

function VehicleStateSoC({ vehicle, charging = false }: { vehicle: Vehicle; charging?: boolean }) {
  const width = Math.max(0, Math.min(100, vehicle.soc_pct));
  return (
    <div className={`vehicle-state-soc${charging ? " charging" : ""}`}>
      <div className="vehicle-state-soc-heading">
        <span>Battery SoC</span>
        <strong className="tabular">{formatNumber(vehicle.soc_pct, 1)}%</strong>
      </div>
      <div className="vehicle-state-soc-track">
        <span className="vehicle-state-soc-fill" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function InspectorStateRow({
  label,
  value,
  warning = false,
}: {
  label: string;
  value: string;
  warning?: boolean;
}) {
  return (
    <div className={`inspector-state-row${warning ? " warning" : ""}`}>
      <span>{label}</span>
      <strong className="tabular">{value}</strong>
    </div>
  );
}

function chargingHubName(vehicle: Vehicle, hubs: Hub[]): string | null {
  const currentHub = hubs.find((hub) => hub.id === vehicle.current_hub_id);
  if (currentHub) return currentHub.name;
  if (!hubs.length) return vehicle.recommended_hub?.hub_name ?? null;

  const radians = Math.PI / 180;
  const nearest = hubs
    .map((hub) => {
      const latitudeDelta = (hub.lat - vehicle.lat) * radians;
      const longitudeDelta = (hub.lng - vehicle.lng) * radians;
      const haversine = Math.sin(latitudeDelta / 2) ** 2
        + Math.cos(vehicle.lat * radians) * Math.cos(hub.lat * radians) * Math.sin(longitudeDelta / 2) ** 2;
      return { hub, distance: 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)) };
    })
    .sort((left, right) => left.distance - right.distance)[0];
  return nearest?.hub.name ?? vehicle.recommended_hub?.hub_name ?? null;
}

function SelectedVehicleInspector({
  vehicle,
  hubs,
  onTogglePause,
  onSetDemoSpeed,
  onDivert,
  onRemoveVehicle,
}: {
  vehicle: Vehicle | null;
  hubs: Hub[];
  onTogglePause: (vehicle: Vehicle) => void;
  onSetDemoSpeed: (vehicleId: string, speed: DemoSpeed) => void;
  onDivert: (vehicleId: string) => void;
  onRemoveVehicle: (vehicleId: string) => void;
}) {
  if (!vehicle) {
    return (
      <Panel title="Selected Vehicle Inspector" eyebrow="VEHICLE DETAIL" className="inspector-panel">
        <EmptyState title="No vehicle selected" detail="Select a live map marker or fleet row to inspect its range and battery telemetry." />
      </Panel>
    );
  }

  const lossRows = [
    { label: "Load", value: vehicle.range_loss_load_km },
    { label: "Weather", value: vehicle.range_loss_weather_km },
    { label: "Terrain", value: vehicle.range_loss_terrain_km },
    { label: "Thermal", value: vehicle.range_loss_thermal_km },
  ];
  const state = getVehicleOperationalState(vehicle);
  const moving = state === "moving";
  const hubName = state === "charging" ? chargingHubName(vehicle, hubs) : null;

  return (
    <Panel
      title="Selected Vehicle Inspector"
      eyebrow="VEHICLE DETAIL"
      action={
        <div className="inspector-status">
          <VehicleStatusBadge vehicle={vehicle} />
          {moving && (
            <span className={`risk-badge ${isAtRisk(vehicle) ? "critical" : "healthy"}`}>
              {riskLevelLabel(riskLevel(vehicle))}
            </span>
          )}
        </div>
      }
      className="inspector-panel"
    >
      <div className="inspector-content">
        <div className="inspector-identity">
          <span className="inspector-vehicle-icon"><Zap size={19} /></span>
          <span><strong>{vehicle.vehicle_id} {vehicle.is_custom && <i className="custom-tag">CUSTOM</i>}</strong><small>{vehicle.vehicle_type}</small></span>
          {moving && <span className="risk-score tabular">Risk {formatNumber(vehicle.risk_score)}/100</span>}
        </div>
        {moving ? (
          <>
            <div className="range-comparison">
              <div className="range-stat"><span>OEM range</span><strong className="tabular">{formatNumber(vehicle.oem_range_km, 1)} <small>km</small></strong></div>
              <ArrowUpRight size={15} className="range-arrow" />
              <div className="range-stat"><span>True range</span><strong className="tabular">{formatNumber(vehicle.true_range_km, 1)} <small>km</small></strong></div>
              <div className="range-loss-total"><span>Range loss</span><strong className="tabular">{formatNumber(vehicle.range_loss_total_km, 1)} <small>km</small></strong></div>
            </div>
            <div className="inspector-bottom">
              <div className="inspector-losses">
                <h3>Range loss breakdown</h3>
                {lossRows.map((row) => <LossRow key={row.label} label={row.label} value={row.value} total={vehicle.range_loss_total_km} />)}
              </div>
              <div className="battery-details">
                <h3>Battery & charging</h3>
                <div className="battery-stat"><Thermometer size={14} /><span>Pack temperature</span><strong className="tabular">{formatNumber(vehicle.pack_temp_c, 1)} °C</strong></div>
                <div className="battery-stat"><BatteryCharging size={14} /><span>Cell delta</span><strong className="tabular">{formatNumber(vehicle.cell_delta_mv, 1)} mV</strong></div>
                <div className="battery-stat"><Gauge size={14} /><span>Energy use</span><strong className="tabular">{formatNumber(vehicle.adjusted_wh_per_km, 1)} Wh/km</strong></div>
              </div>
              <div className="recommended-hub">
                <div><span className="micro-label">RECOMMENDED CHARGING HUB</span><strong>{vehicle.recommended_hub?.hub_name ?? "No hub recommendation"}</strong></div>
                <span className="recommended-distance tabular">{vehicle.recommended_hub ? `${formatNumber(vehicle.recommended_hub.distance_km, 1)} km` : "—"}</span>
                <p>{vehicle.recommended_hub?.reason ?? "No live recommendation is available for this vehicle."}</p>
              </div>
            </div>
          </>
        ) : (
          <div className={`inspector-state-panel ${state}`}>
            <VehicleStateSoC vehicle={vehicle} charging={state === "charging"} />
            <div className="inspector-state-rows">
              {state === "charging" && (
                <>
                  {hubName && <InspectorStateRow label="Charging at" value={hubName} />}
                  {vehicle.remaining_route_km > 0.2 && vehicle.trip_status !== "ARRIVED"
                    ? <InspectorStateRow label="Destination" value={`${formatNumber(vehicle.remaining_route_km, 1)} km left`} />
                    : <InspectorStateRow label="Trip Status" value="Completed · Taking Rest" />}
                  {vehicle.pack_temp_c >= 48
                    ? <InspectorStateRow label="Thermal Warning" value={`${formatNumber(vehicle.pack_temp_c, 1)} °C`} warning />
                    : <InspectorStateRow label="Pack Temp" value={`${formatNumber(vehicle.pack_temp_c, 1)} °C`} />}
                </>
              )}
              {state === "resting" && (
                <>
                  <InspectorStateRow label="Cargo" value="Unloaded (0 kg)" />
                  <InspectorStateRow label="Pack Temp" value={`${formatNumber(vehicle.pack_temp_c, 1)} °C`} />
                </>
              )}
              {state === "stopped" && (
                <>
                  <InspectorStateRow label="Destination" value={`${formatNumber(vehicle.remaining_route_km, 1)} km left to destination`} />
                  <InspectorStateRow label="True Range" value={`${formatNumber(vehicle.true_range_km, 1)} km`} />
                </>
              )}
            </div>
          </div>
        )}
        <CustomVehicleControls
          vehicle={vehicle}
          onTogglePause={onTogglePause}
          onSetDemoSpeed={onSetDemoSpeed}
          onDivert={onDivert}
          onRemove={onRemoveVehicle}
        />
      </div>
    </Panel>
  );
}

export function OverviewView({
  snapshot,
  selectedVehicle,
  selectedVehicleId,
  selectedHubId = null,
  onSelectVehicle,
  onSelectHub,
  pickMode,
  onMapPick,
  onTogglePause,
  onSetDemoSpeed,
  onDivert,
  onRemoveVehicle,
}: {
  snapshot: DashboardSnapshot | null;
  selectedVehicle: Vehicle | null;
  selectedVehicleId: string | null;
  selectedHubId?: string | null;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectHub?: (hubId: string) => void;
  pickMode: "start" | "stop" | null;
  onMapPick: (lat: number, lng: number) => void;
  onTogglePause: (vehicle: Vehicle) => void;
  onSetDemoSpeed: (vehicleId: string, speed: DemoSpeed) => void;
  onDivert: (vehicleId: string) => void;
  onRemoveVehicle: (vehicleId: string) => void;
}) {
  const kpis = snapshot?.kpis;
  return (
    <div className="view-content">
      <section className="metric-grid" aria-label="Live fleet KPIs">
        <MetricCard
          label="Active Fleet"
          value={formatNumber(kpis?.active_vehicles)}
          detail={snapshot ? `${formatNumber(snapshot.vehicles.length)} vehicles reporting` : "Awaiting live telemetry"}
          icon={Zap}
        />
        <MetricCard
          label="Average Battery SoC"
          value={kpis ? `${formatNumber(kpis.avg_soc_pct, 1)}%` : "—"}
          detail={kpis ? `${formatNumber(kpis.avg_true_range_km, 1)} km average true range` : "Awaiting live telemetry"}
          icon={BatteryCharging}
        />
        <MetricCard
          label="Real-Time Range Loss"
          value={kpis ? `${formatNumber(kpis.total_range_loss_km, 1)} km` : "—"}
          detail={snapshot ? "Aggregate fleet range impact" : "Awaiting live telemetry"}
          icon={Route}
        />
        <MetricCard
          label="Vehicles At Risk"
          value={formatNumber(kpis?.critical_vehicles)}
          detail={kpis ? `${formatNumber(kpis.high_temp_vehicles)} packs ≥ 45°C` : "Awaiting live telemetry"}
          icon={AlertTriangle}
          critical={Boolean(kpis?.critical_vehicles)}
        />
      </section>

      <section className="overview-grid">
        <Panel title="Bengaluru fleet map" eyebrow="LIVE VEHICLE MONITORING" className="map-panel">
          <div className="map-legend">
            <span>
              <i className="legend-marker vehicle normal">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M4.5 13.2 6 8.7a2 2 0 0 1 1.9-1.4h8.2A2 2 0 0 1 18 8.7l1.5 4.5v3.7a1 1 0 0 1-1 1h-1v-1.3h-10v1.3h-1a1 1 0 0 1-1-1z"/><path fill="#3b82f6" d="m7.1 8.6-.9 2.8h11.6l-.9-2.8a.7.7 0 0 0-.7-.5H7.8a.7.7 0 0 0-.7.5Z"/><circle cx="7.5" cy="14.6" r="1" fill="#3b82f6"/><circle cx="16.5" cy="14.6" r="1" fill="#3b82f6"/></svg>
              </i>
              Normal EV
            </span>
            <span>
              <i className="legend-marker vehicle critical">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M4.5 13.2 6 8.7a2 2 0 0 1 1.9-1.4h8.2A2 2 0 0 1 18 8.7l1.5 4.5v3.7a1 1 0 0 1-1 1h-1v-1.3h-10v1.3h-1a1 1 0 0 1-1-1z"/><path fill="#ef4444" d="m7.1 8.6-.9 2.8h11.6l-.9-2.8a.7.7 0 0 0-.7-.5H7.8a.7.7 0 0 0-.7.5Z"/><circle cx="7.5" cy="14.6" r="1" fill="#ef4444"/><circle cx="16.5" cy="14.6" r="1" fill="#ef4444"/></svg>
              </i>
              Critical / High-Risk EV
            </span>
            <span><i className="legend-state charging"><Zap size={12} fill="currentColor" /></i>Charging</span>
            <span><i className="legend-state stopped"><Pause size={11} /></i>Stopped</span>
            <span>
              <i className="legend-marker hub">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v14H5.5V5A1.5 1.5 0 0 1 7 3.5Z"/><path fill="#10b981" d="m13.1 6.5-4 6h2.8l-.6 5 4.1-6h-2.8z"/><path d="M9 19v2m6-2v2" fill="none" stroke="#fff" strokeLinecap="round" strokeWidth={1.5} /></svg>
              </i>
              Charging Hub
            </span>
          </div>
          <LeafletMap
            vehicles={snapshot?.vehicles ?? []}
            hubs={snapshot?.hubs ?? []}
            selectedVehicleId={selectedVehicleId}
            selectedHubId={selectedHubId}
            onSelectVehicle={onSelectVehicle}
            onSelectHub={onSelectHub}
            pickMode={pickMode}
            onMapPick={onMapPick}
          />
        </Panel>
        <LiveAlerts snapshot={snapshot} />
      </section>

      <SelectedVehicleInspector
        vehicle={selectedVehicle}
        hubs={snapshot?.hubs ?? []}
        onTogglePause={onTogglePause}
        onSetDemoSpeed={onSetDemoSpeed}
        onDivert={onDivert}
        onRemoveVehicle={onRemoveVehicle}
      />
    </div>
  );
}
