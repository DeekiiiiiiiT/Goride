/**
 * Fleet Admin › Gas cards: upload (A5/A6, B4/B5), Add card (A7, B3), Remove import (A8, B8),
 * pull settings (A1, B9), More (B6) and "How to add the Roam staff reader".
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Chip, CompanyAvatar, cx, Icon, IconCircle, inputCls, Overlay, PlateBox } from '../revamp/ui';
import { fetchCompanyDetail, type CompanyCar } from '../revamp/adminApi';
import type { ImportRecord, OpenUnmatched, Preview, PreviewLine, PullSettings } from './gasCardsApi';
import { addDays, cardShort, finishedWeeks, jmd, lineWhen, plural, rangeLabel, whenFull } from './gasCardsFormat';
import type { UploadKind } from './gasCardsFiles';
import { BottomBar, importDates, importLines, SectionCard, Sheet, type FleetName } from './GasCardsParts';

/* ── Upload: pick the file (A5 overlay, B4 screen) ───────────────────────── */

const KINDS: Array<{ id: UploadKind; title: string; sub: string; icon: string; accept: string }> = [
  { id: 'raw_csv', title: 'Transactions', sub: '.csv', icon: 'receipt_long', accept: '.csv,text/csv' },
  { id: 'statement_details', title: 'Statement details', sub: 'Excel', icon: 'table_chart', accept: '.xls,.xlsx' },
  { id: 'statement_summary', title: 'Statement summary', sub: 'Excel', icon: 'description', accept: '.xls,.xlsx' },
];

export type UploadPick = { kind: UploadKind; file: File | null; week: string };

