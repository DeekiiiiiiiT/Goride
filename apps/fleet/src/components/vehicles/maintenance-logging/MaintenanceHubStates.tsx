import React from "react";
import { btn, StateEmpty, StateError, StateLoading } from "./maintLook";

export function MaintenanceHubLoadingState() {
  return <StateLoading label="Loading your cars…" />;
}

export function MaintenanceHubErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  void message;
  return (
    <StateError
      title="Couldn't load Maintenance"
      message="Check your connection and try again. Nothing you saved is lost."
      onRetry={onRetry}
    />
  );
}

export function MaintenanceHubEmptyState({ onGoToVehicles }: { onGoToVehicles?: () => void }) {
  return (
    <StateEmpty
      title="No cars yet"
      message="Add your cars in Vehicles first. They show here as soon as they're added."
      action={
        onGoToVehicles ? (
          <button type="button" onClick={onGoToVehicles} className={btn.primary}>
            Go to Vehicles
          </button>
        ) : null
      }
    />
  );
}
