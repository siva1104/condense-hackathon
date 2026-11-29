import { AlertTriangle } from "lucide-react";
import type { FleetAlert } from "../types";
import { EmptyState, formatIstTime, Panel } from "./ui";

export function AlertsView({ alerts }: { alerts: FleetAlert[] }) {
  const sortedAlerts = [...alerts].sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp));
  return (
    <div className="view-content">
      <Panel title="Dispatch alert stream" eyebrow="THE-OUTLIER_DISPATCH-ALERTS" className="full-alerts-panel">
        {sortedAlerts.length === 0 ? (
          <EmptyState title="Waiting for live alerts" detail="The dispatch alert stream is empty until the API publishes alert events." />
        ) : (
          <div className="full-alert-list">
            {sortedAlerts.map((alert, index) => {
              const critical = alert.severity.toUpperCase() === "CRITICAL";
              return (
                <article className={`full-alert-row ${critical ? "critical" : ""}`} key={`${alert.vehicle_id}-${alert.timestamp}-${index}`}>
                  <span className={`full-alert-icon ${critical ? "critical" : ""}`}><AlertTriangle size={17} /></span>
                  <div className="full-alert-copy">
                    <div className="alert-title-row">
                      <strong>{alert.alert_type}</strong>
                      <span className={`severity-label ${critical ? "critical" : ""}`}>{alert.severity}</span>
                    </div>
                    <span className="alert-vehicle tabular">{alert.vehicle_id}</span>
                    <p>{alert.recommended_action}</p>
                  </div>
                  <time className="tabular">{formatIstTime(alert.timestamp)}</time>
                </article>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
