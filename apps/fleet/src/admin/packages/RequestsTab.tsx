/** What companies asked for (screens 10 and 11). */
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button, CompanyAvatar, cx, EmptyState, ErrorState, Icon, LoadingRows } from '../revamp/ui';
import { askedWords } from '../../plan/planLook';
import { useChange, usePlans, type FeaturesAnswer, type PackagesAnswer, type PlanRequest, type Read, type RequestsAnswer } from './packagesApi';
import { FeatureIcon, Foot, MiniLid, Pop, Problem, StateChip, TextField, useBusy } from './packagesUi';
import { CompanyDo, type CompanyJob } from './CompanyDo';
import type { Go } from './PackagesPage';

const asks = (r: PlanRequest) => (r.kind === 'package' ? `Move to ${r.what}` : r.kind === 'reads' && r.reads ? `${r.reads.toLocaleString('en-US')} more photo reads` : r.what);
const picture = (r: PlanRequest, size = 48) => (r.kind === 'package' ? <MiniLid name={r.what} className={size > 40 ? '!min-h-[40px] !px-3.5 !text-[15px]' : undefined} /> : <FeatureIcon feature={r.feature ?? 'reads'} size={size} />);

export function RequestsTab({ token, features, packages, go, reload }: { token: string; features: Read<FeaturesAnswer>; packages: Read<PackagesAnswer>; go: Go; reload: () => void }) {
  const asked = usePlans<RequestsAnswer>(token, 'requests', { state: 'asked' });
  const [from, setFrom] = useState(0);
  const answered = usePlans<RequestsAnswer>(token, 'requests', { state: 'answered', from });
  const [no, setNo] = useState<PlanRequest | null>(null);
  const [job, setJob] = useState<{ org: string; job: CompanyJob } | null>(null);
  const again = () => { asked.reload(); answered.reload(); reload(); };
  if (!asked.data || !answered.data) {
    const say = asked.error ?? answered.error;
    return say ? <ErrorState title={say} onRetry={again} /> : <LoadingRows rows={4} />;
  }
  // A smaller part has its switch inside its feature.
  const partOf = (key: string | null | undefined) => features.data?.features.find((f) => f.key === key)?.partOf;
  const add = (r: PlanRequest) => setJob({ org: r.organizationId, job: r.kind === 'package' ? { kind: 'package', packageId: r.packageId ?? undefined } : r.kind === 'feature' ? (partOf(r.feature) ? { kind: 'feature', feature: partOf(r.feature)! } : { kind: 'add', feature: r.feature ?? undefined }) : { kind: 'reads', reads: r.reads ?? undefined } });
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 text-[18px] font-bold text-[#0f172a]">Waiting</h2>
        {asked.data.requests.length === 0 ? <EmptyState icon="inbox" title="Nothing is waiting" /> : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {asked.data.requests.map((r, i) => (
              <li key={r.id} className="fa-card flex flex-col gap-4 p-5">
                <button type="button" aria-label={`Open ${r.company}`} onClick={() => go({ page: 'company', orgId: r.organizationId, tab: 'plan' })} className="-m-2 flex min-h-[48px] items-center gap-3 rounded-[14px] p-2 text-left hover:bg-[#f8fafc]">
                  <CompanyAvatar id={r.organizationId} name={r.company} size={40} />
                  <span className="min-w-0 flex-1 truncate text-[16px] font-bold text-[#0f172a]">{r.company}</span>
                  <span className="shrink-0 text-[13px] text-[#64748b]">{askedWords(r.askedAt)}</span>
                </button>
                <div className="flex flex-wrap items-center gap-3">{picture(r)}<span className="fa-head text-[18px] font-bold text-[#0f172a]">{asks(r)}</span></div>
                {r.note ? <p className="flex gap-2.5 rounded-[14px] bg-[#f8fafc] px-4 py-3 text-[15px] text-[#334155]"><Icon name="chat_bubble" className="mt-0.5 text-[18px] text-[#64748b]" /><span className="min-w-0 break-words">{r.note}</span></p> : null}
                <div className="mt-auto flex gap-3 [&>button]:h-[52px] [&>button]:flex-1 md:[&>button]:h-12">
                  <Button change onClick={() => setNo(r)}>Say no</Button>
                  <Button change kind={i === 0 ? 'primary' : 'secondary'} onClick={() => add(r)}>Add it</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {answered.data.count > 0 ? (
        <section>
          <h2 className="mb-3 text-[18px] font-bold text-[#0f172a]">Answered</h2>
          <ul className={cx('fa-card divide-y divide-[#e2e8f0]', answered.loading && 'opacity-60')}>
            {answered.data.requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
                <CompanyAvatar id={r.organizationId} name={r.company} size={40} />
                <div className="min-w-0 flex-1"><p className="truncate font-bold text-[#0f172a]">{r.company}</p><p className="text-[14px] text-[#475569]">{asks(r)}</p>{r.answer ? <p className="break-words text-[14px] text-[#64748b]">{r.answer}</p> : null}</div>
                <div className="flex flex-col items-end gap-1"><StateChip is={r.state === 'added' ? 'added' : 'declined'} /><span className="text-[13px] text-[#64748b]">{r.answeredAt ? askedWords(r.answeredAt) : ''}</span></div>
              </li>
            ))}
          </ul>
          {answered.data.count > 50 ? <div className="mt-3 flex justify-between gap-3"><Button disabled={from === 0} onClick={() => setFrom(from - 50)}>Newer</Button><Button disabled={from + 50 >= answered.data.count} onClick={() => setFrom(from + 50)}>Older</Button></div> : null}
        </section>
      ) : null}
      {no ? <SayNo token={token} r={no} onClose={() => setNo(null)} onDone={() => { setNo(null); again(); }} /> : null}
      {job ? <CompanyDo token={token} org={job.org} job={job.job} packages={packages} features={features} onClose={() => setJob(null)} onDone={() => { setJob(null); again(); }} /> : null}
    </div>
  );
}

function SayNo({ token, r, onClose, onDone }: { token: string; r: PlanRequest; onClose: () => void; onDone: () => void }) {
  const change = useChange(token);
  const { busy, error, run } = useBusy();
  const [why, setWhy] = useState('');
  const [bad, setBad] = useState<string | null>(null);
  const send = () => (why.trim() ? void run(async () => { await change('request_no', { requestId: r.id, why: why.trim() }); toast.success(`${r.company} has your answer`); onDone(); }) : setBad('Give them a reason.'));
  return (
    <Pop title="Not this time" lead={<span className="flex items-center gap-2"><CompanyAvatar id={r.organizationId} name={r.company} size={48} />{r.kind === 'package' ? null : picture(r)}</span>} onClose={onClose} busy={busy}
      footer={<Foot other={<Button disabled={busy} onClick={onClose}>Cancel</Button>} main={<Button kind="primary" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send answer'}</Button>} />}>
      <p>{`${r.company} will see your reason.`}</p>
      <TextField label="Reason" max={300} value={why} onChange={(v) => { setWhy(v); setBad(null); }} error={bad} />
      <Problem say={error} />
    </Pop>
  );
}
