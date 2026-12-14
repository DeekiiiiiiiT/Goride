/**
 * "Add note for <driver>" pop-up (Stitch: add_note web + add_note_phone).
 * Saves through the same notes API as Profile → Notes (api.addDriverNote) and refreshes
 * that list, so a note added here shows there straight away.
 * Desktop: centred dialog. Phone: bottom sheet (ResponsiveDialog).
 */
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as Lucide from 'lucide-react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../ui/responsive-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { api } from '../../services/api';
import { useInvalidateDriverProfileQueries } from '../../hooks/useDriverProfileQueries';
import { initialsOf } from './look/lookPieces';
import './look/driversLook.css';

const { Calendar: CalendarIcon, Loader2 } = Lucide;

const NOBODY = '__nobody__';

type TeamSeat = { id: string; name: string; email: string; status?: string };

/** People who can be handed a note's follow-up: active staff from Settings → Users. */
export function useNoteTeam(enabled: boolean) {
  return useQuery({
    queryKey: ['teamDirectory', 'note-assign'],
    queryFn: async () => {
      const res = await api.getTeamDirectory();
      return ((res?.seats || []) as Array<Record<string, unknown>>)
        .map((s) => ({
          id: String(s.id || ''),
          name: String(s.name || ''),
          email: String(s.email || ''),
          status: String(s.status || ''),
        }))
        .filter((s: TeamSeat) => s.id && s.status === 'active');
    },
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** The same people picker as the Add note pop-up; '' means no one. Used by Profile → Notes. */
export function NoteAssignSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const teamQuery = useNoteTeam(true);
  const team = teamQuery.data || [];
  return (
    <>
      <Select value={value || NOBODY} onValueChange={(v) => onChange(v === NOBODY ? '' : v)} disabled={teamQuery.isLoading}>
        <SelectTrigger
          id={id}
          className="!h-auto min-h-12 w-full rounded-[14px] border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] px-4 py-2"
        >
          <SelectValue placeholder={teamQuery.isLoading ? 'Loading your team…' : 'No one'} />
        </SelectTrigger>
        <SelectContent className="rfd rounded-2xl">
          <SelectItem value={NOBODY} className="min-h-11">
            <span className="text-[15px] text-[var(--rfd-ink)]">No one</span>
          </SelectItem>
          {team.map((s) => (
            <SelectItem key={s.id} value={s.id} className="min-h-12">
              <PersonLine name={s.name} email={s.email} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {teamQuery.isError ? (
        <p className="text-[13px] text-[var(--rfd-body)]">We couldn't load your team, so this note can't be assigned right now.</p>
      ) : null}
    </>
  );
}

function PersonLine({ name, email }: { name: string; email?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[13px] font-bold text-[var(--rfd-primary)] dark:bg-indigo-500/20 dark:text-indigo-200"
      >
        {initialsOf(name || email)}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[15px] font-semibold text-[var(--rfd-ink)]">{name || email}</span>
        {email && name ? <span className="truncate text-[13px] text-[var(--rfd-body)]">{email}</span> : null}
      </span>
    </span>
  );
}

export type AddDriverNoteDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driverId: string;
  driverName: string;
};

export function AddDriverNoteDialog({ open, onOpenChange, driverId, driverName }: AddDriverNoteDialogProps) {
  const { invalidateNotes } = useInvalidateDriverProfileQueries();
  const [text, setText] = React.useState('');
  const [followUpDate, setFollowUpDate] = React.useState('');
  const [assignedTo, setAssignedTo] = React.useState(NOBODY);
  const [saving, setSaving] = React.useState(false);

  const teamQuery = useNoteTeam(open);
  const team = teamQuery.data || [];

  React.useEffect(() => {
    if (open) return;
    setText('');
    setFollowUpDate('');
    setAssignedTo(NOBODY);
  }, [open]);

  const trimmed = text.trim();

  const save = async () => {
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await api.addDriverNote(
        driverId,
        trimmed,
        followUpDate || undefined,
        assignedTo !== NOBODY ? assignedTo : undefined,
      );
      await invalidateNotes(driverId);
      toast.success('Note saved');
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || "Couldn't save the note. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <ResponsiveDialogContent className="rfd rfd-dialog sm:max-w-[560px]" data-testid="add-driver-note-dialog">
        <ResponsiveDialogHeader className="px-4 md:px-0">
          <ResponsiveDialogTitle className="rfd-h2 !text-[22px] md:!text-[24px]">Add note for {driverName}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="sr-only">
            Write a note about this driver. Only your fleet can see it.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <form
          className="space-y-5 px-4 pt-2 md:px-0"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="add-note-text" className="block text-[14px] font-semibold text-[var(--rfd-ink)]">
              Note
            </label>
            <textarea
              id="add-note-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              autoFocus
              placeholder="What happened, or what needs doing?"
              className="rfd-input block min-h-[112px] resize-y px-4 py-3 leading-6"
              aria-describedby="add-note-hint"
            />
            <p id="add-note-hint" className="text-[13px] text-[var(--rfd-body)]">
              Only your fleet can see this.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="add-note-follow-up" className="block text-[14px] font-semibold text-[var(--rfd-ink)]">
              Follow-up date (optional)
            </label>
            <div className="relative">
              <CalendarIcon
                className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--rfd-muted)]"
                aria-hidden="true"
              />
              <input
                id="add-note-follow-up"
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
                className="rfd-input h-12 pl-12 pr-4"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="add-note-assign" className="block text-[14px] font-semibold text-[var(--rfd-ink)]">
              Assign to (optional)
            </label>
            <Select value={assignedTo} onValueChange={setAssignedTo} disabled={teamQuery.isLoading}>
              <SelectTrigger
                id="add-note-assign"
                className="!h-auto min-h-14 w-full rounded-[14px] border-[1.5px] border-[var(--rfd-border)] bg-[var(--rfd-card)] px-4 py-2"
              >
                <SelectValue placeholder={teamQuery.isLoading ? 'Loading your team…' : 'No one'} />
              </SelectTrigger>
              <SelectContent className="rfd rounded-2xl">
                <SelectItem value={NOBODY} className="min-h-11">
                  <span className="text-[15px] text-[var(--rfd-ink)]">No one</span>
                </SelectItem>
                {team.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="min-h-12">
                    <PersonLine name={s.name} email={s.email} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {teamQuery.isError ? (
              <p className="text-[13px] text-[var(--rfd-body)]">
                We couldn't load your team, so this note can't be assigned right now.
              </p>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-3 pb-2 pt-2 md:flex-row md:items-center md:justify-between">
            <button
              type="button"
              className="rfd-btn rfd-btn-secondary w-full md:w-auto"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </button>
            <button type="submit" className="rfd-btn rfd-btn-primary w-full md:w-auto" disabled={!trimmed || saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {saving ? 'Saving…' : 'Save note'}
            </button>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
