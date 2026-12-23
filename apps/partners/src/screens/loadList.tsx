import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api, ApiError, messageOf, newKey, qs } from '../lib/api';
import { draftKey, readDraft, useDraft, writeDraft } from '../lib/drafts';
import { count, day, plural } from '../lib/format';
import { pages } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import { PhoneFull } from '../lib/phone';
import { FIELDS, guessColumns, readStockFile, saveCsv, template, FileProblem, type ColumnMap, type StockFile } from '../lib/stockFile';
import type { UploadRow } from '../lib/types';
import { Steps, useBack } from '../shell/frame';
import { Badge, Button, cx, Icon, IconTile, Notice, SelectField, StepBar, Tip } from '../ui/kit';
import { LoadFailed, Loading, LoadMore, StateCard } from '../ui/states';

type Draft = { step: number; shopId: string; map: ColumnMap; batchId: string | null; checked: boolean; noLinks: number[] };
type Done = { loaded: number; skipped: number; batchId: string };
type Show = 'new' | 'updated' | 'skipped' | 'matched';
type Page = { rows: UploadRow[]; next: number | null; counts: Record<Show, number>; total: number };

export function LoadList() {
  const { me, business, shop, openShops, canSave, path } = useBusiness(); const nav = useNavigate(); const goBack = useBack('/uploads');
  const key = draftKey(me.id, business.id, 'upload'); const rowsKey = draftKey(me.id, business.id, 'upload-rows');
  const [d, set, clear] = useDraft<Draft>(key, () => ({ step: 1, shopId: shop?.id ?? '', map: {}, batchId: null, checked: false, noLinks: [] })); const [done, setDone] = useState<Done | null>(null);
  const [file, setFile] = useState<StockFile | null>(() => readDraft<StockFile>(rowsKey));
  const [error, setError] = useState(''); const [noFile, setNoFile] = useState(''); const [busy, setBusy] = useState(false); const [over, setOver] = useState(false); const pick = useRef<HTMLInputElement>(null);
  const step = done ? 4 : d.step > 1 && !file ? 1 : Math.min(d.step, 3); const shopId = openShops.some((s) => s.id === d.shopId) ? d.shopId : shop?.id ?? '';
  useEffect(() => { window.scrollTo(0, 0); }, [step]);
  const choose = async (f: File | undefined) => {
    if (!f) return; setError(''); setBusy(true);
    try { const r = await readStockFile(f); setFile(r); writeDraft(rowsKey, r); set((v) => ({ ...v, step: 1, map: guessColumns(r.headers), batchId: null, checked: false, noLinks: [] })); }
    catch (e) { setFile(null); writeDraft(rowsKey, null); setError(e instanceof FileProblem ? e.message : "We couldn't read this file. Save it again and retry."); }
    finally { setBusy(false); if (pick.current) pick.current.value = ''; }
  };
  /** Opens an upload on the server, which also knows whether this file was loaded here before. */
  const start = () => api<{ batchId: string }>(path('/uploads'), { method: 'POST', key: newKey(), body: { shopId, fileName: file!.fileName, fingerprint: file!.fingerprint, rows: file!.rows.length } });
  const toColumns = async () => {
    setError(''); setBusy(true);
    try { const { batchId } = await start(); set((v) => ({ ...v, shopId, step: 2, batchId, checked: false, noLinks: [] })); }
    catch (e) { setError(e instanceof ApiError && e.code === 'already_loaded' && e.body.loadedAt ? `You already loaded this file here on ${day(e.body.loadedAt)}.` : messageOf(e)); }
    finally { setBusy(false); }
  };
  // Loaded: the saved progress goes at once, so the next list starts at its first step however this page is left.
  const loaded = (r: Done) => { setDone(r); clear(); writeDraft(rowsKey, null); };
  const finish = (to: string) => nav(to, { replace: true });
  const bar = <StepBar steps={['File', 'Columns', 'Check', 'Done']} at={step} />;
  if (step === 1) return (
    <Steps framed="Uploads" title="Load a stock list" bar={bar} onClose={goBack} tip={<Tip label="About Excel">Check that Excel didn't change part numbers into dates.</Tip>} bottom={<Button look="primary" busy={busy} disabled={!file || !canSave || !shopId} onClick={() => void toColumns()}>Next</Button>}>
      {openShops.length > 1 ? <SelectField label="Shop" wrapClass="md:max-w-[320px]" value={shopId} onChange={(e) => { setError(''); set({ ...d, shopId: e.target.value, batchId: null, checked: false }); }}>{openShops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField> : null}
      <section onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void choose(e.dataTransfer.files[0]); }} className={cx('flex flex-col items-center gap-4 rounded-card border-2 border-dashed px-4 py-10 text-center md:py-14', over ? 'border-primary bg-raised' : 'border-control bg-surface')}>
        <IconTile name={file ? 'description' : 'cloud_upload'} className="!h-14 !w-14" size={28} />
        {file ? <div><p className="break-all font-semibold">{file.fileName}</p><p className="text-[13px] text-muted">{plural(file.rows.length, 'row')}</p></div> : <div><p className="num text-[18px] font-bold"><span className="md:hidden">Choose a CSV or Excel file</span><span className="hidden md:inline">Drop a CSV or Excel file here</span></p><p className="text-[13px] text-muted">Up to 5,000 rows</p></div>}
        <input ref={pick} type="file" accept=".csv,.xlsx,.xls" aria-label="Stock list file" className="sr-only" tabIndex={-1} onChange={(e) => void choose(e.target.files?.[0])} /><Button icon="folder_open" busy={busy && !file} onClick={() => pick.current?.click()}>{file ? 'Choose another file' : 'Choose file'}</Button>
      </section>
      {error ? <Notice>{error}</Notice> : null}
      <section className="card flex flex-wrap items-center gap-3 p-4"><IconTile name="download" /><span className="min-w-0 flex-1 font-semibold">Our template</span><Button onClick={() => { setNoFile(''); void template().catch((e: unknown) => setNoFile(e instanceof PhoneFull ? e.message : "We couldn't make the file. Try again.")); }}>Download template</Button>{noFile ? <Notice look="out">{noFile}</Notice> : null}</section>
    </Steps>
  );
  if (step === 2 && file) return <Columns {...{ file, bar }} map={d.map} set={(map) => set({ ...d, map })} close={goBack} back={() => set({ ...d, step: 1 })} next={() => set({ ...d, step: 3, checked: false, noLinks: [] })} />;
  if (step === 3 && file) return <Check key={shopId} {...{ d, set, file, bar, start, loaded }} close={goBack} />;
  return (
    <Steps framed="Uploads" title="Done" bar={bar} onClose={() => finish('/uploads')} bottom={<><Button onClick={() => finish('/uploads')}>Uploads</Button><Button look="primary" onClick={() => finish('/stock')}>Go to stock</Button></>}>
      <div className="flex flex-col items-center gap-5 py-10 text-center"><span className="grid h-32 w-32 place-items-center rounded-full border-4 border-success text-success"><Icon name="check" size={64} /></span><h2 className="!text-[22px]">Loaded {plural(done?.loaded ?? 0, 'item')}</h2>
        {done?.skipped ? <><p className="text-muted">{plural(done.skipped, 'row')} skipped.</p><Skipped batchId={done.batchId} file={file} /></> : null}</div>
    </Steps>
  );
}

