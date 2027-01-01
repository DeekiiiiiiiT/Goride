/** Reports — Scheduled emails panel + New schedule dialog (Stitch Screens 10 and 11). */
import { useMemo, useState } from 'react';
import { Loader2, Mail, Plus, X } from 'lucide-react';
import { jamaicaDay, nextRunAt, periodTitle, scheduleCovers, type ScheduleFrequency } from '@roam/finance-core';
import { useScheduleMutations, useSchedules, type ReportSchedule, type ScheduleInput } from './reportsApi';
import { TABS, tabsIn } from './reportsContext';
import { usePlan } from '../../plan/PlanContext';
import { Dialog, fieldClass, Segmented, SidePanel, TickChip } from './Overlay';
import { CardError, CardSkeleton, Chip, cx, r } from './reportsUi';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIMES = Array.from({ length: 17 }, (_, i) => `${String(i + 5).padStart(2, '0')}:00`);

function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m || 0).padStart(2, '0')} ${ampm}`;
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
  return `${n}${s}`;
}

/** "1 Jan 2027 at 7:00 AM" in Jamaica time. */
function runLabel(iso: string): string {
  const jm = new Date(new Date(iso).getTime() - 5 * 3600_000);
  const day = jm.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return `${day} at ${timeLabel(`${String(jm.getUTCHours()).padStart(2, '0')}:${String(jm.getUTCMinutes()).padStart(2, '0')}`)}`;
}

function whenLabel(s: Pick<ReportSchedule, 'frequency' | 'sendDay' | 'sendDate' | 'sendTime'>): string {
  const at = `at ${timeLabel(s.sendTime)}`;
  if (s.frequency === 'weekly') return `every ${WEEKDAYS[(s.sendDay || 1) - 1]} ${at}`;
  if (s.frequency === 'monthly') return `${ordinal(s.sendDay || 1)} of each month ${at}`;
  if (s.frequency === 'quarterly') return `${ordinal(s.sendDay || 1)} of Jan, Apr, Jul and Oct ${at}`;
  return s.sendDate ? `once, ${runLabel(`${s.sendDate}T${s.sendTime}:00.000-05:00`)}` : 'once';
}

function tabNames(keys: string[]): string {
  return TABS.filter((t) => keys.includes(t.key)).map((t) => t.label).join(', ');
}

export function SchedulesPanel({ onClose }: { onClose: () => void }) {
  const q = useSchedules();
  const { save, remove } = useScheduleMutations();
  const [editing, setEditing] = useState<ReportSchedule | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ReportSchedule | null>(null);
  const [error, setError] = useState('');

  return (
    <>
      <SidePanel
        testId="reports-schedules-panel"
        title="Scheduled emails"
        subtitle="Reports sent to you automatically as a PDF."
        onClose={onClose}
        footer={<p className={cx(r.small, r.muted)}>If a week is not closed when a report is sent, the PDF is marked DRAFT.</p>}
      >
        <div className="space-y-4">
          <button type="button" className={cx(r.btnPrimary, 'w-full sm:w-auto')} onClick={() => setEditing('new')}>
            <Plus className="w-4 h-4" /> New schedule
          </button>
          {error ? (
            <p className={cx(r.body, r.red)} role="alert">
              {error}
            </p>
          ) : null}
          {q.isLoading ? (
            <CardSkeleton lines={4} />
          ) : q.isError || !q.data ? (
            <CardError title="Your schedules" error={q.error} onRetry={() => void q.refetch()} />
          ) : !q.data.length ? (
            <div className={cx(r.card, 'p-6 text-center')}>
              <Mail className={cx('w-8 h-8 mx-auto mb-2', r.indigo)} />
              <p className={r.h3}>No scheduled emails yet</p>
              <p className={cx(r.small, r.muted, 'mt-1')}>Add one and the report arrives in your inbox by itself.</p>
            </div>
          ) : (
            q.data.map((s) => (
              <div key={s.id} className={cx(r.card, 'p-5')} data-testid="reports-schedule-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className={cx(r.h3, 'truncate')}>{s.name}</h3>
                    <p className={cx(r.small, r.muted, 'mt-1')}>
                      {tabNames(s.tabs)} · {whenLabel(s)} · to {s.recipients.join(', ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!s.paused}
                    aria-label={s.paused ? 'Turn this schedule on' : 'Pause this schedule'}
                    disabled={save.isPending}
                    onClick={() => {
                      setError('');
                      save.mutate(
                        { id: s.id, input: { paused: !s.paused } },
                        { onError: (e) => setError(e instanceof Error ? e.message : 'Could not save.') },
                      );
                    }}
                    className={cx(
                      'relative shrink-0 w-12 h-7 rounded-full transition-colors mt-1 max-md:before:absolute max-md:before:-inset-x-1 max-md:before:-inset-y-2.5',
                      s.paused ? 'bg-[#c7c4d8] dark:bg-[#2a2a35]' : 'bg-[#4f46e5]',
                    )}
                  >
                    <span className={cx('absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all', s.paused ? 'left-1' : 'left-6')} />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  {s.paused ? (
                    <Chip tone="grey">Paused</Chip>
                  ) : s.nextRunAt ? (
                    <Chip tone="indigo">Next: {runLabel(s.nextRunAt)}</Chip>
                  ) : null}
                  {s.lastStatus?.startsWith('retry') ? (
                    <Chip tone="amber">Last send failed, trying again</Chip>
                  ) : s.lastStatus === 'failed' ? (
                    <Chip tone="red">Last send failed</Chip>
                  ) : s.lastSentAt ? (
                    <Chip tone="green">Last sent {runLabel(s.lastSentAt)}</Chip>
                  ) : null}
                </div>
                {s.lastStatus !== 'sent' && s.lastError ? <p className={cx(r.small, r.red, 'mt-2')}>{s.lastError}</p> : null}
                <div className="flex gap-3 mt-4">
                  <button type="button" className={r.btn} onClick={() => setEditing(s)}>
                    Edit
                  </button>
                  <button type="button" className={r.btnDanger} onClick={() => setDeleting(s)}>
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </SidePanel>

      {editing ? <ScheduleDialog initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}

      {deleting ? (
        <Dialog
          title="Delete this schedule?"
          subtitle={deleting.name}
          width={460}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button type="button" className={r.btn} onClick={() => setDeleting(null)}>
                Keep it
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] max-md:min-h-12 px-4 rounded-xl bg-[#ba1a1a] text-white text-[14px] font-semibold hover:bg-[#93000a] disabled:opacity-50"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(deleting.id, {
                    onSuccess: () => setDeleting(null),
                    onError: (e) => {
                      setError(e instanceof Error ? e.message : 'Could not delete.');
                      setDeleting(null);
                    },
                  })
                }
              >
                {remove.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Delete schedule
              </button>
            </>
          }
        >
          <p className={r.body}>No more emails will be sent for it. Reports already sent stay in your inbox.</p>
        </Dialog>
      ) : null}
    </>
  );
}

function ScheduleDialog({ initial, onClose }: { initial: ReportSchedule | null; onClose: () => void }) {
  const { save } = useScheduleMutations();
  const [name, setName] = useState(initial?.name || 'Monthly business report');
  const [frequency, setFrequency] = useState<ScheduleFrequency>(initial?.frequency || 'monthly');
  const [sendDay, setSendDay] = useState<number>(initial?.sendDay || 1);
  const [sendDate, setSendDate] = useState(initial?.sendDate || '');
  const [sendTime, setSendTime] = useState(initial?.sendTime || '07:00');
  const [covers, setCovers] = useState<'previous' | 'year_to_date'>(initial?.covers || 'previous');
  const { has } = usePlan();
  const [tabs, setTabs] = useState<string[]>(initial?.tabs || ['business', 'cars', 'drivers']);
  const [recipients, setRecipients] = useState<string[]>(initial?.recipients || []);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');

  const input: ScheduleInput = {
    name,
    frequency,
    sendDay: frequency === 'once' ? null : sendDay,
    sendDate: frequency === 'once' ? sendDate || null : null,
    sendTime,
    covers,
    tabs,
    recipients,
    paused: initial?.paused ?? false,
  };

  const preview = useMemo(() => {
    if (frequency === 'once' && !sendDate) return '';
    const day = frequency === 'weekly' ? Math.min(Math.max(sendDay, 1), 7) : Math.min(Math.max(sendDay, 1), 28);
    const next = nextRunAt({ frequency, sendDay: day, sendDate: sendDate || null, sendTime, covers }, new Date().toISOString());
    if (!next) return 'That day has already passed. Pick a later day.';
    const p = scheduleCovers({ frequency, sendDay: day, sendDate: sendDate || null, sendTime, covers }, next);
    return `First email: ${runLabel(next)}, covering ${periodTitle(p).replace(' so far', ' to date')}.`;
  }, [frequency, sendDay, sendDate, sendTime, covers]);

  function addEmail() {
    const e = email.trim().toLowerCase();
    if (!e) return;
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e)) {
      setError(`"${e}" is not an email address.`);
      return;
    }
    setError('');
    if (!recipients.includes(e)) setRecipients([...recipients, e]);
    setEmail('');
  }

  function submit() {
    setError('');
    const all = email.trim() ? [...new Set([...recipients, email.trim().toLowerCase()])] : recipients;
    save.mutate(
      { id: initial?.id, input: { ...input, recipients: all } },
      { onSuccess: onClose, onError: (e) => setError(e instanceof Error ? e.message : 'Could not save.') },
    );
  }

  const period = frequency === 'weekly' ? 'week' : frequency === 'quarterly' ? 'quarter' : 'month';
  return (
    <Dialog
      title={initial ? 'Edit scheduled email' : 'New scheduled email'}
      onClose={onClose}
      testId="reports-schedule-dialog"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={r.btnPrimary} disabled={save.isPending} onClick={submit}>
            {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Save schedule
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <label className="block space-y-1.5">
          <span className={r.label}>Name</span>
          <input className={fieldClass} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>

        <div className="space-y-1.5">
          <span className={cx(r.label, 'block')}>How often</span>
          <Segmented
            value={frequency}
            options={[
              { value: 'weekly', label: 'Every week' },
              { value: 'monthly', label: 'Every month' },
              { value: 'quarterly', label: 'Every quarter' },
              { value: 'once', label: 'Once' },
            ]}
            onChange={(f) => {
              setFrequency(f);
              setSendDay(1);
            }}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className={r.label}>Send on</span>
            {frequency === 'weekly' ? (
              <select className={fieldClass} value={sendDay} onChange={(e) => setSendDay(Number(e.target.value))}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i + 1}>
                    {d}
                  </option>
                ))}
              </select>
            ) : frequency === 'once' ? (
              <input type="date" className={fieldClass} value={sendDate} onChange={(e) => setSendDate(e.target.value)} min={jamaicaDay(new Date().toISOString())} />
            ) : (
              <select className={fieldClass} value={sendDay} onChange={(e) => setSendDay(Number(e.target.value))}>
                {Array.from({ length: 28 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {ordinal(i + 1)} of the {frequency === 'quarterly' ? 'quarter' : 'month'}
                  </option>
                ))}
              </select>
            )}
          </label>
          <label className="block space-y-1.5">
            <span className={r.label}>Time (Jamaica)</span>
            <select className={fieldClass} value={sendTime} onChange={(e) => setSendTime(e.target.value)}>
              {TIMES.map((t) => (
                <option key={t} value={t}>
                  {timeLabel(t)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className={r.label}>Report covers</span>
          <select className={fieldClass} value={covers} onChange={(e) => setCovers(e.target.value as 'previous' | 'year_to_date')}>
            <option value="previous">{frequency === 'once' ? 'The month before' : `The ${period} before`}</option>
            <option value="year_to_date">The year so far</option>
          </select>
        </label>

        <div className="space-y-1.5">
          <span className={cx(r.label, 'block')}>Include</span>
          <div className="flex flex-wrap gap-2">
            {tabsIn(has).map((t) => (
              <TickChip
                key={t.key}
                label={t.label}
                on={tabs.includes(t.key)}
                onClick={() => setTabs((cur) => (cur.includes(t.key) ? cur.filter((x) => x !== t.key) : [...cur, t.key]))}
              />
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className={cx(r.label, 'block')}>Send to</span>
          <div className="flex flex-wrap gap-2 mb-2">
            {recipients.map((e) => (
              <span key={e} className={cx('inline-flex items-center gap-1 pl-3 pr-1 min-h-[44px] rounded-full', r.tone.indigo, r.small)}>
                {e}
                <button
                  type="button"
                  className="inline-flex items-center justify-center w-11 h-11 rounded-full hover:bg-white/60"
                  aria-label={`Remove ${e}`}
                  onClick={() => setRecipients(recipients.filter((x) => x !== e))}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              className={fieldClass}
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  addEmail();
                }
              }}
            />
            <button type="button" className={cx(r.btn, 'shrink-0')} onClick={addEmail}>
              Add
            </button>
          </div>
        </div>

        {preview ? <div className={cx('rounded-xl p-4', r.tone.indigo, r.body)}>{preview}</div> : null}
        {error ? (
          <p className={cx(r.body, r.red)} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
