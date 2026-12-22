import { createPortal } from 'react-dom';
import { useWide } from '../lib/device';
import { money } from '../lib/format';
import { useSale, useShops } from '../lib/queries';
import { makeReceipt, whatsappLink, type Receipt, type ReceiptLine } from '../lib/receipt';
import { useBusiness } from '../lib/session';
import { Button, cx, Icon } from '../ui/kit';
import { Sheet } from '../ui/overlay';
import { LoadFailed, Loading, StateCard } from '../ui/states';

/** A sale's receipt: on screen, by WhatsApp, or on paper (plan §16.3, D15). */
export function ReceiptSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const sale = useSale(id); const shops = useShops(); const { business } = useBusiness(); const wide = useWide();
  const title = { title: 'Receipt', icon: 'receipt_long', onClose };
  const shop = sale.data && shops.data?.shops.find((s) => s.id === sale.data.shopId);
  if (!sale.data || !shop) {
    const error = sale.error ?? shops.error; const failed = sale.isError || shops.isError || (!!sale.data && !!shops.data);
    return <Sheet {...title}>{failed ? <LoadFailed what="this receipt" error={error} retry={() => { void sale.refetch(); void shops.refetch(); }} /> : <Loading rows={3} />}</Sheet>;
  }
  const r = makeReceipt(sale.data, business.name, shop);
  if (r.undone) return <Sheet {...title}><StateCard icon="history" title="This sale was undone" /></Sheet>;
  const look = (main: boolean) => (main ? 'primary' : 'secondary');
  const whatsapp = <a key="w" href={whatsappLink(r)} target="_blank" rel="noopener noreferrer" className={`btn btn-${look(!wide)}`}><Icon name="send" /><span>WhatsApp</span></a>;
  const print = <Button key="p" look={look(wide)} icon="print" onClick={() => window.print()}>Print</Button>;
  return (
    <Sheet {...title} footer={wide ? [whatsapp, print] : [print, whatsapp]}>
      <Paper r={r} className="mx-auto w-full max-w-[400px] rounded-xl bg-white p-5 text-[#0a1630] shadow-[0_8px_24px_rgba(0,0,0,0.25)]" />
      {createPortal(<div className="receipt-print" aria-hidden="true"><Paper r={r} /></div>, document.body)}
    </Sheet>
  );
}
const Dashes = () => <hr className="my-3 border-0 border-t border-dashed border-current opacity-40" />;
const Lines = ({ lines, minus }: { lines: ReceiptLine[]; minus?: boolean }) => (
  <ul className="flex flex-col gap-3">{lines.map((l) => (
    <li key={l.id} className="break-inside-avoid"><span className="flex items-start justify-between gap-3 font-semibold"><span className="min-w-0">{l.name}</span><span className="num shrink-0">{minus ? '−' : ''}{money(l.amount)}</span></span><span className="block text-[13px] opacity-75">{l.detail}</span></li>))}</ul>
);
const Sum = ({ label, amount, big }: { label: string; amount: number; big?: boolean }) => <p className="flex break-inside-avoid items-center justify-between gap-3 font-semibold"><span>{label}</span><span className={cx('num shrink-0 font-bold', big && 'text-[22px]')}>{money(amount)}</span></p>;
function Paper({ r, className }: { r: Receipt; className?: string }) {
  return (
    <div data-receipt className={cx('text-[14px]', className)}>
      <div className="text-center"><p className="font-heading text-[17px] font-bold">{r.business}</p>{r.shop.map((t, i) => <p key={i} className="text-[13px]">{t}</p>)}</div>
      <Dashes /><p className="text-center text-[13px]">{r.at}</p><Dashes />
      <Lines lines={r.lines} /><Dashes /><Sum label="Total" amount={r.total} big={r.after === null} />
      {r.after !== null ? <><Dashes /><p className="mb-2 font-semibold">Returned</p><Lines lines={r.returned} minus /><Dashes /><Sum label="Total after returns" amount={r.after} big /></> : null}
      <p className="mt-4 text-center text-[12px] opacity-75">Not a tax invoice</p>
    </div>
  );
}