function Columns({ file, map, set, bar, close, back, next }: { file: StockFile; map: ColumnMap; set: (m: ColumnMap) => void; bar: React.ReactNode; close: () => void; back: () => void; next: () => void }) {
  const missing = FIELDS.filter((f) => 'need' in f && map[f.key] === undefined).map((f) => f.label); const taken = Object.values(map); const twice = taken.filter((v, i) => taken.indexOf(v) !== i);
  return (
    <Steps framed="Uploads" title="Match your columns" bar={bar} onClose={close} bottom={<><Button onClick={back}>Back</Button><Button look="primary" disabled={!!missing.length || !!twice.length} onClick={next}>Next</Button></>}>
      <Badge icon="description" look="cyan">{file.fileName} · {plural(file.rows.length, 'row')}</Badge>
      <ul className="card">{FIELDS.map((f) => { const at = map[f.key]; const sample = at === undefined ? '' : file.rows.find((r) => r.cells[at])?.cells[at] ?? ''; const need = 'need' in f; const bad = at !== undefined && twice.includes(at); return (
        <li key={f.key} className="grid items-center gap-x-4 gap-y-1.5 border-b border-line px-4 py-3 last:border-0 md:grid-cols-[1fr_24px_1.4fr_24px] md:px-6">
          <span className="flex items-center gap-2 font-medium" id={`col-${f.key}`}>{f.label}{need ? <Badge look="cyan">Required</Badge> : null}</span><Icon name="arrow_forward" className="hidden text-muted md:block" />
          <span><span className="relative block"><select aria-labelledby={`col-${f.key}`} aria-invalid={bad || (need && at === undefined) || undefined} className="field" value={at ?? ''} onChange={(e) => { const m = { ...map }; if (e.target.value === '') delete m[f.key]; else m[f.key] = Number(e.target.value); set(m); }}><option value="">Not in my file</option>{file.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</select><Icon name="expand_more" className="pointer-events-none absolute right-3 top-3.5 text-muted" /></span>
            {bad ? <span role="alert" className="mt-1 block text-[13px] text-danger">This column is used twice.</span> : sample ? <span className="mt-1 block truncate text-[13px] text-muted">Like “{sample}”</span> : null}</span>
          <Icon name={at === undefined ? 'remove' : 'check_circle'} className={cx('hidden md:block', at === undefined ? 'text-muted' : 'text-success')} />
        </li>); })}</ul>
      {missing.length ? <Notice>Pick a column for {missing.join(' and ')}.</Notice> : null}
    </Steps>
  );
}

function Check({ d, set, file, bar, start, close, loaded }: { loaded: (r: Done) => void; d: Draft; set: (n: Draft | ((v: Draft) => Draft)) => void; file: StockFile; bar: React.ReactNode; start: () => Promise<{ batchId: string }>; close: () => void }) {
  const { path, business, canSave } = useBusiness(); const [sent, setSent] = useState(0); const [error, setError] = useState<unknown>(null); const [show, setShow] = useState<Show | null>(null); const running = useRef(false); const [again, setAgain] = useState(0);
  const total = file.rows.length;
  useEffect(() => {
    if (d.checked || running.current) return; running.current = true; setError(null); setSent(0);
    void (async () => {
      try {
        // Rows can only go in once, so going back and matching again opens a new upload.
        const batchId = !again && d.batchId ? d.batchId : (await start()).batchId;
        set((v) => ({ ...v, batchId: null }));
        const cols = Object.entries(d.map) as [string, number][];
        for (let i = 0; i < total; i += 500) {
          const rows = file.rows.slice(i, i + 500).map((r, n) => ({ rowNo: i + n + 1, cells: Object.fromEntries(cols.map(([k, c]) => [k, r.cells[c]])) }));
          await api(path(`/uploads/${batchId}/rows`), { method: 'POST', body: { rows } }); setSent(Math.min(total, i + 500));
        }
        await api(path(`/uploads/${batchId}/check`), { method: 'POST', body: {} });
        set((v) => ({ ...v, batchId, checked: true }));
      } catch (e) { setError(e); } finally { running.current = false; }
    })();
  }, [again]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useInfiniteQuery({ queryKey: ['b', business.id, 'upload', d.batchId, show], enabled: d.checked && !!d.batchId, initialPageParam: 0, queryFn: ({ signal, pageParam }) => api<Page>(path(`/uploads/${d.batchId}${qs({ show: show ?? 'all', after: pageParam || null, limit: 100 })}`), { signal }), getNextPageParam: (p) => p.next });
  const c = list.data?.pages[0].counts; const good = c ? c.new + c.updated : 0; const rows = pages(list.data, (p) => p.rows);
  const load = useSave<void, { loaded: number; skipped: number }>((_a, key) => api(path(`/uploads/${d.batchId}/load`), { method: 'POST', key, body: { noLinks: d.noLinks } }), (r) => loaded({ loaded: r.loaded, skipped: r.skipped, batchId: d.batchId! }));
  const back = <Button disabled={load.busy} onClick={() => set((v) => ({ ...v, step: 2, checked: false, batchId: null }))}>Back</Button>;
  if (error) return <Steps framed="Uploads" title="Check before loading" bar={bar} onClose={close} bottom={back}><StateCard icon="cloud_off" tone="danger" title="The check didn't finish" text={messageOf(error)}><Button look="primary" icon="refresh" onClick={() => setAgain((n) => n + 1)}>Try again</Button></StateCard></Steps>;
  if (!d.checked) return <Steps framed="Uploads" title="Check before loading" bar={bar} onClose={close}><div role="status" className="card flex flex-col gap-4 p-6 text-center"><p className="font-semibold">Checking {count(sent)} of {count(total)}</p><span className="h-2 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(4, (sent / total) * 100)}%` }} /></span></div></Steps>;
  if (load.error) return <Steps framed="Uploads" title="Check before loading" bar={bar} onClose={close} bottom={back}><StateCard icon="error" tone="danger" title={load.error.noAnswer ? "We didn't hear back" : 'Nothing was loaded'} text={load.error.message}><Button look="primary" icon="refresh" busy={load.busy} onClick={() => void load.run()}>Try again</Button></StateCard></Steps>;
  const card = (s: Show, label: string, n: number, icon: string, colour: string) => <button key={s} type="button" aria-pressed={show === s} disabled={!n} onClick={() => setShow(show === s ? null : s)} className={cx('card flex min-h-[84px] items-center gap-3 p-3 text-left disabled:opacity-60 md:p-4', show === s ? 'card-hero' : 'enabled:hover:border-control')}><Icon name={icon} size={26} className={colour} /><span><span className="num block text-[22px] font-bold leading-7">{count(n)}</span><span className="block text-[13px] text-muted">{label}</span></span></button>;
  const toggle = (n: number) => set((v) => ({ ...v, noLinks: v.noLinks.includes(n) ? v.noLinks.filter((x) => x !== n) : [...v.noLinks, n] }));
  return (
    <Steps framed="Uploads" title="Check before loading" bar={bar} onClose={close} bottom={<>{back}<Button look="primary" busy={load.busy} disabled={!canSave || !good} onClick={() => void load.run()}>{good ? `Load ${plural(good, 'item')}` : 'Nothing to load'}</Button></>}>
      {!c ? list.isError ? <LoadFailed what="the check" error={list.error} retry={() => void list.refetch()} /> : <Loading rows={4} /> : <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{card('new', 'New', c.new, 'add_circle', 'text-success')}{card('updated', 'Updated', c.updated, 'autorenew', 'text-primary')}{card('skipped', 'Skipped', c.skipped, 'warning', 'text-warning')}{card('matched', 'Linked to cars', c.matched, 'link', 'text-accent')}</div>
        <ul className="card">{rows.map((r) => { const name = String(r.data?.name ?? r.raw.name ?? '') || 'No name'; const linked = r.part && !d.noLinks.includes(r.rowNo); return (
          <li key={r.rowNo} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0 md:px-6"><span className="num w-12 shrink-0 pt-0.5 text-[13px] text-muted">Row {file.rows[r.rowNo - 1]?.line ?? r.rowNo}</span>
            <span className="min-w-0 flex-1"><span className="block break-words font-medium">{name}</span>{r.problem ? <span className="block text-[13px] text-warning">{r.problem}</span> : <span className="block text-[13px] text-muted">{[r.raw.brand, r.raw.partNumber, `Count ${r.raw.count}`].filter(Boolean).join(' · ')}</span>}
              {r.part ? <label className="mt-1.5 flex min-h-11 w-fit cursor-pointer items-center gap-2 text-[13px]"><input type="checkbox" checked={!!linked} onChange={() => toggle(r.rowNo)} className="h-5 w-5 accent-[var(--app-primary)]" />Link to {r.part.name} · {r.part.partNumber}</label> : null}</span>
            <Badge look={r.result === 'new' ? 'ok' : r.result === 'updated' ? 'cyan' : 'low'}>{r.result === 'new' ? 'New' : r.result === 'updated' ? 'Update' : 'Skip'}</Badge></li>); })}</ul>
        <LoadMore more={!!list.hasNextPage} busy={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
      </>}
    </Steps>
  );
}
function Skipped({ batchId, file }: { batchId: string; file: StockFile | null }) {
  const { path } = useBusiness(); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const get = async () => {
    setBusy(true); setError('');
    try {
      const rows: UploadRow[] = []; let after: number | null = null;
      do { const p: Page = await api<Page>(path(`/uploads/${batchId}${qs({ show: 'skipped', after, limit: 500 })}`)); rows.push(...p.rows); after = p.next; } while (after);
      const own = file ? { head: file.headers, cells: (r: UploadRow) => file.rows[r.rowNo - 1]?.cells ?? [] } : { head: FIELDS.map((f) => f.label), cells: (r: UploadRow) => FIELDS.map((f) => String(r.raw[f.key] ?? '')) };
      await saveCsv('skipped-rows.csv', [['Problem', 'Row', ...own.head], ...rows.map((r) => [r.problem ?? '', String(file?.rows[r.rowNo - 1]?.line ?? r.rowNo), ...own.cells(r)])]);
    } catch (e) { setError(e instanceof PhoneFull ? e.message : messageOf(e)); } finally { setBusy(false); }
  };
  return <><Button icon="download" busy={busy} onClick={() => void get()}>Download skipped rows</Button>{error ? <Notice look="out">{error}</Notice> : null}</>;
}
