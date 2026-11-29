import { useEffect, useState } from "react";
import { Activity, Moon, Sun } from "lucide-react";
import { AlertsView } from "./components/AlertsView";
import { DispatchAIView } from "./components/DispatchAIView";
import { HubsView } from "./components/HubsView";
import { LiveFleetView } from "./components/LiveFleetView";
import { OverviewView } from "./components/OverviewView";
import { RangeIntelligenceView } from "./components/RangeIntelligenceView";
import { Sidebar } from "./components/Sidebar";
import { formatIstTime } from "./components/ui";
import { useLiveSnapshot } from "./hooks/useLiveSnapshot";
import type { Theme, Vehicle, ViewName } from "./types";

const EMPTY_VEHICLES: Vehicle[] = [];
const THEME_STORAGE_KEY = "outlier-theme";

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

export default function App() {
  const { snapshot, connection, error } = useLiveSnapshot();
  const [activeView, setActiveView] = useState<ViewName>("overview");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => (
    window.localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark"
  ));
  const vehicles = snapshot?.vehicles ?? EMPTY_VEHICLES;
  const selectedVehicle = vehicles.find((vehicle) => vehicle.vehicle_id === selectedVehicleId) ?? null;
  const page = viewTitles[activeView];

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
            <div><span className="eyebrow">THE OUTLIER · {page.eyebrow}</span><h1>{page.title}</h1></div>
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
          </div>
        </header>
        <div className="page-content">
          {activeView === "overview" && (
            <OverviewView
              snapshot={snapshot}
              selectedVehicle={selectedVehicle}
              selectedVehicleId={selectedVehicleId}
              theme={theme}
              onSelectVehicle={selectVehicle}
            />
          )}
          {activeView === "fleet" && (
            <LiveFleetView
              vehicles={vehicles}
              selectedVehicleId={selectedVehicleId}
              onSelectVehicle={selectVehicle}
              snapshotTime={snapshot?.generated_at ?? null}
            />
          )}
          {activeView === "range" && <RangeIntelligenceView vehicles={vehicles} />}
          {activeView === "hubs" && <HubsView hubs={snapshot?.hubs ?? []} events={snapshot?.geofence_events ?? []} />}
          {activeView === "alerts" && <AlertsView alerts={snapshot?.alerts ?? []} />}
          {activeView === "dispatch" && <DispatchAIView />}
          <footer className="app-footer">
            <span>THE OUTLIER <i /> EV Control Tower</span>
            <span>Condense Streaming API <b className={connection} /></span>
          </footer>
        </div>
      </main>
    </div>
  );
}
