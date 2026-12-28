/** Roam Driver's fuel screen: the shared listener on this phone's own location. */
import { listenForReadings as listen, type PhoneWatch } from '@roam/fuel-core/gpsListener';
import { watchDriverGeolocation } from '../../../utils/nativeLocationAccess';

export { toReading } from '@roam/fuel-core/gpsListener';

export const listenForReadings = (
  onReading: Parameters<typeof listen>[0],
  onProblem: Parameters<typeof listen>[1],
  watch: PhoneWatch = watchDriverGeolocation,
) => listen(onReading, onProblem, watch);
