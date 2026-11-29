import { useMemo } from "react";
import { ArrowDownRight, ChartNoAxesCombined } from "lucide-react";
import type { Vehicle } from "../types";
import { EmptyState, formatNumber, isAtRisk, Panel } from "./ui";

const factors = [
  { key: "range_loss_load_km", label: "Cargo Payload" },
  { key: "range_loss_weather_km", label: "Weather Drag / HVAC" },
  { key: "range_loss_terrain_km", label: "Road Grade / Surface" },
  { key: "range_loss_thermal_km", label: "Battery Thermal" },
] as const;

export function RangeIntelligenceView({ vehicles }: { vehicles: Vehicle[] }) {
  const analysis = useMemo(() => {
    const totals = factors.map((factor) => ({
      ...factor,
      value: vehicles.reduce((sum, vehicle) => sum + vehicle[factor.key], 0),
    }));
    return {
      totals,
      maxLoss: Math.max(...totals.map((factor) => factor.value), 0),
      affected: [...vehicles]
        .sort((left, right) => right.range_loss_total_km - left.range_loss_total_km)
        .slice(0, 8),
    };
  }, [vehicles]);

  if (vehicles.length === 0) {
    return <EmptyState title="Waiting for range telemetry" detail="Fleet-wide range loss analysis will populate from live vehicle snapshots." />;
  }

  return (
    <div className="view-content">
      <Panel title="Fleet range loss by factor" eyebrow="RANGE INTELLIGENCE" className="range-panel">
        <p className="panel-description">Aggregate impact across reporting vehicles, in kilometres.</p>
        <div className="factor-list">
          {analysis.totals.map((factor) => {
            const width = analysis.maxLoss > 0 ? (factor.value / analysis.maxLoss) * 100 : 0;
            return (
              <div className="factor-row" key={factor.key}>
                <div className="factor-label"><span>{factor.label}</span><strong className="tabular">{formatNumber(factor.value, 1)} km</strong></div>
                <div className="factor-track"><span style={{ width: `${width}%` }} /></div>
              </div>
            );
          })}
        </div>
        <div className="factor-total">
          <span><ChartNoAxesCombined size={15} /> Total fleet range loss</span>
          <strong className="tabular">{formatNumber(vehicles.reduce((sum, vehicle) => sum + vehicle.range_loss_total_km, 0), 1)} km</strong>
        </div>
      </Panel>

      <Panel title="Top affected vehicles" eyebrow="HIGHEST RANGE LOSS" className="affected-panel">
        <div className="affected-list">
          {analysis.affected.map((vehicle) => (
            <article key={vehicle.vehicle_id} className="affected-row">
              <span className={`affected-index ${isAtRisk(vehicle) ? "critical" : ""}`}><ArrowDownRight size={15} /></span>
              <span className="affected-name"><strong>{vehicle.vehicle_id}</strong><small>{vehicle.vehicle_type}</small></span>
              <span className="affected-soc tabular">{formatNumber(vehicle.soc_pct, 1)}% SoC</span>
              <span className="affected-loss tabular">{formatNumber(vehicle.range_loss_total_km, 1)} km</span>
            </article>
          ))}
        </div>
      </Panel>
    </div>
  );
}
