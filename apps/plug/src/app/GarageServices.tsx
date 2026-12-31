import { useNavigate } from 'react-router-dom';
import { lookOf } from './kinds';
import type { Pack } from './country';
import { amount, areaOf, doesIt, flipJob, flipProblem, MOST_JOBS, openWords, partsWords, priceOf, PROBLEM, problemOf, serviceLook, sizeName, usePick, type Garage, type Offer, type Problem, type Size } from './jobs';
import { SizePill } from './Mechanics';
import { Icon, Say, Tile, toast } from './parts';

/** What they'd book here: only what this shop does, for a car this big. */
export function chosenHere(garage: Garage, services: string[], size: Size, problem?: Problem | null): { jobs: Offer[]; total: number | null; look: boolean; problem: Problem | null } {
  const jobs = garage.services.filter((o) => services.includes(o.service) && doesIt(o, size)); const set = jobs.filter((o) => o.mode === 'set');
  const wrong = garage.problems && problem ? problem : null;
  return { jobs, problem: wrong, total: set.length || wrong ? set.reduce((n, o) => n + (priceOf(o, size) || 0), (wrong && garage.fee) || 0) : null, look: Boolean(wrong) || jobs.some((o) => o.mode === 'look') };
}
/** The first row: something's wrong, and they'll look for what. */
function Wrong({ garage, pack, picked, onClick }: { garage: Garage; pack: Pack | null; picked: Problem | null; onClick: () => void }) {
  const words = [picked ? areaOf(picked.area).label : null, garage.fee ? (garage.feeOff ? 'Fee comes off if they fix it' : 'Fee to look at it') : null].filter(Boolean).join('. ');
  const inside = <><Tile look={PROBLEM} /><span className="mid"><span className="rp-name">Something's wrong</span>{words ? <span className="rp-sub">{words}</span> : null}</span><b>{garage.fee ? amount(garage.fee, pack) : 'Free check'}</b></>;
  return garage.taking ? <button type="button" className="rp-offer" data-live-row="service" data-live-name="problem" aria-pressed={Boolean(picked)} onClick={onClick}>{inside}<span className="rp-box">{picked ? <Icon name="check" /> : null}</span></button> : <div className="rp-offer" data-live-row="service" data-live-name="problem">{inside}</div>;
}
/** The Services tab of a mechanic's page. Plan: docs/plans/plug-mechanics.md §9.1, M4. */
export function GarageServices({ garage, pack, size, far, onSize }: { garage: Garage; pack: Pack | null; size: Size; far: string; onSize: () => void }) {
  const pick = usePick(); const open = openWords(garage.open, garage.timeZone); const here = chosenHere(garage, pick.services, size).jobs.map((o) => o.service);
  const navigate = useNavigate(), wrong = problemOf(pick.problem);
  const tick = (o: Offer) => {
    // Picked for another shop and not done here: they don't use up the five.
    if (!pick.services.includes(o.service) && here.length >= MOST_JOBS) { toast(`Up to ${MOST_JOBS} at a time`); return; }
    if (!flipJob(o.service)) toast(`Up to ${MOST_JOBS} at a time`);
  };
  return (
    <section aria-label="Services">
      <div className="rp-card rp-garagehead"><Tile look={lookOf('mechanic_garage')} /><span className="mid"><span className="rp-name">{garage.address || garage.parish}</span><span className="rp-sub chips">{far ? <span>{far}</span> : null}{open ? <span className={`rp-chip ${open.open ? 'good dot' : 'bad'}`}>{open.text}</span> : null}</span></span></div>
      {garage.taking ? null : <p className="rp-line" role="status" style={{ alignItems: 'center' }}><Icon name="call" /><span>Not taking orders now. Call them.</span></p>}
      {garage.services.length || garage.problems ? <>
        <div className="rp-forsize"><h2>Prices for</h2><SizePill size={size} onClick={onSize} /></div>
        <div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{garage.problems ? <Wrong garage={garage} pack={pack} picked={wrong} onClick={() => { if (wrong || problemOf(pick.problem && { ...pick.problem, off: false })) flipProblem(); else navigate(`/mechanics/problem?shop=${encodeURIComponent(garage.place)}`); }} /> : null}{garage.services.map((o) => {
          const does = doesIt(o, size), price = priceOf(o, size), on = here.includes(o.service);
          const inside = <><Tile look={serviceLook(o.service)} /><span className="mid"><span className="rp-name">{o.name}</span><span className="rp-sub">{does ? partsWords(o) : `Not for ${sizeName(size).toLowerCase().replace(/^suv/, 'SUV')}`}</span></span>{price == null ? null : <b>{amount(price, pack)}</b>}</>;
          return garage.taking ? <button key={o.service} type="button" className="rp-offer" data-live-row="service" data-live-name={o.service} aria-pressed={on} disabled={!does} onClick={() => tick(o)}>{inside}{does ? <span className="rp-box">{on ? <Icon name="check" /> : null}</span> : null}</button> : <div key={o.service} className="rp-offer" data-live-row="service" data-live-name={o.service}>{inside}</div>;
        })}</div></> : <Say look={lookOf('mechanic_garage')} title="No services listed yet" />}
    </section>
  );
}
