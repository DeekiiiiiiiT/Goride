-- Roam Plug: removing a vehicle keeps its fuel, odometer and service history.
--
-- The app says "Fuel logs stay", but the row was deleted and every log hangs off it with
-- ON DELETE CASCADE. A removed vehicle is now marked instead. Everything still goes with the
-- account: user_vehicle cascades from explorer.profile.
ALTER TABLE explorer.user_vehicle ADD COLUMN IF NOT EXISTS removed_at timestamptz;

COMMENT ON COLUMN explorer.user_vehicle.removed_at IS
  'When the person removed this vehicle. Never listed in the garage or logged to again; its history is kept.';

NOTIFY pgrst, 'reload schema';
