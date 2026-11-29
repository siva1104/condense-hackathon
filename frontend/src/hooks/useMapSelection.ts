import { useCallback, useState } from "react";

export type MapSelection = {
    selectedVehicleId: string | null;
    selectedHubId: string | null;
    selectVehicle: (vehicleId: string) => void;
    selectHub: (hubId: string) => void;
    clearHub: () => void;
    clearSelection: () => void;
};

/**
 * Shared selection state for the fleet map. Vehicles and charging stations are
 * tracked separately so a vehicle click never clears a hub selection (and vice versa).
 */
export function useMapSelection(initialVehicleId: string | null = null): MapSelection {
    const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(initialVehicleId);
    const [selectedHubId, setSelectedHubId] = useState<string | null>(null);

    const selectVehicle = useCallback((vehicleId: string) => {
        setSelectedVehicleId(vehicleId);
    }, []);

    const selectHub = useCallback((hubId: string) => {
        setSelectedHubId(hubId);
    }, []);

    const clearHub = useCallback(() => {
        setSelectedHubId(null);
    }, []);

    const clearSelection = useCallback(() => {
        setSelectedVehicleId(null);
        setSelectedHubId(null);
    }, []);

    return { selectedVehicleId, selectedHubId, selectVehicle, selectHub, clearHub, clearSelection };
}
