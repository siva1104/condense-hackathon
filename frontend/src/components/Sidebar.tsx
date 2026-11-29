import {
  Activity,
  Bell,
  Bot,
  CarFront,
  LayoutDashboard,
  MapPinned,
  Route,
  type LucideIcon,
} from "lucide-react";
import { ConnectionFooter } from "./ui";
import type { ConnectionStatus, DashboardSnapshot, ViewName } from "../types";

const navigation: { id: ViewName; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "fleet", label: "Live Fleet", icon: CarFront },
  { id: "range", label: "Range Intelligence", icon: Route },
  { id: "hubs", label: "Hubs & Geofences", icon: MapPinned },
  { id: "alerts", label: "Alerts", icon: Bell },
  { id: "dispatch", label: "Dispatch AI", icon: Bot },
];

export function Sidebar({
  activeView,
  onNavigate,
  connection,
  snapshot,
  error,
}: {
  activeView: ViewName;
  onNavigate: (view: ViewName) => void;
  connection: ConnectionStatus;
  snapshot: DashboardSnapshot | null;
  error: string | null;
}) {
  return (
    <aside className="sidebar">
      <a className="brand" href="#overview" onClick={(event) => {
        event.preventDefault();
        onNavigate("overview");
      }}>
        <span className="brand-mark"><Activity size={20} strokeWidth={2.2} /></span>
        <span><strong>VoltIQ</strong><small>Real-Time EV Range &amp; Fleet Intelligence</small></span>
      </a>
      <div className="sidebar-kicker">CONTROL CENTER</div>
      <nav className="side-nav" aria-label="Control tower views">
        {navigation.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            className={`nav-link ${activeView === id ? "active" : ""}`}
            onClick={() => onNavigate(id)}
            aria-current={activeView === id ? "page" : undefined}
          >
            <Icon size={17} strokeWidth={1.8} />
            <span>{label}</span>
            {id === "alerts" && snapshot && snapshot.kpis.critical_vehicles > 0 && (
              <span className="nav-indicator" aria-label={`${snapshot.kpis.critical_vehicles} critical vehicles`} />
            )}
          </button>
        ))}
      </nav>
      <ConnectionFooter connection={connection} snapshot={snapshot} error={error} />
    </aside>
  );
}
