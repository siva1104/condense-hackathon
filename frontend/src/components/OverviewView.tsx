import { AlertTriangle, ArrowUpRight, BatteryCharging, Gauge, Route, Thermometer, Zap } from "lucide-react";
import type { DashboardSnapshot, Theme, Vehicle } from "../types";
import { EmptyState, formatIstTime, formatNumber, isAtRisk, Panel } from "./ui";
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
          <span>{formatNumber(snapshot.stats.alertCount)} total alert events</span>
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

function SelectedVehicleInspector({ vehicle }: { vehicle: Vehicle | null }) {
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

  return (
    <Panel
      title="Selected Vehicle Inspector"
      eyebrow="VEHICLE DETAIL"
      action={<span className={`risk-badge ${isAtRisk(vehicle) ? "critical" : "healthy"}`}>{isAtRisk(vehicle) ? "At risk" : "Within range"}</span>}
      className="inspector-panel"
    >
      <div className="inspector-content">
        <div className="inspector-identity">
          <span className="inspector-vehicle-icon"><Zap size={19} /></span>
          <span><strong>{vehicle.vehicle_id}</strong><small>{vehicle.vehicle_type}</small></span>
          <span className="risk-score tabular">Risk {formatNumber(vehicle.risk_score)}</span>
        </div>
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
      </div>
    </Panel>
  );
}

export function OverviewView({
  snapshot,
  selectedVehicle,
  selectedVehicleId,
  theme,
  onSelectVehicle,
}: {
  snapshot: DashboardSnapshot | null;
  selectedVehicle: Vehicle | null;
  selectedVehicleId: string | null;
  theme: Theme;
  onSelectVehicle: (vehicleId: string) => void;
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
            <span><i className="legend-dot healthy" /> Healthy</span>
            <span><i className="legend-dot critical" /> Risk / thermal</span>
            <span><i className="legend-ring" /> 500 m hub geofence</span>
          </div>
          <LeafletMap
            vehicles={snapshot?.vehicles ?? []}
            hubs={snapshot?.hubs ?? []}
            selectedVehicleId={selectedVehicleId}
            theme={theme}
            onSelectVehicle={onSelectVehicle}
          />
        </Panel>
        <LiveAlerts snapshot={snapshot} />
      </section>

      <SelectedVehicleInspector vehicle={selectedVehicle} />
    </div>
  );
}
