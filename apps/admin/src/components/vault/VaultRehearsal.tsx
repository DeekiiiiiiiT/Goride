import { useEffect } from 'react';
import './vault.css';
import '../admin/home/home.css';
import { HomeCore } from '../admin/home/HomeCore';
import { VaultDoorCell } from '../admin/home/VaultDoorCell';

/**
 * The shapes on Home with nothing in them, painted once behind the closed door. The first time a browser paints
 * them takes a fifth of a second; doing it here keeps that out of the opening. Holds no data and no words.
 */
export default function VaultRehearsal({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    // Home's own file too, so it is here before it is needed.
    void import('../admin/AdminDashboard').catch(() => {});
    const t = setTimeout(onDone, 700);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div className="dv-home dv-rehearsal">
      <div className="dv-row1">
        <div className="dv-core"><HomeCore places={1} vehicles={1} blank /></div>
        <div className="dv-cells">
          {['stations', 'tolls', 'maps', 'vehicles', 'places'].map((dataset, i) => (
            <VaultDoorCell key={dataset} dataset={dataset} index={i} wide={i < 2} label="" score={50} blank />
          ))}
        </div>
      </div>
    </div>
  );
}
