// Stitch "Dominion Platforms": web 3, 4 and 8, phone 3, 4 and 11. One group of sister cars: its cars, and the parts it shares.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, Card, Chip, CouldNotLoad, Dialog, Empty, FIELD, IconBtn, LoadingTiles, PIcon, areaWorld, btnClass, makerColours, makerGradient } from "../parts-database/kit/pdbKit";
import { PhoneBar } from "../parts-database/find/sectionShared";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { ManualBadge } from "../vehicle-catalog/ManualBadge";
import {
  GoneError, STATUS_WORDS, carWords, count, detailModels, fetchGroup, groupName, isWebLink, lineOf, partPlace, removeSharedPart, saveFamily, sharedPartsCsv, siteName, yearWords, yearsOf,
  type GroupBody, type GroupCar, type GroupDetail, type SharedPart,
} from "./platformsApi";
import { Ask, CarDot, FamilyChip, FieldBox, Menu, PhoneFoot, Switch, Tree, type MenuItem } from "./platformsKit";
import type { PlatformsPlace } from "./platformsUrl";

export const groupKey = (id: string) => ["platforms", "group", id] as const;
export const useGroup = (id: string) => useQuery({ queryKey: groupKey(id), queryFn: () => fetchGroup(id), enabled: Boolean(id), staleTime: 60_000, retry: (n, e) => !(e instanceof GoneError) && n < 1 });
/** Families reach parts, schedules and manual badges, so everything on screen asks again. */
export const useAskAgain = () => { const qc = useQueryClient(); return () => qc.invalidateQueries(); };

export const bodyName = (b: { maker: string; code: string; cars: GroupCar[] }) => {
  const models = [...new Set(b.cars.map((c) => c.model))];
  return `${b.cars[0]?.make ?? b.maker} ${models.join(", ") || b.code}`;
};

export function GroupPage({ place, owner, go, up }: { place: PlatformsPlace; owner: boolean; go: (patch: Partial<PlatformsPlace>, mode?: "push" | "replace") => void; up: (patch: Partial<PlatformsPlace>) => void }) {
  const query = useGroup(place.platform);
  const toList = () => up({ platform: "", tab: "cars", form: "", link: "" });
  const gone = query.error instanceof GoneError;
  const d = gone ? undefined : query.data; // gone wins over what was loaded before
  if (!d) {
    return (
      <>
        <PhoneBar title="Platforms" onBack={toList}>{null}</PhoneBar>
        <div className="hidden md:block"><IconBtn icon="arrow_back" label="Back to Platforms" onClick={toList} /></div>
        {gone ? (
          <Empty title="This one is gone." action={<Btn kind="primary" onClick={() => go({ platform: "", tab: "cars" }, "replace")}>Back to Platforms</Btn>}>Someone took it apart, or the link is old.</Empty>
        ) : query.isError ? <CouldNotLoad onRetry={() => void query.refetch()} /> : <LoadingTiles count={3} testId="platforms-loading" />}
      </>
    );
  }
  return <Loaded key={d.id} d={d} place={place} owner={owner} go={go} toList={toList} />;
}

