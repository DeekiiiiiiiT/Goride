import { useEffect, useState } from 'react';
import { carLine, carName, type MyVehicle } from '../app/carBook';
import { useMine } from '../app/mine';
import type { Car } from './stock';

/** The person's vehicle, for saying what fits it. undefined while we look, null when there is none. A search never waits long for it. */
export function useCar(): Car | null | undefined {
  const got = useMine<MyVehicle>('/my-vehicle', 'vehicle'); const [slow, setSlow] = useState(false); const v = got.data?.vehicle;
  useEffect(() => { const timer = window.setTimeout(() => setSlow(true), 6000); return () => window.clearTimeout(timer); }, []);
  if (v) return { variant: v.catalogId, known: v.state === 'known', finish: v.finish, year: v.year, label: carName(v), line: carLine(v) };
  if (got.data || got.out) return null;
  return got.failed || slow ? { variant: null, year: null, label: '', line: '', again: got.again } : undefined;
}
