import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, type ApiError } from '../lib/api';
import { useActions } from '../lib/actions';
import { canScan } from '../lib/device';
import { draftKey, readDraft, useDraft } from '../lib/drafts';
import { conditionName, partTypeName } from '../lib/format';
import { useItem } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import { useErrors } from '../lib/useErrors';
import type { CatalogPart, Condition, Counts, Item, PartType, SupplierRef } from '../lib/types';
import { SupplierSelect } from '../sheets/reorder';
import { Page, Steps, useBack } from '../shell/frame';
import { Badge, Button, Chips, cx, Field, fromMoney, MoneyField, Notice, PartTile, SelectField, StepBar, Stepper, Switch, TextField, toMoney } from '../ui/kit';
import { Camera, CameraButton, useCamera } from '../ui/camera';
import { useToast } from '../ui/overlay';
import { emptyPicker, LinkedTo, PartPicker, type PickerState } from '../ui/partPicker';
import { LoadFailed, Loading, StateCard } from '../ui/states';

type Form = { name: string; brand: string; partNumber: string; condition: Condition; partType: PartType | null; price: string; cost: string; shelfSpot: string; sku: string; barcode: string; lowStockAt: string; supplierId: string; reorder: boolean };
const blank: Form = { name: '', brand: '', partNumber: '', condition: 'new', partType: null, price: '', cost: '', shelfSpot: '', sku: '', barcode: '', lowStockAt: '', supplierId: '', reorder: true };
const orNull = (v: string) => v.trim() || null;
const body = (f: Form) => ({ name: f.name.trim(), brand: orNull(f.brand), partNumber: orNull(f.partNumber), condition: f.condition, partType: f.partType, price: toMoney(f.price), cost: toMoney(f.cost), shelfSpot: orNull(f.shelfSpot), sku: orNull(f.sku), barcode: orNull(f.barcode), lowStockAt: f.lowStockAt === '' ? null : Number(f.lowStockAt), supplierId: f.supplierId || null, reorder: f.reorder });
const check = (f: Form) => { const e: Record<string, string> = {}; if (!f.name.trim()) e.name = 'Enter a name.'; if (toMoney(f.price) === null) e.price = 'Enter a price.'; return e; };