function Loaded({ d, place, owner, go, toList }: { d: GroupDetail; place: PlatformsPlace; owner: boolean; go: (patch: Partial<PlatformsPlace>, mode?: "push" | "replace") => void; toList: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [leaving, setLeaving] = useState<GroupBody | null>(null);
  const [dropping, setDropping] = useState<SharedPart | null>(null);
  const models = useMemo(() => detailModels(d), [d]);
  const name = groupName({ name: d.name, models, bodies: d.bodies });
  const cars = d.bodies.flatMap((b) => b.cars);
  const years = yearsOf(cars);
  const family = d.kind === "family";
  const alone = !family && models.length < 2;
  const shared = place.tab === "shared";
  const canAdd = cars.length > 0;
  const [a] = makerColours(models[0]?.make ?? "");
  const [b] = makerColours(models[models.length - 1]?.make ?? "");

  // An old link to one body of a family opens the family at that body.
  const asked = useRef<HTMLDivElement>(null);
  useEffect(() => { if (d.asked !== d.id) asked.current?.scrollIntoView({ block: "center" }); }, [d.asked, d.id]);

  const source = d.source && isWebLink(d.source) ? d.source : "";
  const download = () => {
    const url = URL.createObjectURL(new Blob(["\uFEFF", sharedPartsCsv(d.shared)], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `shared-parts-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const items: MenuItem[] = [
    ...(family && owner ? [{ label: "Rename", icon: "edit", onClick: () => setRenaming(true) }] : []),
    { label: "See changes", icon: "history", onClick: () => goDominionPage("activity-log", { filter: "platform_revision" }) },
    ...(d.shared.length ? [{ label: "Download shared parts", icon: "download", onClick: download }] : []),
  ];
  const phoneItems: MenuItem[] = [...(source ? [{ label: "See the source", icon: "public", href: source }] : []), ...items];
  const main = shared
    ? <Btn kind="primary" icon="add" onClick={() => go({ form: "share" })}>Add a shared part</Btn>
    : <Btn kind="primary" icon="add" onClick={() => go({ form: "add" })}>Add cars</Btn>;

  return (
    <>
      <PhoneBar title={name} onBack={toList}><Menu items={phoneItems} /></PhoneBar>
      <div className="hidden items-center gap-3 md:flex">
        <IconBtn icon="arrow_back" label="Back to Platforms" onClick={toList} />
        <span className="flex-1" />
        {source ? <a href={source} target="_blank" rel="noreferrer noopener" className={btnClass("secondary")}><PIcon name="public" size={18} />See the source</a> : null}
        {owner && canAdd ? main : null}
        <Menu items={items} />
      </div>

      <section className="pdb-glass relative flex flex-col items-center gap-4 overflow-hidden rounded-[24px] px-3 py-5 md:gap-5 md:p-8" data-testid="platforms-hero">
        <span aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.14]" style={{ background: `radial-gradient(50% 90% at 25% 0%, ${a}, transparent 75%), radial-gradient(50% 90% at 80% 100%, ${b}, transparent 75%)` }} />
        <div className="relative w-full md:hidden"><Hero models={models} size={64} cell={112} max={4} /></div>
        <div className="relative hidden w-full md:block"><Hero models={models} size={88} cell={144} max={6} makers /></div>
        <h1 className={`pdb-head relative break-words text-center text-[18px] font-bold leading-6 md:text-[28px] md:font-extrabold md:leading-9 ${family ? "" : "max-md:hidden"}`}>{name}</h1>
        <div className="relative flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[14px] text-[var(--pdb-muted)] md:text-[15px]">
          {family ? <FamilyChip /> : null}
          <span className="pdb-num">{count(cars.length, "car")}</span>
          {d.parts ? <span className="pdb-num">{count(d.parts, "part")}</span> : null}
          {yearWords(years.yearFrom, years.yearTo) ? <span className="pdb-num">{yearWords(years.yearFrom, years.yearTo)}</span> : null}
          {!family && d.bodies[0] ? <span className="pdb-num">{d.bodies[0].code}</span> : null}
          {alone ? <Chip>No sister cars yet</Chip> : null}
        </div>
      </section>

      <div className="sticky top-[calc(64px+var(--dv-bar,0px))] z-10 -mx-4 bg-[var(--pdb-canvas)] px-4 py-2 md:static md:m-0 md:bg-transparent md:p-0">
        <Switch
          label="What to see"
          value={place.tab}
          onPick={(tab) => go({ tab }, "replace")}
          options={[{ id: "cars", name: alone ? "Cars" : "Sister cars", count: cars.length }, { id: "shared", name: "Shared parts", count: d.shared.length }]}
        />
      </div>

      {shared ? (
        d.shared.length ? (
          <ul className="flex flex-col gap-4" data-testid="platforms-shared">
            {d.shared.map((p) => <li key={p.id}><SharedCard p={p} which={d.bodies.length > 1} owner={owner} onChange={() => go({ form: "change", link: p.id })} onRemove={() => setDropping(p)} /></li>)}
          </ul>
        ) : <Empty title="No parts shared with other cars yet." />
      ) : d.bodies.map((body) => (
        <div key={body.id} ref={body.id === d.asked ? asked : undefined}>
          <BodyPanel body={body} onLeave={family && owner ? () => setLeaving(body) : undefined} />
        </div>
      ))}

      {owner && canAdd ? <PhoneFoot>{main}</PhoneFoot> : null}
      {renaming ? <Rename d={d} onClose={() => setRenaming(false)} /> : null}
      {leaving ? <TakeOut d={d} body={leaving} onClose={() => setLeaving(null)} onEnded={() => go({ platform: "", tab: "cars" }, "replace")} /> : null}
      {dropping ? <RemoveShared d={d} part={dropping} onClose={() => setDropping(null)} /> : null}
    </>
  );
}

function Hero({ models, size, cell, max, makers }: { models: Array<{ make: string; model: string }>; size: number; cell: number; max: number; makers?: boolean }) {
  const places = Math.min(models.length, max);
  return (
    <div className="mx-auto" style={{ maxWidth: places * cell }}>
      <Tree spread size={size} cell={cell} max={max} nodes={models.map((m) => ({ key: `${m.make}|${m.model}`, make: m.make, label: m.model, sub: makers ? m.make : undefined }))} />
    </div>
  );
}

function BodyPanel({ body, onLeave }: { body: GroupBody; onLeave?: () => void }) {
  const make = body.cars[0]?.make ?? body.maker;
  const byModel = new Map<string, GroupCar[]>();
  for (const c of body.cars) byModel.set(c.model, [...(byModel.get(c.model) ?? []), c]);
  return (
    <section className="pdb-glass relative rounded-[24px] p-4 pt-6 has-[[role=menu]]:z-20 md:p-6 md:pt-7" data-testid="platforms-body">
      <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"><span className="absolute inset-x-0 top-0 h-1.5" style={{ background: makerGradient(make, 90) }} /></span>
      <header className="relative flex min-h-[44px] items-center gap-3">
        <h2 className="pdb-head text-[18px] font-bold md:text-[20px]">{make}</h2>
        <span className="pdb-num text-[14px] text-[var(--pdb-muted)]">{body.code}</span>
        <span className="flex-1" />
        {onLeave ? <Menu quiet label={`More for ${make} ${body.code}`} items={[{ label: "Take out of this family", icon: "link_off", danger: true, onClick: onLeave }]} /> : null}
      </header>
      {body.cars.length ? [...byModel].map(([model, cars]) => (
        <div key={model} className="mt-3">
          <h3 className="text-[14px] font-semibold text-[var(--pdb-muted)]">{model}</h3>
          <ul className="divide-y divide-[var(--pdb-border)]">
            {cars.map((c) => {
              const w = carWords(c, body.code);
              return (
                <li key={c.id}>
                  <button type="button" data-testid="platforms-car" onClick={() => goDominionPage("motor-vehicles", { v: "car", make: c.make, model: c.model, car: c.id })} className="flex min-h-[64px] w-full items-center gap-3 rounded-[12px] py-2.5 text-left hover:bg-[var(--pdb-raised)] md:px-3">
                    <span className="flex min-w-0 flex-1 flex-col gap-1.5 md:flex-row md:flex-wrap md:items-center md:gap-3">
                      <span className="text-[15px] font-medium leading-5 md:hidden">{lineOf([w.years, w.drive, w.trim]) || w.engine || model}</span>
                      <span className="pdb-num text-[13px] !font-normal text-[var(--pdb-muted)] md:hidden">{lineOf([w.engine, w.chassis, c.parts ? count(c.parts, "part") : ""])}</span>
                      <span className="hidden text-[15px] md:inline">{lineOf([w.years, w.engine, w.drive, w.trim, w.chassis]) || model}</span>
                      <ManualBadge carId={c.id} />
                    </span>
                    {c.parts ? <span className="pdb-num hidden shrink-0 text-[14px] text-[var(--pdb-muted)] md:inline">{count(c.parts, "part")}</span> : null}
                    <PIcon name="chevron_right" size={20} className="shrink-0 text-[var(--pdb-faint)]" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )) : <p className="mt-2 text-[14px] text-[var(--pdb-muted)]">No cars in the catalog for this frame code.</p>}
    </section>
  );
}

function SharedCard({ p, which, owner, onChange, onRemove }: { p: SharedPart; which: boolean; owner: boolean; onChange: () => void; onRemove: () => void }) {
  const source = p.source && isWebLink(p.source) ? p.source : "";
  const whole = p.scope === "system";
  const change: MenuItem[] = owner ? [{ label: "Change", icon: "edit", onClick: onChange }, { label: "Remove", icon: "delete", danger: true, onClick: onRemove }] : [];
  const status = p.status === "confirmed" ? <Chip tone="ok" icon="check_circle">Confirmed</Chip> : <Chip tone="warn" icon={p.status === "needs_source" ? "link_off" : "schedule"}>{STATUS_WORDS[p.status]}</Chip>;
  const part = (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"><PIcon name={whole ? "settings" : areaWorld(p.partType).icon} size={24} /></span>
      <span className="min-w-0">
        <span className="pdb-head block break-words text-[16px] font-bold leading-5">{p.partType}</span>
        <span className="block text-[13px] leading-5 text-[var(--pdb-muted)]">{lineOf([whole && "The whole system", partPlace(p)])}</span>
      </span>
    </div>
  );
  const other = (
    <div className="flex min-w-0 items-center gap-3">
      <CarDot make={p.otherMaker} />
      <span className="min-w-0">
        <span className="pdb-head block break-words text-[16px] font-bold leading-5">{p.otherModels?.join(", ") || p.otherCode}</span>
        <span className="block text-[13px] leading-5 text-[var(--pdb-muted)]">{lineOf([p.otherMaker, p.otherCode])}</span>
      </span>
    </div>
  );
  const years = (
    <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-[var(--pdb-muted)] lg:flex-col">
      <span className="pdb-num">Here {yearWords(p.hereFrom, p.hereTo) || "all years"}</span>
      <span className="pdb-num">There {yearWords(p.otherFrom, p.otherTo) || "all years"}</span>
    </div>
  );
  return (
    <section data-testid="platforms-shared-card" className={`pdb-glass relative rounded-[24px] p-4 has-[[role=menu]]:z-20 md:p-5 ${p.status === "confirmed" ? "" : "!border-[#fbbf24]"}`}>
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_130px_330px] lg:items-center lg:gap-5">
        <div className="flex items-center gap-2 border-b border-[var(--pdb-border)] pb-3 lg:border-0 lg:pb-0">
          {part}
          <span className="lg:hidden"><Menu quiet label={`More for ${p.partType}`} items={[...(source ? [{ label: "See the source", icon: "public", href: source }] : []), ...change]} /></span>
        </div>
        {other}
        {years}
        <div className="flex items-center justify-start gap-2 lg:justify-end">
          {status}
          {source ? <span className="hidden lg:block"><a href={source} target="_blank" rel="noreferrer noopener" title={siteName(source)} className={btnClass("secondary")}><PIcon name="public" size={18} />Source</a></span> : null}
          <span className="hidden lg:block"><Menu quiet label={`More for ${p.partType}`} items={change} /></span>
        </div>
      </div>
      {which || p.note ? <p className="mt-3 break-words text-[13px] leading-5 text-[var(--pdb-muted)]">{lineOf([which && `For ${p.hereMaker} ${p.hereModels?.join(", ") || p.hereCode}`, p.note])}</p> : null}
    </section>
  );
}

function Rename({ d, onClose }: { d: GroupDetail; onClose: () => void }) {
  const [label, setLabel] = useState(d.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const again = useAskAgain();
  async function save() {
    if (!label.trim()) { setError("Give it a name."); return; }
    setBusy(true);
    try {
      await saveFamily({ action: "rename", familyId: d.id, label: label.trim() });
      await again();
      toast.success("Name saved");
      onClose();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog title="Rename" onClose={onClose} busy={busy} width={480} testId="platforms-rename" footer={<><Btn onClick={onClose} disabled={busy}>Cancel</Btn><Btn kind="primary" busy={busy} onClick={() => void save()}>Save name</Btn></>}>
      <FieldBox label="Name" htmlFor="platforms-rename-name" error={error}>
        <input id="platforms-rename-name" autoFocus className={FIELD} value={label} maxLength={80} aria-invalid={Boolean(error)} aria-describedby="platforms-rename-name-error" onChange={(e) => { setLabel(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter" && !busy) void save(); }} />
      </FieldBox>
    </Dialog>
  );
}

function TakeOut({ d, body, onClose, onEnded }: { d: GroupDetail; body: GroupBody; onClose: () => void; onEnded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const again = useAskAgain();
  // The server says first what will happen: the family may end, or something may still point at it.
  const check = useQuery({ queryKey: ["platforms", "take-out", d.id, body.id], queryFn: () => saveFamily({ action: "remove", familyId: d.id, platformIds: [body.id], dryRun: true }), staleTime: 0, gcTime: 0, retry: 1 });
  async function go() {
    setBusy(true);
    setError("");
    try {
      const done = await saveFamily({ action: "remove", familyId: d.id, platformIds: [body.id] });
      if (done.ended) onEnded(); else onClose();
      toast.success(done.ended ? "Taken out. The family ended." : "Taken out");
      await again();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  const rest = d.bodies.filter((b) => b.id !== body.id);
  const modelsOf = (b: GroupBody) => [...new Set(b.cars.map((c) => c.model))].map((m) => ({ key: `${b.id}|${m}`, make: b.cars[0].make }));
  const out = modelsOf(body);
  const tree = <div className="max-w-full overflow-x-auto py-1"><Tree size={56} cell={84} nodes={[...rest.flatMap(modelsOf).slice(0, 4), ...out]} loose={out.map((n) => n.key)} /></div>;
  if (check.data?.blocked) {
    return <Ask top={tree} title="This can't come out yet" no="Close" onNo={onClose}>{check.data.blocked}.</Ask>;
  }
  return (
    <Ask top={tree} title={`Take ${bodyName(body)} out?`} yes="Take out" no="Keep it" busy={busy} disabled={check.isPending} error={error || (check.isError ? (check.error as Error).message : "")} onYes={() => void go()} onNo={onClose}>
      <span>Its own parts stay.</span>
      <span>Parts from the other cars stop showing for it.</span>
      {check.data?.ended ? <span className="font-semibold text-[var(--pdb-warn)]">This family ends, because one car is left.</span> : null}
    </Ask>
  );
}

function RemoveShared({ d, part, onClose }: { d: GroupDetail; part: SharedPart; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const again = useAskAgain();
  async function go() {
    setBusy(true);
    try {
      await removeSharedPart(d.id, part.id);
      onClose();
      toast.success("Shared part removed");
      await again();
    } catch (e) {
      if (e instanceof GoneError) { onClose(); void again(); return; }
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return <Ask title={`Remove ${part.partType}?`} yes="Remove" no="Keep it" busy={busy} error={error} onYes={() => void go()} onNo={onClose}>It stops showing as a match for {part.otherModels?.join(", ") || part.otherCode}. The part itself stays.</Ask>;
}
