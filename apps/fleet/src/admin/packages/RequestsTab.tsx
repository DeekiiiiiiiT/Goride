/** What companies asked for (screens 10 and 11). */
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button, CompanyAvatar, cx, EmptyState, ErrorState, Icon, LoadingRows } from '../revamp/ui';
import { askedWords, dayWords } from '../../plan/planLook';
import { useChange, usePlans, type FeaturesAnswer, type PackagesAnswer, type PlanRequest, type Read, type RequestsAnswer } from './packagesApi';
import { CustomChip, FeatureIcon, Foot, MiniLid, Pop, Problem, StateChip, TextField, useBusy } from './packagesUi';
import { CompanyDo, type CompanyJob } from './CompanyDo';
import { AskedToCall, customFor, customWords } from './CustomPackage';
import type { Go } from './PackagesPage';

const asks = (r: PlanRequest) => (r.kind === 'package' ? `Move to ${r.what}` : r.kind === 'reads' && r.reads ? `${r.reads.toLocaleString('en-US')} more photo reads` : r.what);
const picture = (r: PlanRequest, size = 48) => (r.kind === 'package' ? <MiniLid name={r.what} className={size > 40 ? '!min-h-[40px] !px-3.5 !text-[15px]' : undefined} /> : <FeatureIcon feature={r.feature ?? r.kind} size={size} />);
const isCustom = (r: PlanRequest) => r.kind === 'custom';

export function RequestsTab({ token, features, packages, go, reload }: { token: string; features: Read<FeaturesAnswer>; packages: Read<PackagesAnswer>; go: Go; reload: () => void }) {
  const asked = usePlans<RequestsAnswer>(token, 'requests', { state: 'asked' });
  const [from, setFrom] = useState(0);
  const answered = usePlans<RequestsAnswer>(token, 'requests', { state: 'answered', from });
  const [no, setNo] = useState<PlanRequest | null>(null);
  const [job, setJob] = useState<{ org: string; job: CompanyJob } | null>(null);
  const change = useChange(token);
  const talk = useBusy();
  const talked = (r: PlanRequest) => void talk.run(async () => { await change('request_talked', { requestId: r.id }); toast.success('Marked as talked to'); asked.reload(); });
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
        {talk.error ? <div className="mb-3"><Problem say={talk.error} /></div> : null}
        {asked.data.requests.length === 0 ? <EmptyState icon="inbox" title="Nothing is waiting" /> : (
          <ul className="grid gap-4 xl:grid-cols-2">
            {asked.data.requests.map((r, i) => (
              <li key={r.id} className="fa-card flex flex-col gap-4 p-5">
                <button type="button" aria-label={`Open ${r.company}`} onClick={() => go({ page: 'company', orgId: r.organizationId, tab: 'plan' })} className="-m-2 flex min-h-[48px] items-center gap-3 rounded-[14px] p-2 text-left hover:bg-[#f8fafc]">
                  <CompanyAvatar id={r.organizationId} name={r.company} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-bold text-[#0f172a]">{r.company}</span>
                    <span className="block text-[13px] text-[#64748b]">{askedWords(r.askedAt)}</span>
                  </span>
                  {isCustom(r) ? <CustomChip className="max-md:hidden" /> : null}
                </button>
                {r.kind === 'package' ? (
                  <div className="overflow-hidden rounded-[16px] border border-[#e2e8f0]">
                    <MiniLid name={r.what} wide className="!min-h-[56px] !rounded-none !text-[17px]" />
                    <p className="fa-head bg-[#f8fafc] px-4 py-3 text-[17px] font-bold text-[#0f172a]">{asks(r)}</p>
                  </div>
                ) : null}
                <div className={cx('flex flex-wrap items-center gap-3', r.kind === 'package' && !r.talkedAt && 'hidden')}>{r.kind === 'package' ? null : <>{isCustom(r) ? <FeatureIcon feature="custom" size={32} className="!rounded-full md:hidden" /> : picture(r)}<span className="fa-head text-[18px] font-bold text-[#0f172a]">{asks(r)}</span></>}{r.talkedAt ? <StateChip is="added" word={`Talked to, ${dayWords(r.talkedAt)}`} /> : null}</div>
                {isCustom(r) ? <AskedToCall r={r} /> : null}
                {r.note ? <p className="flex gap-2.5 px-1 text-[15px] text-[#334155]"><Icon name="chat_bubble" className="mt-0.5 text-[18px] text-[#64748b]" /><span className="min-w-0 break-words">{r.note}</span></p> : null}
                {isCustom(r) ? (
                  <div className="mt-auto flex flex-col gap-3 [&_button]:h-[52px] md:[&_button]:h-12">
                    <div className="flex gap-3 [&>button]:flex-1 [&>button]:!px-3">
                      <Button change onClick={() => setNo(r)}>Say no</Button>
                      {r.talkedAt ? null : <Button change disabled={talk.busy} onClick={() => talked(r)}>Mark as talked to</Button>}
                    </div>
                    <Button change kind={i === 0 ? 'primary' : 'secondary'} disabled={!packages.data} onClick={() => go(customFor(packages.data?.packages, r.organizationId, r.id))}>{customWords(packages.data?.packages, r.organizationId)}</Button>
                  </div>
                ) : (
                <div className="mt-auto flex gap-3 [&>button]:h-[52px] [&>button]:flex-1 md:[&>button]:h-12">
                  <Button change onClick={() => setNo(r)}>Say no</Button>
                  <Button change kind={i === 0 ? 'primary' : 'secondary'} onClick={() => add(r)}>Add it</Button>
                </div>
                )}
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
                <div className="min-w-0 flex-1 xl:grid xl:grid-cols-2 xl:items-center xl:gap-x-6"><p className="truncate font-bold text-[#0f172a] xl:row-span-2">{r.company}</p><p className="text-[14px] text-[#475569] xl:text-[15px] xl:last:row-span-2">{asks(r)}</p>{r.answer ? <p className="break-words text-[14px] text-[#64748b]">{r.answer}</p> : null}</div>
                <div className="flex flex-col items-end gap-1 xl:w-[270px] xl:flex-row xl:items-center xl:justify-end xl:gap-5"><StateChip is={r.state === 'added' ? 'added' : 'declined'} /><span className="text-[13px] text-[#64748b] xl:w-[104px] xl:text-right">{r.answeredAt ? askedWords(r.answeredAt) : ''}</span></div>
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
