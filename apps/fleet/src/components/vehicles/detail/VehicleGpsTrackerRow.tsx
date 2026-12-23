/**
 * Roam Tracking: the vehicle's GPS tracker ID (IMEI on a hardware tracker, or the phone app's ID).
 * One tracker per vehicle across all companies — the server refuses a tracker already on another car.
 */
import React, { useEffect, useState } from 'react';
import { Loader2, Satellite } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';

export function cleanTrackerInput(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

export function trackerInputError(clean: string): string | null {
  if (!clean) return null;
  return /^[0-9A-Z]{6,20}$/.test(clean) ? null : 'Use 6 to 20 letters or digits (the IMEI on the tracker’s label).';
}

export function VehicleGpsTrackerRow({
  trackerId,
  onSave,
}: {
  trackerId?: string | null;
  onSave: (trackerId: string | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(trackerId ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) setDraft(trackerId ?? '');
  }, [trackerId, editing]);

  const clean = cleanTrackerInput(draft);
  const inputError = trackerInputError(clean);
  const unchanged = clean === (trackerId ?? '');

  const save = async (value: string | null) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(value);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the tracker');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Label className="text-xs text-slate-500">GPS tracker</Label>
          {!editing && (
            <p className="mt-0.5 flex items-center gap-2 font-medium text-slate-900">
              <Satellite className="h-4 w-4 text-slate-400" aria-hidden />
              {trackerId ? (
                <span className="font-mono text-sm tracking-wide">{trackerId}</span>
              ) : (
                <span className="text-sm font-normal text-slate-500">No tracker on this vehicle</span>
              )}
            </p>
          )}
          <p className="mt-0.5 text-[11px] text-slate-400 max-md:hidden">
            Roam Tracking uses it to check fuel against the kilometres really driven.
          </p>
        </div>
        {!editing && (
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setEditing(true)}>
            {trackerId ? 'Change' : 'Add tracker'}
          </Button>
        )}
      </div>

      {editing && (
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="gps-tracker-id" className="text-xs text-slate-600">
              Tracker ID (IMEI)
            </Label>
            <Input
              id="gps-tracker-id"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. 352093112345678"
              inputMode="text"
              autoComplete="off"
              className="min-h-11 font-mono"
              disabled={saving}
            />
            {inputError ? <p className="text-xs text-rose-700">{inputError}</p> : null}
            {error ? <p className="text-xs text-rose-700">{error}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="min-h-11"
              disabled={saving || !clean || !!inputError || unchanged}
              onClick={() => void save(clean)}
            >
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save tracker
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={saving}
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
            {trackerId ? (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 border-rose-200 text-rose-700 hover:bg-rose-50"
                disabled={saving}
                onClick={() => void save(null)}
              >
                Remove tracker
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
