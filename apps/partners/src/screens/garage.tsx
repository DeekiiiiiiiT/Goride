import { Link, useNavigate } from 'react-router-dom';
import { usePhone } from '../lib/device';
import { STEPS, type GarageStep } from '../lib/sections';
import { useBusiness } from '../lib/session';
import { Badge, Button, cx, Icon, Ring } from '../ui/kit';
import { StateCard } from '../ui/states';

const LOOK: Record<GarageStep['state'], string> = { done: 'border-success bg-success text-canvas', waiting: 'border-warning bg-surface text-warning', no: 'border-danger bg-surface text-danger', todo: 'border-primary bg-surface text-primary' };
/** What's left before a garage gets its first order. The server says how each thing stands. */
export function FirstDay({ steps }: { steps: GarageStep[] }) {
  const phone = usePhone(); const nav = useNavigate(); const { shop, isOwner, isManager, canSave } = useBusiness(); const done = steps.filter((s) => s.state === 'done').length;
  const to = (s: GarageStep) => (s.key === 'services' || s.key === 'orders' ? (isManager ? '/services' : null) : !isOwner || s.key === 'business' || s.state === 'done' || (s.key === 'mechanics' && s.state === 'waiting') ? null : s.key === 'mechanics' ? '/sections' : `/shops/${shop?.id}`);
  const next = steps.find((s) => (s.state === 'todo' || s.state === 'no') && to(s)); const half = Math.ceil(steps.length / 2);
  const go = next ? <Button look="primary" icon={STEPS[next.key].icon} disabled={!canSave} className="w-full lg:w-auto" onClick={() => nav(to(next)!)}>{STEPS[next.key].fix}</Button> : null;
  const row = (s: GarageStep, last: boolean) => {
    const path = to(s);
    const inside = <>
      <span className={cx('relative z-[1] grid h-8 w-8 shrink-0 place-items-center rounded-full border-2', LOOK[s.state])}><Icon name={s.state === 'done' ? 'check' : s.state === 'waiting' ? 'schedule' : s.state === 'no' ? 'priority_high' : STEPS[s.key].icon} size={18} /></span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1"><span className="font-semibold">{STEPS[s.key].name}</span>{s.state === 'waiting' ? <Badge look="low">Roam is checking</Badge> : s.state === 'no' ? <Badge look="out">{s.key === 'business' ? 'Paused' : s.key === 'orders' ? 'Turned off' : 'Not approved'}</Badge> : null}{s.state === 'no' && s.why ? <span className="basis-full text-[13px] [overflow-wrap:anywhere] text-muted">{s.why}</span> : null}</span>
      {path ? <Icon name="chevron_right" className="text-muted" /> : null}</>;
    const line = 'relative flex min-h-12 items-center gap-3 py-2';
    return <li key={s.key} data-step={s.key} data-state={s.state} className={cx('relative', !last && 'after:absolute after:bottom-[-12px] after:left-[15px] after:top-6 after:w-px after:bg-line after:content-[""]')}>{path ? <Link to={path} className={cx(line, 'rounded-lg hover:text-primary')}>{inside}</Link> : <span className={line}>{inside}</span>}</li>;
  };
  return (
    <>
      <section aria-label="Get your first order" className="card card-hero flex flex-col gap-5 p-5 lg:flex-row lg:items-center lg:gap-8 lg:p-8">
        <div className="flex flex-col items-center gap-4 lg:w-[320px] lg:shrink-0 lg:items-start"><Ring value={done} share={done / steps.length} colour="cyan" size={phone ? 112 : 148} under={`of ${steps.length}`} /><h2 className="!text-[22px]">Get your first order</h2>{phone ? null : go}</div>
        <div className="grid min-w-0 flex-1 grid-cols-1 lg:grid-cols-2 lg:gap-x-8 lg:border-l lg:border-line lg:pl-8"><ul>{steps.slice(0, half).map((s, i) => row(s, !phone && i === half - 1))}</ul><ul>{steps.slice(half).map((s, i) => row(s, i === steps.length - half - 1))}</ul></div>
      </section>
      {phone ? go : null}
    </>
  );
}
/** Home for a business that only fixes cars. */
export function GarageHome({ steps }: { steps: GarageStep[] | null }) {
  const nav = useNavigate();
  if (!steps) return <StateCard icon="build" title="Nothing here yet" text="An owner is setting up this shop." />;
  if (steps.some((s) => s.state !== 'done')) return <FirstDay steps={steps} />;
  return <StateCard icon="build" title="Your shop is on Roam Plug"><Button look="primary" icon="travel_explore" onClick={() => nav('/roam-plug')}>See your visits</Button></StateCard>;
}