export function UploadPicker({ phone, pick, setPick, busy, error, onCheck, onClose }: {
  phone: boolean; pick: UploadPick; setPick: (p: UploadPick) => void; busy: boolean; error: string | null; onCheck: () => void; onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const weeks = useMemo(() => finishedWeeks(10), []);
  const kind = KINDS.find((k) => k.id === pick.kind)!;
  const summary = pick.kind === 'statement_summary';
  const choose = (f: File | null | undefined) => f && setPick({ ...pick, file: f });

  const body = (
    <div className="space-y-5">
      <div>
        <div className="mb-3 text-[15px] font-semibold text-[#334155]">What kind of file?</div>
        <div className={cx('grid gap-3', phone ? 'grid-cols-1' : 'grid-cols-3')} role="radiogroup" aria-label="What kind of file?" data-testid="jaa-upload-kind">
          {KINDS.map((k) => {
            const on = k.id === pick.kind;
            return (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={on}
                data-kind={k.id}
                onClick={() => setPick({ ...pick, kind: k.id, file: null })}
                className={cx(
                  'relative flex min-h-[64px] items-center gap-3 rounded-[18px] border bg-white p-4 text-left',
                  phone ? 'flex-row' : 'flex-col items-start',
                  on ? 'border-2 border-[#0ea5e9] shadow-[0_10px_24px_-14px_rgba(14,165,233,0.6)]' : 'border-[#e2e8f0]',
                )}
              >
                <IconCircle tone={on ? 'teal' : 'indigo'} icon={k.icon} size={40} />
                <span>
                  <span className="block text-[16px] font-semibold text-[#0f172a]">{k.title}</span>
                  <span className="block text-[14px] text-[#475569]">{k.sub}</span>
                </span>
                {on ? <Icon name="check_circle" fill className="absolute right-4 top-4 text-[22px] text-[#0891b2]" /> : null}
              </button>
            );
          })}
        </div>
      </div>
      <div
        className={cx('flex flex-col items-center gap-3 rounded-[18px] border-2 border-dashed p-6 text-center', drag ? 'border-[#0ea5e9] bg-[#f0f9ff]' : 'border-[#cbd5e1] bg-[#f8fafc]')}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files?.[0]); }}
      >
        <Icon name="cloud_upload" className="text-[28px] text-[#0f766e]" />
        {!phone ? <div className="fa-head text-[18px] font-bold text-[#0f172a]">{pick.file ? pick.file.name : 'Drop the file here'}</div> : null}
        {phone && pick.file ? <div className="font-semibold text-[#0f172a]">{pick.file.name}</div> : null}
        <input ref={input} type="file" accept={kind.accept} className="hidden" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
        <Button onClick={() => input.current?.click()} className={phone ? 'w-full' : undefined}>{pick.file ? 'Choose another file' : 'Choose file'}</Button>
      </div>
      {!summary ? (
        <label className="block">
          <span className="mb-2 block text-[15px] font-semibold text-[#334155]">Statement week</span>
          <select className={cx(inputCls, 'h-12')} value={pick.week} onChange={(e) => setPick({ ...pick, week: e.target.value })} aria-label="Statement week">
            <option value="">The weeks in the file</option>
            {weeks.map((w) => <option key={w} value={w}>{rangeLabel(w, addDays(w, 6), true)}</option>)}
          </select>
        </label>
      ) : (
        <p className="text-[14px] text-[#475569]">The summary has no fills. It&apos;s saved to Roam&apos;s Advance Fleet Card account straight away.</p>
      )}
      {error ? <p className="rounded-[12px] bg-[#fff1f2] p-3 text-[14px] font-medium text-[#be123c]" role="alert">{error}</p> : null}
    </div>
  );
  const check = (
    <Button change kind="primary" disabled={!pick.file || busy} onClick={onCheck} className={phone ? 'w-full' : undefined}>
      {busy ? 'Reading…' : summary ? 'Save summary' : 'Check file'}
    </Button>
  );
  if (phone) {
    return (
      <div>
        <div className="-mx-4 -mt-4 mb-4 h-1 bg-[#e2e8f0]"><div className="fa-harbour h-1 w-1/2" /></div>
        <h2 className="fa-head mb-4 text-[28px] font-extrabold text-[#0f172a]">Upload statement</h2>
        {body}
        <BottomBar>{check}</BottomBar>
      </div>
    );
  }
  return (
    <Overlay title="Upload statement" icon="cloud_upload" tone="sky" onClose={onClose} width={760} footer={<><Button onClick={onClose}>Close</Button>{check}</>}>
      {body}
    </Overlay>
  );
}

/* ── Upload: check before saving (A6 panel, B5 screen) ───────────────────── */

export function previewCounts(p: Preview) {
  const fresh = p.lines.filter((l) => l.state === 'new');
  return {
    newFills: fresh.filter((l) => l.kind !== 'declined').length,
    declined: fresh.filter((l) => l.kind === 'declined').length,
    already: p.lines.filter((l) => l.state === 'already_in_roam').length,
    fees: p.lines.filter((l) => l.state === 'fee').length,
    unmatched: p.lines.filter((l) => l.state === 'unmatched'),
    held: p.lines.filter((l) => l.state === 'held').length,
  };
}

