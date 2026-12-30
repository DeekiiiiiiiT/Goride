import { useState } from 'react';
import { applyLook, lookNow, type Look } from '../lib/device';
import { useMe, useSession } from '../lib/session';
import { useSheet } from '../lib/url';
import { MAP_LICENCE } from '@roam/street-map';
import { Page } from '../frame';
import { AccessTag, Avatar, Button, Segments, Tag } from '../ui/kit';
import { ChangeSecondStep } from './secondStep';

export function Account() {
  const { me } = useMe(); const { signOut } = useSession(); const { sheet, open, close } = useSheet(); const [look, setLook] = useState(lookNow);
  const row = 'flex min-h-16 flex-wrap items-center gap-3 border-t border-line py-3';
  return (
    <Page title="My account" back="/more">
      <div className="card flex max-w-[640px] flex-col gap-2 p-5 md:p-7">
        <div className="flex flex-col items-center gap-3 pb-4 text-center md:flex-row md:text-left"><Avatar name={me.name} size={72} /><div className="min-w-0"><h2>{me.name}</h2><p className="mb-2 text-muted">{me.email}</p><span className="inline-block"><AccessTag access={me.access!} /></span></div></div>
        <div className={row}><span className="font-semibold">Look</span><Segments<Look> label="Look" className="w-full md:ml-auto md:w-auto" value={look} onChange={(v) => { setLook(v); applyLook(v); }} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'same', label: 'Auto' }]} /></div>
        <div className={row}><span className="font-semibold">Second step</span><Tag look="ok" icon="check_circle">On</Tag><Button className="ml-auto" onClick={() => open('second')}>Change</Button></div>
        <div className={row}><span className="font-semibold">Map data</span><a className="btn btn-secondary ml-auto" href={MAP_LICENCE} target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></div>
        <div className="border-t border-line pt-5"><Button icon="logout" className="w-full md:w-fit" onClick={() => void signOut()}>Sign out</Button></div>
      </div>
      {sheet === 'second' ? <ChangeSecondStep onClose={close} /> : null}
    </Page>
  );
}
