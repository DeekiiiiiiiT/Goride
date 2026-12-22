import { useNavigate } from 'react-router-dom';
import { usePhone } from '../lib/device';
import { count, dayTime } from '../lib/format';
import { pages, useUploads } from '../lib/queries';
import { useBusiness } from '../lib/session';
import type { Upload } from '../lib/types';
import { Page } from '../shell/frame';
import { Badge, Button, cx, IconTile } from '../ui/kit';
import { LoadFailed, Loading, LoadMore, StateCard } from '../ui/states';

export function Uploads() {
  const { canSave, shopName } = useBusiness(); const q = useUploads(true); const phone = usePhone(); const nav = useNavigate(); const list = pages(q.data, (p) => p.uploads);
  const load = <Button look="primary" icon="upload_file" disabled={!canSave} onClick={() => nav('/uploads/new')}>Load a stock list</Button>;
  const th = 'px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-6 last:pr-6'; const td = 'px-3 py-4 first:pl-6 last:pr-6'; const at = (u: Upload) => dayTime(u.loadedAt ?? u.at);
  return (
    <Page title="Uploads" back={phone ? { to: '/more', label: 'More' } : undefined} actions={phone ? null : load} bottom={phone && list.length ? load : null}>
      {q.isPending ? <Loading rows={3} /> : q.isError && !list.length ? <LoadFailed what="your uploads" error={q.error} retry={() => void q.refetch()} /> : !list.length ? <StateCard icon="upload_file" title="No uploads yet">{load}</StateCard>
        : phone ? <ul className="flex flex-col gap-2.5">{list.map((u) => <li key={u.id} className="card flex items-start gap-3 p-3"><IconTile name="description" /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{u.fileName}</span><span className="block text-[13px] text-muted">{at(u)}</span><span className="block text-[13px] text-muted">{shopName(u.shopId)} · {u.who}</span><span className="mt-2 flex gap-2"><Badge look="ok">{count(u.loaded)} loaded</Badge>{u.skipped ? <Badge look="low">{count(u.skipped)} skipped</Badge> : null}</span></span></li>)}</ul>
          : <div className="card overflow-hidden"><table className="w-full text-[14px]"><thead><tr className="border-b border-line"><th className={th}>When</th><th className={th}>Shop</th><th className={th}>File</th><th className={th}>Who</th><th className={cx(th, '!text-right')}>Loaded</th><th className={cx(th, '!text-right')}>Skipped</th></tr></thead>
            <tbody>{list.map((u) => <tr key={u.id} className="border-b border-line last:border-0"><td className={td}>{at(u)}</td><td className={td}>{shopName(u.shopId)}</td><td className={cx(td, 'break-all font-medium')}>{u.fileName}</td><td className={td}>{u.who}</td><td className={cx(td, 'num text-right font-bold')}>{count(u.loaded)}</td><td className={cx(td, 'num text-right', u.skipped > 0 && 'text-warning')}>{count(u.skipped)}</td></tr>)}</tbody></table></div>}
      <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
    </Page>
  );
}
