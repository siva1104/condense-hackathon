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

export function isAtRisk(vehicle: { risk_score: number; pack_temp_c: number }): boolean {
  return vehicle.risk_score >= 60 || vehicle.pack_temp_c >= 48;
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