export function UploadCheck({ phone, preview, fileName, week, kindLabel, keep, setKeep, busy, fleetName, onBack, onSave }: {
  phone: boolean; preview: Preview; fileName: string; week: string; kindLabel: string; keep: Set<string>; setKeep: (k: Set<string>) => void;
  busy: boolean; fleetName: FleetName; onBack: () => void; onSave: () => void;
}) {
  const c = previewCounts(preview);
  const saveCount = c.newFills + c.declined + c.fees + c.held + c.unmatched.filter((l) => keep.has(l.key)).length;
  const dates = preview.lines.filter((l) => l.kind !== 'fee').map((l) => l.date).sort();
  const range = week ? rangeLabel(week, addDays(week, 6), true) : dates.length ? rangeLabel(dates[0], dates[dates.length - 1], true) : '';
  const fleets = useMemo(() => {
    const m = new Map<string, { org: string; fills: number; amount: number; declined: number; already: number }>();
    for (const l of preview.lines) {
      if (!l.organizationId || l.state === 'fee' || l.state === 'unmatched' || l.state === 'held') continue;
      const g = m.get(l.organizationId) || { org: l.organizationId, fills: 0, amount: 0, declined: 0, already: 0 };
      if (l.state === 'already_in_roam') g.already += 1;
      else if (l.kind === 'declined') g.declined += 1;
      else { g.fills += 1; g.amount = Math.round((g.amount + l.amount) * 100) / 100; }
      m.set(l.organizationId, g);
    }
    return [...m.values()];
  }, [preview]);
  const toggle = (k: string) => {
    const next = new Set(keep);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setKeep(next);
  };
  const tiles = [
    { v: c.newFills, label: 'New fills', edge: 'bg-[#0f766e]' },
    { v: c.declined, label: 'Declined', edge: 'bg-[#e11d48]' },
    { v: c.already, label: 'Already in Roam', edge: 'bg-[#64748b]' },
    ...(phone ? [] : [{ v: c.unmatched.length, label: 'Cards not in Roam', edge: 'bg-[#c2410c]' }]),
  ];
  const card = (l: PreviewLine) => (
    <label key={l.key} className={cx('flex cursor-pointer items-start gap-4', phone ? 'fa-card p-4' : 'border-b border-[#f1f5f9] px-4 py-4 last:border-0')} data-testid="jaa-upload-row">
      <input type="checkbox" className="mt-1 h-6 w-6 shrink-0 accent-[#0891b2]" checked={keep.has(l.key)} onChange={() => toggle(l.key)} aria-label={`Keep card ${cardShort(l.cardCode)} ${jmd(l.amount)} waiting for a card`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-center gap-2 font-semibold text-[#0f172a]">
            Card {cardShort(l.cardCode)} {l.plate ? <PlateBox plate={l.plate} /> : null}
            {l.vehicleModel ? <span className="font-normal text-[#475569]">{l.vehicleModel}</span> : null}
          </span>
          <span className="fa-head font-bold text-[#0f172a]">{jmd(l.amount)}</span>
        </div>
        <div className="mt-1 text-[14px] text-[#475569]">{lineWhen(l.date, l.time)}{l.station ? ` · ${l.station}` : ''}</div>
      </div>
    </label>
  );
  const content = (
    <>
      <div className={cx('grid gap-3', phone ? 'grid-cols-3' : 'grid-cols-4')}>
        {tiles.map((t) => (
          <div key={t.label} className="fa-card relative overflow-hidden p-4">
            <div className={cx('absolute inset-x-0 top-0 h-1', t.edge)} />
            <div className="fa-head fa-nums text-[30px] font-extrabold text-[#0f172a]">{t.v}</div>
            <div className="text-[14px] font-semibold leading-[18px] text-[#475569]">{t.label}</div>
          </div>
        ))}
      </div>
      {fleets.length ? (
        <div>
          <h3 className="fa-head mb-3 mt-6 text-[20px] font-bold text-[#0f172a]">Fleets</h3>
          <div className={cx(!phone && 'rounded-[18px] border border-[#e2e8f0]')}>
            {fleets.map((f) => (
              <div key={f.org} className={cx('flex items-center gap-3', phone ? 'fa-card mb-3 p-4' : 'border-b border-[#f1f5f9] px-4 py-4 last:border-0')}>
                <CompanyAvatar id={f.org} name={fleetName(f.org)} size={40} />
                <div>
                  <div className="font-semibold text-[#0f172a]">{fleetName(f.org)}</div>
                  <div className="text-[14px] text-[#475569]">
                    {plural(f.fills, 'new fill')} · {jmd(f.amount)}{f.declined ? ` · ${f.declined} declined` : ''}{f.already ? ` · ${f.already} already in Roam` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {c.fees ? <p className="mt-4 text-[14px] text-[#475569]">{plural(c.fees, 'card fee')}: Roam&apos;s cost, kept on Roam&apos;s account.</p> : null}
      {c.held ? <p className="mt-4 rounded-[12px] bg-[#fffbeb] p-3 text-[14px] text-[#92400e]">{plural(c.held, 'line')} will wait for you to look at.</p> : null}
      {c.unmatched.length ? (
        <div>
          <h3 className="fa-head mt-6 text-[20px] font-bold text-[#0f172a]">Cards not in Roam</h3>
          <p className="mb-3 text-[14px] text-[#475569]">Ticked lines wait for a card. Unticked lines are left out.</p>
          <div className={cx(phone ? 'space-y-3' : 'rounded-[18px] border border-[#e2e8f0]')}>{c.unmatched.map(card)}</div>
        </div>
      ) : null}
      {preview.problems.length ? <p className="mt-4 rounded-[12px] bg-[#fff7ed] p-3 text-[14px] text-[#9a3412]">{plural(preview.problems.length, 'line')} couldn&apos;t be read and will be left out.</p> : null}
      {preview.foreignCompany ? <p className="mt-2 text-[14px] text-[#475569]">{plural(preview.foreignCompany, 'line')} from another JAA account will be left out.</p> : null}
    </>
  );
  const save = (
    <Button kind="primary" disabled={busy || saveCount === 0} onClick={onSave} data-testid="jaa-upload-save" className={phone ? 'w-full' : undefined}>
      {busy ? 'Saving…' : saveCount === 0 ? 'Nothing new to save' : `Save ${plural(saveCount, 'line')}`}
    </Button>
  );
  if (phone) {
    return (
      <div data-testid="jaa-upload-preview">
        <div className="-mx-4 -mt-4 mb-4 h-1 fa-harbour" />
        <h2 className="fa-head text-[28px] font-extrabold text-[#0f172a]">Check before saving</h2>
        <p className="mt-1 text-[15px] text-[#475569]">{fileName}{range ? ` · ${range}` : ''}</p>
        <div className="my-3"><Chip tone="indigo">Nothing saved yet</Chip></div>
        {content}
        <BottomBar>{save}</BottomBar>
      </div>
    );
  }
  return (
    <SectionCard className="relative overflow-hidden" testId="jaa-upload-preview">
      <div className="fa-harbour absolute inset-x-0 top-0 h-1.5" />
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <IconCircle tone="sky" icon="description" size={48} />
          <div>
            <h2 className="fa-head text-[22px] font-bold text-[#0f172a]">Check before saving</h2>
            <p className="text-[14px] text-[#475569]">{kindLabel} · {fileName}{range ? ` · ${range}` : ''}</p>
          </div>
        </div>
        <Chip tone="indigo">Nothing saved yet</Chip>
      </div>
      {content}
      <div className="mt-6 flex justify-end gap-3">
        <Button onClick={onBack}>Back</Button>
        {save}
      </div>
    </SectionCard>
  );
}

/* ── Add card (A7, B3) ───────────────────────────────────────────────────── */

export type FleetOption = { id: string; name: string };

export function AddCardDialog({ phone, token, cardCode, rows, fleets, busy, onClose, onSave }: {
  phone: boolean; token: string; cardCode: string; rows: OpenUnmatched[]; fleets: FleetOption[]; busy: boolean;
  onClose: () => void; onSave: (orgId: string, vehicleId: string) => void;
}) {
  const [org, setOrg] = useState('');
  const [car, setCar] = useState('');
  const [cars, setCars] = useState<CompanyCar[] | null>(null);
  const [carsError, setCarsError] = useState<string | null>(null);
  const plate = rows.find((r) => r.plate)?.plate;
  const model = rows.find((r) => r.vehicleModel)?.vehicleModel;
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const days = rows.map((r) => String(r.transDate).slice(0, 10)).filter(Boolean).sort();

  useEffect(() => {
    if (!org) { setCars(null); return; }
    let live = true;
    setCars(null);
    setCarsError(null);
    fetchCompanyDetail(token, org)
      .then((d) => {
        if (!live) return;
        setCars(d.cars);
        const match = plate ? d.cars.find((c) => (c.plate || '').replace(/\s/g, '').toUpperCase() === plate.replace(/\s/g, '').toUpperCase()) : undefined;
        setCar(match?.vehicleId || '');
      })
      .catch((e) => live && setCarsError(e instanceof Error ? e.message : "Couldn't load this fleet's cars."));
    return () => { live = false; };
  }, [org, token, plate]);

  const carLabel = (c: CompanyCar) => [c.plate, [c.year, c.make, c.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  const count = rows.length;
  const info = (
    <div className="rounded-[18px] border border-[#c7d2fe] bg-[#eef2ff] p-4">
      {plate || model ? <div className="flex flex-wrap items-center gap-2 text-[17px] font-semibold text-[#0f172a]">{plate ? <PlateBox plate={plate} /> : null}{model}</div> : null}
      <div className="mt-1 text-[15px] text-[#334155]">
        {plural(count, 'fill')} waiting · {jmd(total)}{days.length ? ` · ${days.length > 1 ? rangeLabel(days[0], days[days.length - 1], true) : lineWhen(days[0])}` : ''}
      </div>
    </div>
  );
  const form = (
    <>
      {info}
      <label className="block">
        <span className="mb-2 block text-[15px] font-semibold text-[#0f172a]">Fleet</span>
        <select className={cx(inputCls, 'h-12')} value={org} onChange={(e) => setOrg(e.target.value)} aria-label="Fleet">
          <option value="">Pick the fleet</option>
          {fleets.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="mb-2 block text-[15px] font-semibold text-[#0f172a]">Car</span>
        <select className={cx(inputCls, 'h-12')} value={car} onChange={(e) => setCar(e.target.value)} disabled={!org || !cars?.length} aria-label="Car">
          <option value="">{!org ? 'Pick the fleet first' : cars == null && !carsError ? 'Loading cars…' : cars?.length ? 'Pick the car' : 'This fleet has no cars'}</option>
          {(cars || []).map((c) => <option key={c.vehicleId} value={c.vehicleId}>{carLabel(c)}</option>)}
        </select>
        {carsError ? <span className="mt-1.5 block text-[13px] text-[#be123c]">{carsError}</span> : null}
      </label>
    </>
  );
  const save = (
    <Button kind="primary" disabled={!org || !car || busy} onClick={() => onSave(org, car)} className={phone ? 'w-full' : undefined} change>
      {busy ? 'Adding…' : `Add card and bring in ${plural(count, 'fill')}`}
    </Button>
  );
  const title = `Add card ${cardShort(cardCode)}`;
  if (phone) {
    return (
      <Sheet title={title} onClose={onClose} label={title} footer={<>{save}<Button onClick={onClose} className="w-full">Close</Button></>}>
        {form}
      </Sheet>
    );
  }
  return (
    <Overlay title={title} icon="credit_card" tone="rose" onClose={onClose} width={640} footer={<><Button onClick={onClose}>Close</Button>{save}</>}>
      {form}
    </Overlay>
  );
}

/* ── Remove import (A8, B8) ──────────────────────────────────────────────── */

export function RemoveImportDialog({ phone, record, busy, onClose, onConfirm }: {
  phone: boolean; record: ImportRecord; busy: boolean; onClose: () => void; onConfirm: () => void;
}) {
  const declined = record.declined || 0;
  const fills = Math.max(0, (record.savedEntries || 0) - declined);
  const weeks = record.statementWeeks || [];
  const items: string[] = [];
  if (fills || declined) items.push(`${plural(fills, 'fill')}${declined ? ` and ${plural(declined, 'declined line')}` : ''} from the fleets`);
  if (record.unmatchedCount) items.push(`${plural(record.unmatchedCount, 'fill')} waiting for a card`);
  if (weeks.length) {
    const names = weeks.map((w) => rangeLabel(w, addDays(w, 6)));
    items.push(`${weeks.length === 1 ? 'Week' : 'Weeks'} ${names.join(' and ')} go back to not received, unless another import covers ${weeks.length === 1 ? 'it' : 'them'}`);
  }
  if (!items.length) items.push('This import record');
  const body = (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-[#e2e8f0] bg-[#f8fafc] p-3 text-[15px] text-[#334155]">
        {record.source === 'pull' ? <Chip tone="indigo">Pull</Chip> : <Chip tone="sky">Upload</Chip>}
        <span>{whenFull(record.uploadedAt || record.createdAt)}{record.createdByName ? ` · ${record.createdByName}` : ''} · {importDates(record)}</span>
      </div>
      <div>
        <div className="mb-2 font-semibold text-[#0f172a]">This removes:</div>
        <ul className="space-y-2.5">
          {items.map((t) => (
            <li key={t} className="flex items-start gap-3 text-[15px] text-[#334155]">
              <Icon name="do_not_disturb_on" className="mt-0.5 text-[20px] text-[#e11d48]" />{t}
            </li>
          ))}
        </ul>
      </div>
      <p className="flex items-center gap-3 border-t border-[#e2e8f0] pt-3 font-semibold text-[#0f172a]">
        <Icon name="check_circle" className="text-[20px] text-[#0f766e]" />Cards and card fees stay in Roam.
      </p>
      <p className="text-[14px] text-[#64748b]">{importLines(record)}</p>
    </>
  );
  const confirm = (
    <Button kind="dangerSolid" disabled={busy} onClick={onConfirm} data-testid="jaa-remove-confirm" className={phone ? 'w-full' : undefined}>
      {busy ? 'Removing…' : 'Remove import'}
    </Button>
  );
  if (phone) {
    return (
      <Sheet title="Remove this import?" icon="delete" iconTone="rose" onClose={onClose} label="Remove this import?" footer={<>{confirm}<Button onClick={onClose} className="w-full">Keep it</Button></>}>
        {body}
      </Sheet>
    );
  }
  return (
    <Overlay title="Remove this import?" icon="delete" tone="rose" onClose={onClose} footer={<><Button onClick={onClose}>Keep it</Button>{confirm}</>}>
      {body}
    </Overlay>
  );
}

/* ── Pull settings (A1 card, B9 screen) ──────────────────────────────────── */

type Draft = { enabled: boolean; minGapMinutes: string; maxPerDay: string; maxDaysPerPull: string; minExtensionVersion: string };
const toDraft = (s: PullSettings): Draft => ({
  enabled: s.enabled, minGapMinutes: String(s.minGapMinutes), maxPerDay: String(s.maxPerDay),
  maxDaysPerPull: String(s.maxDaysPerPull), minExtensionVersion: s.minExtensionVersion,
});

export function SettingsCard({ phone, settings, onSave }: {
  phone: boolean; settings: PullSettings; onSave: (patch: Partial<PullSettings>) => Promise<Record<string, string> | null>;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(toDraft(settings)), [settings]);
  const base = toDraft(settings);
  const changed = (Object.keys(base) as Array<keyof Draft>).filter((k) => String(base[k]) !== String(draft[k]));
  const save = async () => {
    const patch: Partial<PullSettings> = {};
    for (const k of changed) {
      if (k === 'enabled') patch.enabled = draft.enabled;
      else if (k === 'minExtensionVersion') patch.minExtensionVersion = draft.minExtensionVersion.trim();
      else (patch as Record<string, number>)[k] = Number(draft[k]);
    }
    setBusy(true);
    const errs = await onSave(patch);
    setBusy(false);
    setErrors(errs || {});
  };
  const num = (k: 'minGapMinutes' | 'maxPerDay' | 'maxDaysPerPull', label: string, testId: string, unit?: string) => (
    <label className="block">
      <span className="mb-2 block text-[15px] font-semibold text-[#0f172a]">{label}</span>
      <span className="relative block">
        <input inputMode="numeric" className={cx(inputCls, 'h-12', unit && 'pr-20', errors[k] && 'border-[#e11d48]')} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} data-testid={testId} aria-invalid={errors[k] ? true : undefined} />
        {unit ? <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[14px] text-[#64748b]">{unit}</span> : null}
      </span>
      {errors[k] ? <span className="mt-1.5 block text-[13px] font-medium text-[#be123c]">{errors[k]}</span> : null}
    </label>
  );
  const fields = (
    <>
      <div className={cx('flex items-center justify-between gap-4', !phone && 'rounded-[16px] border border-[#e2e8f0] bg-[#f8fafc] px-4 py-2', phone && 'border-b border-[#e2e8f0] pb-4')}>
        <span className="text-[16px] font-semibold text-[#0f172a]">Allow pulls from Advance Fleet Card</span>
        <button type="button" role="switch" aria-checked={draft.enabled} aria-label="Allow pulls from Advance Fleet Card" onClick={() => setDraft({ ...draft, enabled: !draft.enabled })} data-testid="jaa-set-enabled" className="flex min-h-[48px] items-center">
          <span className={cx('flex h-8 w-[56px] items-center rounded-full p-1 transition-colors', draft.enabled ? 'justify-end bg-gradient-to-r from-[#0d9488] to-[#0ea5e9]' : 'justify-start bg-[#cbd5e1]')}>
            <span className="h-6 w-6 rounded-full bg-white shadow" />
          </span>
        </button>
      </div>
      <div className={cx('grid gap-5', phone ? 'mt-4 grid-cols-1' : 'mt-5 grid-cols-2')}>
        {num('minGapMinutes', 'Wait between pulls', 'jaa-set-gap', 'minutes')}
        {num('maxPerDay', 'Pulls per day', 'jaa-set-per-day')}
        {num('maxDaysPerPull', 'Most days in one pull', 'jaa-set-max-days', 'days')}
        <label className="block">
          <span className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-[#0f172a]">
            Earliest staff reader allowed
            <span title="Older copies of the Roam staff reader can't start a pull." className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#e0e7ff] text-[12px] font-bold text-[#4338ca]">i</span>
          </span>
          <input className={cx(inputCls, 'h-12', errors.minExtensionVersion && 'border-[#e11d48]')} value={draft.minExtensionVersion} onChange={(e) => setDraft({ ...draft, minExtensionVersion: e.target.value })} data-testid="jaa-set-min-version" />
          {errors.minExtensionVersion ? <span className="mt-1.5 block text-[13px] font-medium text-[#be123c]">{errors.minExtensionVersion}</span> : null}
        </label>
      </div>
    </>
  );
  const saveBtn = (
    <Button kind="primary" disabled={!changed.length || busy} onClick={() => void save()} data-testid="jaa-settings-save" className={phone ? 'w-full' : undefined} change>
      {busy ? 'Saving…' : 'Save changes'}
    </Button>
  );
  const note = <p className={cx('mt-2 text-[14px] text-[#475569]', phone ? 'text-center' : 'text-right')}>{changed.length ? `${plural(changed.length, 'change')} not saved yet.` : 'No changes yet.'}</p>;
  if (phone) {
    return (
      <div data-testid="jaa-settings">
        <SectionCard>{fields}</SectionCard>
        <BottomBar>{saveBtn}{note}</BottomBar>
      </div>
    );
  }
  return (
    <SectionCard testId="jaa-settings">
      <h2 className="fa-head mb-5 text-[20px] font-bold text-[#0f172a]">Pull settings</h2>
      {fields}
      <div className="mt-6 flex flex-col items-end">{saveBtn}{note}</div>
    </SectionCard>
  );
}

/* ── More (B6) ───────────────────────────────────────────────────────────── */

type MoreView = 'upload' | 'login' | 'fee' | 'imports' | 'settings' | 'log';

export function MoreSheet({ imports, settings, lastPullAt, onPick, onClose }: {
  imports: number; settings: PullSettings | null; lastPullAt: string | null; onPick: (v: MoreView) => void; onClose: () => void;
}) {
  const row = (v: MoreView, icon: string, tone: string, title: string, sub: string) => (
    <button type="button" onClick={() => onPick(v)} className="flex min-h-[64px] w-full items-center gap-4 border-b border-[#f1f5f9] py-3 text-left last:border-0">
      <span className={cx('flex h-12 w-12 items-center justify-center rounded-full', tone)}><Icon name={icon} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold text-[#0f172a]">{title}</span>
        <span className="block text-[14px] text-[#475569]">{sub}</span>
      </span>
      <Icon name="chevron_right" className="text-[22px] text-[#475569]" />
    </button>
  );
  return (
    <Sheet title="More" onClose={onClose} label="More" footer={<Button onClick={onClose} className="w-full">Close</Button>}>
      {row('upload', 'cloud_upload', 'bg-[#e0f2fe] text-[#0369a1]', 'Upload statement', 'When JAA can’t be reached')}
      {row('login', 'key', 'bg-[#99f6e4] text-[#0f766e]', 'JAA login', 'And when to update')}
      {row('fee', 'payments', 'bg-[#e0e7ff] text-[#4338ca]', 'Card fee', 'What fleets pay a month')}
      {row('imports', 'layers', 'bg-[#e0e7ff] text-[#4338ca]', 'Imports', plural(imports, 'pull or upload', 'pulls and uploads'))}
      {row('settings', 'tune', 'bg-[#99f6e4] text-[#0f766e]', 'Pull settings', settings ? `${settings.enabled ? 'On' : 'Paused'} · ${settings.maxPerDay} a day` : '')}
      {row('log', 'history', 'bg-[#e0f2fe] text-[#0369a1]', 'Pull log', lastPullAt ? `Last: ${whenFull(lastPullAt)}` : 'No pulls yet')}
    </Sheet>
  );
}

/* ── How to add / update the Roam staff reader ───────────────────────────── */

export function HowToDialog({ phone, update, onCheck, onClose }: { phone: boolean; update: boolean; onCheck: () => void; onClose: () => void }) {
  const steps = [
    update ? 'Ask Roam for the new copy of the Roam staff reader folder.' : 'Get the Roam staff reader folder from Roam (it is only for Roam staff).',
    'In Chrome open chrome://extensions (in Edge: edge://extensions).',
    'Turn on Developer mode (top right).',
    update ? 'Press the reload arrow on Roam staff reader.' : 'Press Load unpacked and pick the folder.',
    'Come back here and press Check again.',
  ];
  const body = (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={s} className="flex items-start gap-3 text-[15px] text-[#334155]">
          <span className="fa-harbour flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold">{i + 1}</span>
          <span className="pt-0.5">{s}</span>
        </li>
      ))}
    </ol>
  );
  const title = update ? 'Update the Roam staff reader' : 'Add the Roam staff reader';
  const check = <Button kind="primary" onClick={onCheck} className={phone ? 'w-full' : undefined}>Check again</Button>;
  if (phone) return <Sheet title={title} icon="extension" iconTone="indigo" onClose={onClose} label={title} footer={check}>{body}</Sheet>;
  return (
    <Overlay title={title} icon="extension" tone="indigo" onClose={onClose} footer={<><Button onClick={onClose}>Close</Button>{check}</>}>
      {body}
    </Overlay>
  );
}
