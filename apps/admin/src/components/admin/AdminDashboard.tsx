// Design: docs/stitch/dominion-vault/sample
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AppWindow, Car, History, Map as MapIcon, RefreshCw } from 'lucide-react';
import { API_ENDPOINTS } from '../../services/apiConfig';
import { useAuth } from '../auth/AuthContext';
import { HomeAlert } from './home/HomeAlert';
import { HomeCore } from './home/HomeCore';
import { HomeSheet } from './home/HomeSheet';
import { HomeFailed, HomeLoading, PartFailed } from './home/HomeStates';
import { VaultDoorCell, datasetLook } from './home/VaultDoorCell';
import { DATASET_PAGE, changeDetail, changeTitle, datasetLabel, doorRows, lastScored, when, type Change, type Consumer, type Score } from './home/homeFormat';

interface AdminDashboardProps {
  onNavigate: (page: string) => void;
}

/** Changes shown on the page; the rest open in a panel. */
const SHOWN = 5;

export function AdminDashboard({ onNavigate }: AdminDashboardProps) {
  const { session } = useAuth();
  const accessToken = session?.access_token;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const loadedOnce = useRef(false);
  const [sheet, setSheet] = useState<'changes' | 'apps' | null>(null);
  const [failed, setFailed] = useState(false);
  const [qualityFailed, setQualityFailed] = useState(false);
  const [changesFailed, setChangesFailed] = useState(false);
  const [appsFailed, setAppsFailed] = useState(false);
  const [stationLine, setStationLine] = useState<string | null>(null);
  const [scores, setScores] = useState<Score[]>([]);
  const [changes, setChanges] = useState<Change[]>([]);
  const [consumers, setConsumers] = useState<Consumer[]>([]);
  const [placesWaiting, setPlacesWaiting] = useState<number | null>(null);
  const [vehiclesWaiting, setVehiclesWaiting] = useState<number | null>(null);
  const [scoredAt, setScoredAt] = useState<string | null>(null);

  const load = async () => {
    if (!accessToken) return;
    // The page stays on screen while it refreshes; only the first load shows empty shapes.
    if (loadedOnce.current) setRefreshing(true);
    else setLoading(true);
    const headers = { Authorization: `Bearer ${accessToken}` };
    try {
      const [qualityRes, changesRes, appsRes, statsRes, vehiclesRes, placesRes] = await Promise.all([
        fetch(`${API_ENDPOINTS.catalog}/admin/quality`, { headers }),
        fetch(`${API_ENDPOINTS.catalog}/admin/changes`, { headers }),
        fetch(`${API_ENDPOINTS.catalog}/admin/consumers`, { headers }),
        fetch(`${API_ENDPOINTS.admin}/admin-stats`, { headers }),
        fetch(`${API_ENDPOINTS.admin}/admin/vehicle-catalog-pending-requests?status=open&limit=1`, { headers }),
        fetch(`${API_ENDPOINTS.explorer}/admin/coverage`, { headers }),
      ]);
      const qualityOk = qualityRes.ok;
      const changesOk = changesRes.ok;
      const appsOk = appsRes.ok;
      const statsOk = statsRes.ok;
      setQualityFailed(!qualityOk);
      setChangesFailed(!changesOk);
      setAppsFailed(!appsOk);
      const quality = qualityOk ? await qualityRes.json() : { scores: [] };
      const changeBody = changesOk ? await changesRes.json() : { changes: [] };
      const apps = appsOk ? await appsRes.json() : { consumers: [] };
      const stats = statsOk ? await statsRes.json() : {};
      const vehicles = vehiclesRes.ok ? await vehiclesRes.json() : { total: 0 };
      const places = placesRes.ok ? await placesRes.json() : { pending: 0 };

      const nextScores: Score[] = quality.scores || [];
      setScores(qualityOk ? nextScores : []);
      setChanges(changesOk ? (changeBody.changes || []) : []);
      setConsumers(appsOk ? (apps.consumers || []) : []);
      setScoredAt(qualityOk ? lastScored(nextScores) : null);

      const totalStations = stats.fuelStationCount;
      const verifiedStations = stats.stationVerified;
      const countsKnown = statsOk
        && typeof totalStations === 'number'
        && typeof verifiedStations === 'number';
      setStationLine(countsKnown ? `${verifiedStations} verified of ${totalStations}` : null);
      setPlacesWaiting(placesRes.ok ? Number(places.pending || 0) : null);
      setVehiclesWaiting(vehiclesRes.ok ? Number(vehicles.total || 0) : null);
      setFailed(false);
      loadedOnce.current = true;
    } catch {
      loadedOnce.current = false;
      setFailed(true);
      setPlacesWaiting(null);
      setVehiclesWaiting(null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load();
  }, [accessToken]);

  if (loading) return <HomeLoading />;
  if (failed) return <HomeFailed onRetry={() => void load()} />;

  const retry = () => void load();
  const rows = doorRows(scores);
  const lookOf = (color: string) => ({ '--c': `var(${color})` } as CSSProperties);
  const amount = (count: number | null) => (count === null ? '–' : count.toLocaleString('en-US'));
  const total = placesWaiting !== null && vehiclesWaiting !== null ? placesWaiting + vehiclesWaiting : null;

  const changeLines = (list: Change[]) => list.map((row) => {
    const { icon: Icon, color } = datasetLook(row.dataset);
    return (
      <li key={row.id} className="dv-line">
        <span className="dv-tile" style={lookOf(color)} aria-hidden><Icon size={20} /></span>
        <span><strong>{changeTitle(row)}</strong><small>{changeDetail(row)}</small></span>
        <Moment iso={row.created_at} />
      </li>
    );
  });
  const changesPart = (list: Change[]) => (changesFailed
    ? <PartFailed onRetry={retry} />
    : changes.length === 0 ? <div className="dv-none">No changes yet</div> : <ul>{changeLines(list)}</ul>);
  const appsPart = appsFailed ? <PartFailed onRetry={retry} /> : consumers.length === 0 ? <div className="dv-none">No apps yet</div> : (
    <ul>
      {consumers.map((app) => (
        <li key={app.app_key || app.name} className="dv-line">
          <span className="dv-tile" style={lookOf('--dv-vehicles')} aria-hidden><AppWindow size={20} /></span>
          <strong>{app.name || app.app_key}</strong>
          <Moment iso={app.last_sync_at} />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="dv dv-home" data-testid="dominion-home">
      <div className="dv-title">
        <h1>Overview</h1>
        <HomeAlert />
        <span className="dv-gap" />
        <button type="button" className="dv-btn" disabled={refreshing} aria-busy={refreshing || undefined} onClick={retry}>
          <RefreshCw size={17} aria-hidden className={refreshing ? 'dv-spinning' : undefined} />Refresh
        </button>
      </div>

      <div className="dv-row1">
        <div className="dv-core">
          <button
            type="button"
            className="dv-ring"
            data-testid="home-waiting"
            aria-label={`${total === null ? 'Waiting count not loaded' : `${total} waiting`}. Open change requests`}
            onClick={() => onNavigate('change-requests')}
          >
            <HomeCore places={placesWaiting} vehicles={vehiclesWaiting} />
          </button>
          <div className="dv-split">
            <button type="button" className="dv-btn" style={lookOf('--dv-places')} onClick={() => onNavigate('places-review')}><MapIcon size={19} aria-hidden />Places<b>{amount(placesWaiting)}</b></button>
            <button type="button" className="dv-btn" style={lookOf('--dv-vehicles')} onClick={() => onNavigate('pending-motor-vehicles')}><Car size={19} aria-hidden />Vehicles<b>{amount(vehiclesWaiting)}</b></button>
          </div>
        </div>

        <div className="dv-cells">
          {qualityFailed ? <PartFailed onRetry={retry} /> : rows.map((row, i) => {
            const key = row.dataset || 'dataset';
            return (
              <VaultDoorCell
                key={key}
                dataset={key}
                index={i}
                wide={i < 2}
                label={datasetLabel(key)}
                score={row.score}
                detail={key === 'stations' ? (stationLine ?? 'Count not loaded') : null}
                onOpen={() => onNavigate(DATASET_PAGE[key] || 'dashboard')}
              />
            );
          })}
          {scoredAt && !qualityFailed ? <p className="dv-scored">Scored {lowerFirst(when(scoredAt))}</p> : null}
        </div>
      </div>

      <div className="dv-row2">
        <section className="dv-panel">
          <h2>Recent changes</h2>
          {changesPart(changes.slice(0, SHOWN))}
          {changes.length > SHOWN ? <button type="button" className="dv-btn dv-more" onClick={() => setSheet('changes')}>See all {changes.length}</button> : null}
        </section>
        <section className="dv-panel">
          <h2>Apps last sync</h2>
          {appsPart}
        </section>
      </div>

      <div className="dv-two">
        <button type="button" className="dv-btn" onClick={() => setSheet('changes')}><History size={18} aria-hidden />Changes</button>
        <button type="button" className="dv-btn" onClick={() => setSheet('apps')}><AppWindow size={18} aria-hidden />Apps</button>
        <button type="button" className="dv-ico" aria-label="Refresh" disabled={refreshing} onClick={retry}><RefreshCw size={19} aria-hidden className={refreshing ? 'dv-spinning' : undefined} /></button>
      </div>

      <HomeSheet title="Recent changes" open={sheet === 'changes'} onClose={() => setSheet(null)}>{changesPart(changes)}</HomeSheet>
      <HomeSheet title="Apps last sync" open={sheet === 'apps'} onClose={() => setSheet(null)}>{appsPart}</HomeSheet>
    </div>
  );
}

const lowerFirst = (words: string) => (/^(Today|Yesterday)/.test(words) ? words.charAt(0).toLowerCase() + words.slice(1) : words);

function Moment({ iso }: { iso?: string | null }) {
  const [day, time] = when(iso).split(', ');
  return <time dateTime={iso || undefined}><span>{day}</span>{time ? <span>{time}</span> : null}</time>;
}
