import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PhotoPages } from '../live/PhotoView';
import { AREAS, drives, getPick, problemOf, setPick, usePick, wantedPhotos, type ProblemDraft } from './jobs';
import { keepPhoto, MOST_PHOTOS, onlyPhotos, PhotoProblem, pictureOf } from './jobPhotos';
import { Btn, Icon, Round, Screen, Tick, Tile, toast, useSheet } from './parts';

const NEW: ProblemDraft = { area: null, words: '', canDrive: null, photos: [] };
/** M2. What's wrong with the car, in their own words. Kept as they type. From a shop's page or their order it goes back there. */
export function ProblemScreen() {
  const navigate = useNavigate(); const [params] = useSearchParams(); const shop = params.get('shop'); const pick = usePick(); const draft = pick.problem || NEW; const [bad, setBad] = useState<{ field: 'area' | 'words'; text: string } | null>(null); const [busy, setBusy] = useState(false); const sheet = useSheet<`photo-${number}`>();
  const [big, setBig] = useState<string[]>([]); const looking = sheet.open ? Number(sheet.open.slice(6)) : null;
  // On top of what's there now: they go on typing while a photo is made small.
  const put = (next: Partial<ProblemDraft>) => { setPick({ problem: { ...NEW, ...getPick().problem, ...next, off: false } }); setBad(null); }; const have = () => getPick().problem?.photos || [];
  // Opened again: it's wanted again. Photos nobody wants any more leave the phone.
  useEffect(() => { if (pick.problem?.off) setPick({ problem: { ...pick.problem, off: false } }); void onlyPhotos(wantedPhotos()); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const open = looking != null; const ids = draft.photos.map((p) => p.id).join();
  useEffect(() => {
    if (!open) return; let made: string[] = [], left = false;
    void Promise.all(draft.photos.map(async (p) => await pictureOf(p.id) || p.thumb)).then((all) => { made = all; if (left) all.forEach((u) => URL.revokeObjectURL(u)); else setBig(all); });
    return () => { left = true; made.forEach((u) => URL.revokeObjectURL(u)); setBig([]); };
  }, [open, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (files: File[]) => {
    const room = MOST_PHOTOS - draft.photos.length; if (!files.length) return; if (files.length > room) toast(`Up to ${MOST_PHOTOS} photos`);
    setBusy(true);
    // One that can't be opened doesn't lose the others.
    try { for (const file of files.slice(0, room)) try { const photo = await keepPhoto(file); if (have().length < MOST_PHOTOS) put({ photos: [...have(), photo] }); } catch (err) { toast(err instanceof PhotoProblem ? err.message : "This photo didn't open. Try another"); } } finally { setBusy(false); }
  };
  const on = draft.area ? drives(draft) : draft.canDrive ?? true; const jobs = pick.services.length + (problemOf(pick.problem) ? 1 : 0);
  const next = () => {
    if (!draft.area) { setBad({ field: 'area', text: "Pick where it's wrong" }); return; }
    if (draft.words.trim().length < 5) { setBad({ field: 'words', text: 'Say a little more' }); document.getElementById('rp-words')?.focus(); return; }
    if (shop) navigate(-1); else navigate('/mechanics/shops');
  };
  const says = (field: string) => (bad?.field === field ? <p role="alert" className="rp-error"><Icon name="error" />{bad.text}</p> : null);
  return (
    <>
      <Screen name="problem" title="What's wrong?" back={shop ? `/places/${encodeURIComponent(shop)}?tab=services` : '/mechanics'} right={pick.problem ? <Round icon="delete" kind="soft" label="Clear this" onClick={() => { setPick({ problem: null }); setBad(null); }} /> : undefined}
        foot={<Btn onClick={next}>{shop ? 'Done' : <>{jobs ? <b className="rp-n">{jobs}</b> : null}Find a shop</>}</Btn>}>
        {says('area')}
        <div className="rp-areas" role="group" aria-label="Where is it?">{AREAS.map((a) => <button key={a.id} type="button" aria-pressed={draft.area === a.id} className="rp-pick" onClick={() => put({ area: a.id })}><Tile look={a.look} />{a.label}{draft.area === a.id ? <Tick /> : null}</button>)}</div>
        <textarea id="rp-words" className={`rp-words ${bad?.field === 'words' ? 'bad' : ''}`} aria-label="What happens" aria-invalid={bad?.field === 'words' || undefined} placeholder="They squeal when I stop" maxLength={500} rows={4} value={draft.words} onChange={(e) => put({ words: e.target.value })} />
        {says('words')}
        <ul className="rp-shots" aria-label="Photos">
          {draft.photos.map((p, n) => <li key={p.id}><button type="button" aria-label={`Look at photo ${n + 1}`} onClick={() => sheet.show(`photo-${n}`)}><img src={p.thumb} alt="" /></button><Round icon="close" kind="soft" label={`Remove photo ${n + 1}`} onClick={() => put({ photos: have().filter((x) => x.id !== p.id) })} /></li>)}
          {draft.photos.length < MOST_PHOTOS ? <li><label className="add rp-file" aria-busy={busy || undefined}><Icon name={busy ? 'progress_activity' : 'add_a_photo'} />{busy ? 'Adding…' : 'Add photo'}<input type="file" aria-label="Add photo" accept="image/*" multiple disabled={busy} onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ''; void add(files); }} /></label></li> : null}
        </ul>
        <div className="rp-card rp-candrive"><h2 id="rp-drives">Can it drive?</h2><div className="rp-switch" role="group" aria-labelledby="rp-drives">{([[true, 'Yes'], [false, 'No']] as const).map(([v, label]) => <button key={label} type="button" aria-pressed={on === v} onClick={() => put({ canDrive: v })}>{label}</button>)}</div>
          {on ? null : <div className="more" role="status"><p>The shop can't collect your car</p><Btn kind="second" icon="local_shipping" onClick={() => navigate('/sos/tow')}>Find a tow</Btn></div>}</div>
      </Screen>
      {looking != null && draft.photos.length ? <PhotoPages title="What's wrong" urls={big} first={looking} onClose={sheet.close} /> : null}
    </>
  );
}
