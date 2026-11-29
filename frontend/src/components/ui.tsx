import type { ReactNode } from "react";
import { AlertCircle, Radio } from "lucide-react";
import type { ConnectionStatus, DashboardSnapshot } from "../types";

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
