/** Statements → Notes (Stitch Screen 10): Roam's notes plus the owner's own note for the period. */
import { useEffect, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import type { ReportPeriod } from '@roam/finance-core';
import { usePermissions } from '../../../hooks/usePermissions';
import { CardError, CardSkeleton, cx, r } from './stLook';
import { fieldClass } from './stLook';
import { failReason } from '../bfLook';
import { useOwnNote, useSaveOwnNote, type ProfitLossReport } from './statementsApi';
import { StatusChip } from './ProfitLossTab';

function OwnNote({ period }: { period: ReportPeriod }) {
  const note = useOwnNote(period);
  const save = useSaveOwnNote(period);
  const { can } = usePermissions();
  const canEdit = can('transactions.edit');
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);

  // Load the stored note into the box; a new period also clears the "saved" message.
  useEffect(() => {
    setText(note.data?.body ?? '');
  }, [note.data?.body]);
  useEffect(() => {
    setSaved(false);
  }, [period.from, period.to]);

  if (note.isLoading) return <CardSkeleton lines={2} />;
  if (note.isError) return <CardError title="Your own notes" error={note.error} onRetry={() => void note.refetch()} />;

  const changed = text !== (note.data?.body ?? '');
  return (
    <div className="space-y-3">
      <label className="block space-y-1.5">
        <span className={r.h3}>Your own notes</span>
        <textarea
          className={cx(fieldClass, 'min-h-[120px] py-3')}
          value={text}
          maxLength={4000}
          disabled={!canEdit}
          placeholder={canEdit ? 'Anything your accountant should know about this period.' : 'Only people who can edit money records can add a note.'}
          onChange={(e) => {
            setText(e.target.value);
            setSaved(false);
          }}
          data-testid="statements-own-note"
        />
      </label>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-h-[20px]">
          {saved ? (
            <p className={cx(r.small, r.green, 'flex items-center gap-1.5')}>
              <CheckCircle2 className="w-4 h-4" /> Note saved to these statements.
            </p>
          ) : save.isError ? (
            <p className={cx(r.small, r.red)}>{failReason(save.error) ?? 'The note could not be saved. Check your connection and try again.'}</p>
          ) : null}
        </div>
        {canEdit ? (
          <button
            type="button"
            className={r.btnPrimary}
            disabled={!changed || save.isPending}
            onClick={() => save.mutate(text, { onSuccess: () => setSaved(true) })}
          >
            {save.isPending ? 'Saving…' : 'Save note'}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function NotesTab({ query, period }: { query: UseQueryResult<ProfitLossReport>; period: ReportPeriod }) {
  return (
    <section className="space-y-5" data-testid="statements-notes">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={r.h2}>Notes to the statements</h2>
          {query.data ? <StatusChip status={query.data.status} /> : null}
        </div>
        <p className={cx(r.body, r.muted)}>Roam writes these from how your fleet is set up. You can add your own at the bottom.</p>
      </div>

      <section className={cx(r.card, 'p-5 sm:p-6')}>
        {query.isLoading ? (
          <CardSkeleton lines={6} />
        ) : query.isError || !query.data ? (
          <CardError title="Notes" error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <ol className="space-y-5">
            {query.data.notes.map((n) => (
              <li key={n.n}>
                <p className={r.h3}>{n.n}. {n.title}</p>
                <p className={cx(r.body, r.muted, 'mt-1 max-w-[760px]')}>{n.text}</p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className={cx(r.card, 'p-5 sm:p-6')}>
        <OwnNote period={period} />
      </section>
    </section>
  );
}
