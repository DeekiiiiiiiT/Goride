import { usePhone } from '../lib/device';
import { count } from '../lib/format';
import { JOB, jobName, sendsLight, sendsWord, troubles, when, type Job } from '../lib/health';
import { useHealth } from '../lib/queries';
import { Page } from '../frame';
import { Icon, Tag } from '../ui/kit';
import { Board } from '../ui/board';
import { LoadFailed, Loading } from '../ui/states';

const state = (j: Job) => <Tag look={JOB[j.state][0]} icon={JOB[j.state][1]}>{JOB[j.state][2]}</Tag>;
export function Health() {
  const phone = usePhone(); const q = useHealth(); const h = q.data; const bad = h?.jobs.filter((j) => !['fine', 'new'].includes(j.state)) ?? [];
  return (
    <Page title="Health" back={phone ? '/more' : undefined}>
      {q.isPending ? <Loading rows={6} /> : !h ? <LoadFailed what="the health page" error={q.error} retry={() => void q.refetch()} /> : <>
        <Board label="Right now" stations={[
          { key: 'emails', icon: 'mail', label: 'Emails', value: sendsWord(h.emails), light: sendsLight(h.emails) }, { key: 'alerts', icon: 'notifications', label: 'Phone alerts', value: sendsWord(h.alerts), light: sendsLight(h.alerts) },
          { key: 'scans', icon: 'document_scanner', label: 'Paper scans', value: `${count(h.scans.used)} of ${count(h.scans.most)}`, light: h.scans.state === 'full' ? 'out' : h.scans.state === 'near' ? 'low' : 'ok' },
          { key: 'jobs', icon: 'schedule', label: 'Daily jobs', value: bad.some((j) => j.state === 'stopped') ? 'Stopped' : bad.length ? `${bad.length} not working` : 'Fine', light: bad.length ? 'out' : 'ok' },
        ]} />
        {troubles(h).map((t) => <div key={t.key} data-testid="trouble" className="card flex items-center gap-4 !border-[1.5px] !border-danger p-4 md:p-5"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-[color-mix(in_srgb,var(--app-danger)_13%,var(--app-surface))] text-danger"><Icon name={t.icon} size={24} /></span><span className="min-w-0"><h2 className="!text-[18px]">{t.title}</h2>{t.text ? <p className="text-[14px] text-muted">{t.text}</p> : null}</span></div>)}
        <section aria-label="Daily jobs" className="card py-2 md:py-4"><h2 className="px-4 py-2 md:px-6">Daily jobs</h2>
          {phone ? <ul className="px-4">{h.jobs.map((j) => <li key={j.job} data-testid="job" className="flex min-h-[64px] items-center gap-3 border-t border-line py-2"><span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{jobName(j.job)}</span>{j.lastAt ? <span className="block text-[14px] text-muted">{when(j.lastAt)}</span> : null}</span>{state(j)}</li>)}</ul>
            : <table className="board"><thead><tr><th>Job</th><th>Last ran</th><th>State</th></tr></thead><tbody>{h.jobs.map((j) => <tr key={j.job} data-testid="job"><td className="font-semibold">{jobName(j.job)}</td><td>{when(j.lastAt)}</td><td>{state(j)}</td></tr>)}</tbody></table>}
        </section></>}
    </Page>
  );
}
