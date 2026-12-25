// Stitch: places_and_maps_choose_a_picture (web), choose_a_picture (phone)
import { useState } from "react";
import { Check, Search } from "lucide-react";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { PICTURE_TABS, findPictures, pictureWords, type PictureTab } from "../look/pictureLibrary";

/** One picture per thing: a picture another item already has stays pale and says whose it is. */
export function PicturePicker({ value, name, colour, used, onClose, onPick }: { value: string | null; name: string; colour?: string; used: Map<string, string>; onClose: () => void; onPick: (picture: string) => void }) {
  const [tab, setTab] = useState<PictureTab>(() => PICTURE_TABS.find((one) => value && findPictures("", one).includes(value)) || "Food");
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState(value || "");
  const rows = findPictures(typed, tab);
  return (
    <Popup title="Choose a picture" width={720} onClose={onClose} footer={<>
      <span className="pm-picksample pm-grow"><PlaceIcon name={picked || null} colour={colour} /><strong>{name}</strong></span>
      <button type="button" className="pm-btn pm-notphone" onClick={onClose}>Cancel</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={!picked || picked === value} onClick={() => onPick(picked)}>Use this picture</button>
    </>}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search pictures" placeholder="Search pictures" value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
      <div className="pm-pictabs" role="group" aria-label="Kinds of picture">
        {PICTURE_TABS.map((one) => <button key={one} type="button" className="pm-pickchip" aria-pressed={!typed.trim() && tab === one} onClick={() => { setTab(one); setTyped(""); }}>{one}</button>)}
      </div>
      <div className="pm-pictures" role="group" aria-label="Pictures">
        {rows.map((one) => {
          const owner = one === value ? undefined : used.get(one);
          return (
            <button key={one} type="button" className="pm-picture" aria-pressed={picked === one} aria-label={owner ? `${pictureWords(one)}, in use by ${owner}` : pictureWords(one)} title={pictureWords(one)} disabled={Boolean(owner)} onClick={() => setPicked(one)}>
              <PlaceIcon name={one} colour={colour} size="type" />
              {owner ? <small>{owner}</small> : null}
              {picked === one ? <Check className="pm-pickon" size={14} strokeWidth={3} aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>
      {rows.length ? null : <p className="pm-quiet">No picture by that name</p>}
    </Popup>
  );
}
