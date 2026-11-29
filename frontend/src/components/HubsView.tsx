import { ArrowDownLeft, ArrowUpRight, MapPin, Zap } from "lucide-react";
import type { GeofenceEvent, Hub } from "../types";
import { EmptyState, formatIstTime, formatNumber, Panel } from "./ui";

export function HubsView({ hubs, events }: { hubs: Hub[]; events: GeofenceEvent[] }) {
  const hubEvents = [...events]
    .filter((event) => ["HUB_ENTER", "HUB_EXIT"].includes(event.event_type.toUpperCase()))
    .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp));

  return (
    <div className="view-content hubs-layout">
      <Panel title="Bengaluru charging hubs" eyebrow="500 M GEOFENCES" className="hubs-panel">
        {hubs.length === 0 ? (
          <EmptyState title="Waiting for hub telemetry" detail="Charging hubs and geofence coverage will appear in the live snapshot." />
        ) : (
          <div className="hub-grid">
            {hubs.map((hub) => (
              <article className="hub-card" key={hub.id}>
                <div className="hub-card-top">
                  <span className="hub-card-icon"><Zap size={17} /></span>
                  <span className="hub-coverage">{hub.covered ? "Covered" : "Open"}</span>
                </div>
                <h3>{hub.name}</h3>
                <span className="hub-id tabular">{hub.id}</span>
                <div className="hub-card-metrics">
                  <div><span>Capacity</span><strong className="tabular">{formatNumber(hub.max_kw)} kW</strong></div>
                  <div><span>Inside 500 m</span><strong className="tabular">{formatNumber(hub.vehicles_inside.length)}</strong></div>
                  <div><span>Recommended</span><strong className="tabular">{formatNumber(hub.recommended_for)}</strong></div>
                </div>
                <div className="hub-coordinate tabular"><MapPin size={13} />{formatNumber(hub.lat, 4)}, {formatNumber(hub.lng, 4)}</div>
              </article>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Geofence activity" eyebrow="LIVE HUB ENTER / EXIT" className="geofence-panel">
        {hubEvents.length === 0 ? (
          <EmptyState
            title={events.length === 0 ? "Waiting for geofence events" : "No hub entry or exit events"}
            detail={events.length === 0 ? "Live HUB_ENTER and HUB_EXIT events will appear here." : "The current snapshot has no HUB_ENTER or HUB_EXIT events."}
          />
        ) : (
          <div className="geofence-list">
            {hubEvents.map((event, index) => {
              const isEntry = event.event_type.toUpperCase() === "HUB_ENTER";
              const EventIcon = isEntry ? ArrowDownLeft : ArrowUpRight;
              return (
                <article className="geofence-row" key={`${event.vehicle_id}-${event.timestamp}-${index}`}>
                  <span className="geofence-icon"><EventIcon size={16} /></span>
                  <div className="geofence-copy">
                    <strong>{event.vehicle_id} <span>{isEntry ? "entered" : "exited"}</span></strong>
                    <small>{event.hub_name} · {formatNumber(event.soc_pct, 1)}% SoC · {formatNumber(event.pack_temp_c, 1)} °C</small>
                  </div>
                  <time className="tabular">{formatIstTime(event.timestamp)}</time>
                </article>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
