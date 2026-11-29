import type { ReactNode } from "react";
import { AlertCircle, Pause, Play, Radio, Route, Trash2, Zap } from "lucide-react";
import type { ConnectionStatus, DashboardSnapshot, DemoSpeed, Vehicle } from "../types";

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

export function formatIstTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date)} IST`;
}

<<<<<<< HEAD
export type RiskLevel = "critical" | "high" | "normal";

/** Critical = the existing at-risk rule (risk score >= 60 or pack temp >= 48°C). */
export const CRITICAL_RISK_SCORE = 60;
export const HIGH_RISK_SCORE = 35;
export const CRITICAL_PACK_TEMP_C = 48;
export const HIGH_PACK_TEMP_C = 45;

export function isAtRisk(vehicle: { risk_score: number; pack_temp_c: number }): boolean {
  return vehicle.risk_score >= CRITICAL_RISK_SCORE || vehicle.pack_temp_c >= CRITICAL_PACK_TEMP_C;
}

export function riskLevel(vehicle: { risk_score: number; pack_temp_c: number }): RiskLevel {
  if (isAtRisk(vehicle)) return "critical";
  if (vehicle.risk_score >= HIGH_RISK_SCORE || vehicle.pack_temp_c >= HIGH_PACK_TEMP_C) return "high";
  return "normal";
}

export function riskLevelLabel(level: RiskLevel): string {
  if (level === "critical") return "Critical risk";
  if (level === "high") return "High risk";
  return "Normal";
=======
export function isAtRisk(vehicle: { risk_score: number; pack_temp_c: number; range_deficit_km?: number }): boolean {
  return vehicle.risk_score >= 60 || vehicle.pack_temp_c >= 48 || (vehicle.range_deficit_km ?? 0) > 0;
}

export type VehicleVisualState = "charging" | "stopped" | "moving";

export function getVehicleVisualState(vehicle: Pick<Vehicle, "charging_state" | "speed_kmph">): VehicleVisualState {
  const chargingState = vehicle.charging_state.trim().toUpperCase();
  if (chargingState === "CHARGING" || chargingState === "FAST_CHARGING") return "charging";
  if (chargingState === "IDLE" || vehicle.speed_kmph <= 1) return "stopped";
  return "moving";
}

export function VehicleStatusBadge({ vehicle }: { vehicle: Vehicle }) {
  const state = getVehicleVisualState(vehicle);
  const criticalMoving = state === "moving" && isAtRisk(vehicle);
  const className = `vehicle-state-badge ${state}${criticalMoving ? " critical" : ""}`;

  if (state === "charging") {
    return (
      <span className={className} aria-label="⚡ CHARGING">
        <Zap size={12} fill="currentColor" />
        <span>CHARGING</span>
      </span>
    );
  }
  if (state === "stopped") {
    return (
      <span className={className} aria-label="STOPPED">
        <Pause size={11} />
        <span>STOPPED</span>
      </span>
    );
  }
  return (
    <span className={className} aria-label={`MOVING at ${formatNumber(vehicle.speed_kmph, 1)} km/h`}>
      <i />
      <span>MOVING · {formatNumber(vehicle.speed_kmph, 1)} km/h</span>
    </span>
  );
}

export function CustomVehicleControls({
  vehicle,
  onTogglePause,
  onSetDemoSpeed,
  onDivert,
  onRemove,
}: {
  vehicle: Vehicle;
  onTogglePause?: (vehicle: Vehicle) => void;
  onSetDemoSpeed?: (vehicleId: string, speed: DemoSpeed) => void;
  onDivert?: (vehicleId: string) => void;
  onRemove?: (vehicleId: string) => void;
}) {
  if (!vehicle.is_custom) return null;
  const canDrive = vehicle.trip_status === "EN_ROUTE";
  return (
    <div className="custom-vehicle-controls" onClick={(event) => event.stopPropagation()}>
      <button type="button" title={vehicle.paused ? "Resume trip" : "Pause trip"} disabled={!canDrive} onClick={() => onTogglePause?.(vehicle)}>
        {vehicle.paused ? <Play size={12} /> : <Pause size={12} />}
        <span>{vehicle.paused ? "Resume" : "Pause"}</span>
      </button>
      <label className="demo-speed-control">
        <span>Speed</span>
        <select
          aria-label={`Demo speed for ${vehicle.vehicle_id}`}
          value={vehicle.demo_speed ?? 1}
          disabled={!canDrive}
          onChange={(event) => onSetDemoSpeed?.(vehicle.vehicle_id, Number(event.target.value) as DemoSpeed)}
        >
          <option value="1">1x</option>
          <option value="3">3x</option>
          <option value="5">5x</option>
        </select>
      </label>
      <button type="button" title="Divert to recommended hub" disabled={!canDrive} onClick={() => onDivert?.(vehicle.vehicle_id)}>
        <Route size={12} /><span>Divert</span>
      </button>
      <button type="button" className="remove-custom-vehicle" title="Remove custom vehicle" onClick={() => onRemove?.(vehicle.vehicle_id)}>
        <Trash2 size={12} /><span>Remove</span>
      </button>
    </div>
  );
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon"><Radio size={18} /></span>
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  );
}

export function Panel({
  children,
  title,
  eyebrow,
  action,
  className = "",
}: {
  children: ReactNode;
  title: string;
  eyebrow?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      <header className="panel-heading">
        <div>
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h2>{title}</h2>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function ConnectionFooter({
  connection,
  snapshot,
  error,
}: {
  connection: ConnectionStatus;
  snapshot: DashboardSnapshot | null;
  error: string | null;
}) {
  const label = connection === "live"
    ? "Condense Stream Live"
    : connection === "unreachable"
      ? "API Unreachable"
      : "Connecting";

  return (
    <div className="connection-footer" aria-live="polite">
      <div className={`connection-state ${connection}`}>
        <span className="connection-dot" />
        <strong>{label}</strong>
      </div>
      <div className="connection-details">
        <span>Events <b className="tabular">{formatNumber(snapshot?.stats.telemetryCount)}</b></span>
        <span>Updated <b className="tabular">{formatIstTime(snapshot?.generated_at)}</b></span>
      </div>
      {error && (
        <p className="connection-error"><AlertCircle size={13} />{error}</p>
      )}
    </div>
  );
}