function Details({ f, set, errors, editing, now }: { now?: SupplierRef | null; f: Form; set: (f: Form) => void; errors: Record<string, string>; editing?: boolean }) {
  const text = (k: keyof Form) => ({ value: f[k] as string, error: errors[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ ...f, [k]: e.target.value }) });
  return (
    <section className="card grid gap-4 p-4 md:grid-cols-2 md:gap-x-6 md:p-6">
      <TextField label="Name" maxLength={160} {...text('name')} /><TextField label="Brand" maxLength={80} {...text('brand')} /><TextField label="Part number" maxLength={80} autoCapitalize="characters" {...text('partNumber')} />
      <Field label="Condition">{() => <Chips label="Condition" value={f.condition} onChange={(c) => c && set({ ...f, condition: c })} options={(['new', 'used', 'rebuilt'] as Condition[]).map((c) => ({ value: c, label: conditionName[c] }))} />}</Field>
      <Field label="Type">{() => <Chips label="Type" clearable value={f.partType} onChange={(partType) => set({ ...f, partType })} options={(['genuine', 'aftermarket'] as PartType[]).map((c) => ({ value: c, label: partTypeName[c] }))} />}</Field>
      <MoneyField label="Price" value={f.price} error={errors.price} onValue={(price) => set({ ...f, price })} />
      <MoneyField label="Cost" tip="What you paid for one. Only owners and managers see this." placeholder="Optional" value={f.cost} error={errors.cost} onValue={(cost) => set({ ...f, cost })} />
      <TextField label="Shelf spot" maxLength={40} placeholder="Aisle 3, Bin 12" {...text('shelfSpot')} />
      <TextField label="SKU" tip="Your own code for this part." maxLength={60} placeholder={editing ? undefined : "Leave blank and we'll make one"} {...text('sku')} />
      <BarcodeField value={f.barcode} error={errors.barcode} onValue={(barcode) => set({ ...f, barcode })} />
      <TextField label="Low-stock level" tip="We mark the part Low at this count or below." inputMode="numeric" placeholder="Optional" value={f.lowStockAt} error={errors.lowStockAt} onChange={(e) => set({ ...f, lowStockAt: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
      <SupplierSelect value={f.supplierId} now={now} error={errors.supplierId} onChange={(supplierId) => set({ ...f, supplierId })} />
      <div className="flex min-h-12 items-center justify-between gap-4 md:self-end"><span className="font-medium">Remind me to reorder</span><Switch label="Remind me to reorder" on={f.reorder} onChange={(reorder) => set({ ...f, reorder })} /></div>
    </section>
  );
}
function BarcodeField({ value, error, onValue }: { value: string; error?: string; onValue: (v: string) => void }) {
  const box = useRef<HTMLInputElement>(null); const camera = useCamera();
  return (
    <Field label="Barcode" error={error}>{(p) => (
      <div className="relative">
        <input {...p} ref={box} maxLength={80} placeholder="Type it or scan it" autoComplete="off" value={value} onChange={(e) => onValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} className={cx('field', canScan() && 'pr-13')} />
        <CameraButton onClick={camera.show} className="absolute right-0 top-0" />
        {camera.on ? <Camera box={box} onClose={camera.hide} onCode={(code) => { onValue(code); camera.hide(); }} /> : null}
      </div>
    )}</Field>
  );
}
function SaveError({ error }: { error: ApiError | null }) {
  const nav = useNavigate();
  if (!error || Object.keys(error.fieldErrors).length) return null;
  return <Notice look="out" action={error.code === 'duplicate_item' ? <Button icon="arrow_forward" onClick={() => nav(`/stock/${error.body.itemId}`)}>Open it</Button> : null}>{error.message}</Notice>;
}

type Draft = { step: number; picker: PickerState; part: CatalogPart | null; from: string | null; form: Form; count: number; shopId: string };
export function AddItem() {
  const { me, business, shop, openShops, canSave, path } = useBusiness(); const nav = useNavigate(); const toast = useToast(); const goBack = useBack('/stock');
  const key = draftKey(me.id, business.id, 'add-item'); const [resumed, setResumed] = useState(() => readDraft(key) !== null);
  const [scanned] = useState((useLocation().state as { barcode?: string } | null)?.barcode ?? ''); // from a scan that matched nothing
  const fresh = (): Draft => ({ step: 1, picker: emptyPicker(), part: null, from: null, form: { ...blank, barcode: scanned }, count: 1, shopId: shop?.id ?? '' });
  const [kept, set, clear] = useDraft<Draft>(key, fresh); const d = { ...kept, form: { ...blank, ...kept.form } }; // a form kept by an older version has fewer boxes
  const [errors, setErrors] = useErrors({ ...d.form, count: d.count, shopId: d.shopId });
  const save = useSave<Record<string, unknown>, Counts>((b, k) => api(path('/stock'), { method: 'POST', key: k, body: b }), (r) => { clear(); toast('Added to your stock'); nav(`/stock/${r.itemId}`, { replace: true }); }, { keep: key });
  useEffect(() => { window.scrollTo(0, 0); }, [d.step]);
  useEffect(() => { if (scanned && !d.form.barcode) set((v) => ({ ...v, form: { ...v.form, barcode: scanned } })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = save.error?.fieldErrors ?? {}; if (Object.keys(f).length) { setErrors(f); set((v) => ({ ...v, step: f.count || f.shopId ? 3 : 2 })); } }, [save.error, set]);
  const shopId = openShops.some((s) => s.id === d.shopId) ? d.shopId : shop?.id ?? '';
  const details = (part: CatalogPart | null) => {
    // A newly picked part fills its name, maker and number in. What the person typed for the same part stays.
    const changed = (part?.id ?? null) !== d.from;
    set({ ...d, step: 2, part, from: part?.id ?? null, form: changed && part ? { ...d.form, name: part.name, brand: part.manufacturer, partNumber: part.partNumber } : d.form });
  };
  const bar = <StepBar steps={['Which part', 'Details', 'How many']} at={d.step} />; const close = goBack;
  const again = resumed ? <Notice look="cyan" icon="history" action={<Button onClick={() => { set(fresh()); clear(); save.forget(); setResumed(false); setErrors({}); }}>Start over</Button>}>This is the part you were adding.</Notice> : null;
  const next2 = () => { const e = check(d.form); setErrors(e); if (!Object.keys(e).length) set({ ...d, step: 3 }); };
  const back = <Button onClick={() => { setErrors({}); set({ ...d, step: d.step - 1 }); }}>Back</Button>;
  if (!shopId) return <Page title="Add item" back={{ to: '/stock', label: 'Stock' }}><StateCard icon="storefront" title="No open shop" /></Page>;
  if (d.step === 1) return (
    <Steps framed="Stock" title="Which part is it?" bar={bar} onClose={close} bottom={<Button look="primary" disabled={!d.part} onClick={() => details(d.part)}>Next</Button>}>
      {again}<PartPicker state={d.picker} set={(picker) => set((v) => ({ ...v, picker }))} chosen={d.part} onChoose={(part) => set((v) => ({ ...v, part }))} />
      <Button icon="inventory_2" className="md:w-fit" onClick={() => details(null)}>Not in the list, add without linking</Button>
    </Steps>
  );
  if (d.step === 2) return (
    <Steps framed="Stock" title="Details" bar={bar} onClose={close} bottom={<>{back}<Button look="primary" onClick={next2}>Next</Button></>}>
      {again}<LinkedTo part={d.part} onChange={() => set({ ...d, step: 1 })} /><Details f={d.form} set={(form) => set({ ...d, form })} errors={errors} />
    </Steps>
  );
  const f = d.form;
  return (
    <Steps framed="Stock" title="How many do you have?" bar={bar} onClose={close} bottom={<>{back}<Button look="primary" icon="check" busy={save.busy} disabled={!canSave} onClick={() => void save.run({ ...body(f), partMasterId: d.part?.id ?? null, shopId, count: d.count })}>Save item</Button></>}>
      <div className="card flex items-center gap-3 p-3 md:px-4"><PartTile name={f.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{f.name}</span><span className="block text-[13px] text-muted">{[f.brand, f.partNumber, conditionName[f.condition]].filter(Boolean).join(' · ')}</span></span></div>
      <section className="card card-hero flex flex-col items-center gap-5 px-4 py-10">
        <Stepper big min={0} value={d.count} onChange={(count) => set({ ...d, count })} label="How many you have" />
        {openShops.length > 1 ? <SelectField label="Shop" wrapClass="w-full max-w-[280px]" value={shopId} onChange={(e) => set({ ...d, shopId: e.target.value })}>{openShops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField> : <Badge look="cyan" icon="location_on">{openShops[0]?.name}</Badge>}
        <p className="text-[13px] text-muted">Saved as your first delivery.</p>
      </section>
      <SaveError error={save.error} />
    </Steps>
  );
}

export function EditItem() {
  const { id } = useParams(); const q = useItem(id); const back = { to: `/stock/${id}`, label: 'the part' };
  if (!q.data) return <Page title="Edit item" back={back}>{q.isError ? <LoadFailed what="this part" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />}</Page>;
  return <Edit key={q.data.id} i={q.data} />;
}
const fromItem = (i: Item): Form => ({ name: i.name, brand: i.brand ?? '', partNumber: i.partNumber ?? '', condition: i.condition, partType: i.partType, price: fromMoney(i.price), cost: fromMoney(i.cost), shelfSpot: i.shelfSpot ?? '', sku: i.sku, barcode: i.barcode ?? '', lowStockAt: i.lowStockAt === null ? '' : String(i.lowStockAt), supplierId: i.supplier?.id ?? '', reorder: i.reorder ?? true });
function Edit({ i }: { i: Item }) {
  const { canSave, path } = useBusiness(); const { open } = useActions(); const toast = useToast(); const goBack = useBack(`/stock/${i.id}`);
  const [first] = useState(() => fromItem(i)); const [f, set] = useState(first); const [errors, setErrors] = useErrors(f);
  const save = useSave<Record<string, unknown>>((b, key) => api(path(`/stock/${i.id}`), { method: 'PATCH', key, body: b }), () => { toast('Saved'); goBack(); });
  useEffect(() => { if (save.error) setErrors(save.error.fieldErrors); }, [save.error]);
  const submit = () => {
    const e = check(f); if (!f.sku.trim()) e.sku = 'Enter a SKU.'; setErrors(e); if (Object.keys(e).length) return;
    const was = body(first) as Record<string, unknown>; const changed = Object.fromEntries(Object.entries(body(f)).filter(([k, v]) => v !== was[k]));
    if (!Object.keys(changed).length) { goBack(); return; }
    void save.run(changed);
  };
  return (
    <Page title="Edit item" narrow back={{ to: `/stock/${i.id}`, label: 'Back' }} bottom={<><Button onClick={goBack}>Cancel</Button><Button look="primary" busy={save.busy} disabled={!canSave} onClick={submit}>Save</Button></>}>
      <LinkedTo part={i.part ?? null} onChange={canSave ? () => open({ do: 'link', item: i.id }) : undefined} /><Details editing now={i.supplier} f={f} set={set} errors={errors} /><SaveError error={save.error} />
    </Page>
  );
}
