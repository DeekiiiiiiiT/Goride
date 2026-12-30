// Stitch "Dominion Data quality" 1–2: things to fix, and how much is still missing.
import { useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "../../auth/AuthContext";
import { patchPartsAutoMatchEnabled, runCatalogAudit } from "../../../services/partsAutoMatchApi";
import { Blob, Btn, Dialog, IconBtn, PIcon } from "../parts-database/kit/pdbKit";
import { PhoneBar } from "../parts-database/find/sectionShared";
import { goDominionPage } from "../parts-database/partsCatalogUrl";
import { Menu, type MenuItem } from "../platforms/platformsKit";
import { GAP, checksOf, type Overview, type Problem } from "./qualityApi";
import { Ring, Waiting, useChange, where } from "./qualityKit";
import { GAP_IDS, type Go, type QualityPlace } from "./qualityUrl";

const LOOK: Record<Problem["id"], { icon: string; from: string; to: string }> = {
  parts: { icon: "checklist", from: "#6d4aff", to: "#8127cf" },
  gone: { icon: "link_off", from: "#be123c", to: "#f43f5e" },
  twice: { icon: "content_copy", from: "#f59e0b", to: "#ef4444" },
  "in-use": { icon: "menu_book", from: "#ea580c", to: "#f59e0b" },
  makers: { icon: "sync_problem", from: "#db2777", to: "#f97316" },
  matches: { icon: "compare_arrows", from: "#0284c7", to: "#6366f1" },
  schedules: { icon: "build_circle", from: "#059669", to: "#84cc16" },
  matching: { icon: "hub", from: "#be123c", to: "#f97316" },
};
const CARD = "pdb-glass flex h-full w-full items-center gap-4 rounded-[20px] p-4 text-left transition md:flex-col md:items-start md:rounded-[24px] md:p-6";

export function QualityHome({ query, place, owner, go }: { query: UseQueryResult<Overview>; place: QualityPlace; owner: boolean; go: Go }) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const change = useChange();
  const [passedOpen, setPassedOpen] = useState(false);
  const o = query.data;
  const checks = o ? checksOf(o) : [];
  const bad = checks.filter((c) => c.n > 0);
  const passed = checks.filter((c) => c.n === 0);

  const open = (id: Problem["id"]) => {
    if (id === "matches") goDominionPage("pending-motor-vehicles", { tab: "conflicts" });
    else if (id === "schedules") goDominionPage("maintenance-templates", { tab: "review" });
    else if (id !== "matching") go({ view: id, q: "", open: "", joined: false });
    window.scrollTo(0, 0);
  };
  // What the server says about a failed run is technical, so it stays in the log.
  const plain = (work: Promise<unknown>, sorry: string) => work.catch((e: unknown) => { console.error(e); throw new Error(sorry); });
  const match = () => void change.run("matching", async () => { await plain(runCatalogAudit(token), "The parts were not matched. Try again."); return { said: "Parts matched again" }; });
  const turnOn = () => void change.run("matching", async () => { await plain(patchPartsAutoMatchEnabled(token, true), "Part matching is still off. Try again."); return { said: "Part matching is on" }; });
  const menu: MenuItem[] = [
    { label: "Check again", icon: "refresh", onClick: () => void query.refetch().then((r) => { if (r.isError) toast.error("Could not check again.", where()); }) },
    ...(owner && o && o.matching.state !== "off" ? [{ label: "Match parts now", icon: "hub", onClick: match }] : []),
  ];
  const tabs = [{ id: "fix" as const, name: "To fix", n: o ? bad.length : null }, { id: "missing" as const, name: "Missing", n: null }];

  return (
    <>
      <PhoneBar title="Data quality" onBack={() => goDominionPage("vehicles-home")}><Menu items={menu} /></PhoneBar>
      <header className="hidden items-center gap-3 md:flex">
        <IconBtn icon="arrow_back" label="Back to Vehicles" onClick={() => goDominionPage("vehicles-home")} />
        <h1 className="pdb-head flex-1 text-[32px] font-extrabold leading-tight tracking-tight">Data quality</h1>
        <Menu items={menu} />
      </header>
      <div role="group" aria-label="What to show" className="pdb-glass flex w-full gap-1 rounded-[20px] p-1 md:w-[320px]">
        {tabs.map((t) => (
          <button key={t.id} type="button" aria-pressed={place.tab === t.id} onClick={() => go({ tab: t.id }, "replace")} className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-[16px] text-[14px] font-semibold transition md:min-h-[44px] ${place.tab === t.id ? "bg-[var(--pdb-primary)] text-[var(--pdb-on-primary)]" : "text-[var(--pdb-muted)] hover:bg-[var(--pdb-raised)] hover:text-[var(--pdb-text)]"}`}>
            {t.name}{t.n ? <span className={`pdb-num flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[13px] ${place.tab === t.id ? "bg-[rgba(255,255,255,0.2)]" : "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]"}`}>{t.n}</span> : null}
          </button>
        ))}
      </div>
      {change.error ? <p role="alert" className="flex items-center gap-2 text-[14px] font-semibold text-[var(--pdb-danger)]"><PIcon name="error" size={20} />{change.error}</p> : null}

      <Waiting query={query} tiles={3}>
        {place.tab === "missing" && o ? (
          <ul className="grid gap-3 md:grid-cols-2 md:gap-6 xl:grid-cols-3" data-testid="quality-gaps">
            {GAP_IDS.map((id) => {
              const g = o.gaps[id];
              const words = GAP[id];
              return (
                <li key={id}>
                  <button type="button" data-testid={`quality-gap-${id}`} onClick={() => { go({ view: "gap", gap: id, make: "", q: "" }); window.scrollTo(0, 0); }} className={`${CARD} hover:-translate-y-0.5`}>
                    <span className="md:hidden"><Ring {...g} from={words.from} to={words.to} icon={words.icon} size={76} /></span>
                    <span className="hidden md:block"><Ring {...g} from={words.from} to={words.to} icon={words.icon} /></span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[14px] text-[var(--pdb-muted)]"><b className="pdb-head pdb-num text-[26px] font-extrabold leading-8 text-[var(--pdb-text)] md:text-[36px] md:leading-[44px]">{g.have.toLocaleString("en-US")}</b> of {g.of.toLocaleString("en-US")} cars</span>
                      <span className="pdb-head text-[16px] font-bold md:text-[18px]">{words.name}</span>
                      <span className="text-[14px] text-[var(--pdb-muted)]">{g.missing ? words.missing(g.missing) : "Nothing missing"}</span>
                    </span>
                    <PIcon name="chevron_right" size={22} className="text-[var(--pdb-faint)] md:self-end" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <>
            {bad.length ? (
              <ul className="grid gap-3 md:grid-cols-2 md:gap-6 xl:grid-cols-3" data-testid="quality-problems">
                {bad.map((c) => {
                  const inside = (
                    <>
                      <Blob {...LOOK[c.id]} />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        {c.id === "matching" ? null : <b className="pdb-head pdb-num text-[28px] font-extrabold leading-9 md:text-[44px] md:leading-[52px]">{c.n.toLocaleString("en-US")}</b>}
                        <span className="pdb-head text-[16px] font-bold md:text-[18px]">{c.title}</span>
                        <span className="text-[14px] text-[var(--pdb-muted)]">{c.line}</span>
                      </span>
                    </>
                  );
                  return (
                    <li key={c.id} data-testid={`quality-problem-${c.id}`}>
                      {c.id === "matching" ? (
                        <div className={`${CARD} flex-wrap`}>
                          {inside}
                          {owner ? <Btn className="max-md:w-full" busy={change.busy === "matching"} onClick={o?.matching.state === "off" ? turnOn : match}>{o?.matching.state === "off" ? "Turn on" : "Run again"}</Btn> : null}
                        </div>
                      ) : <button type="button" onClick={() => open(c.id)} className={`${CARD} hover:-translate-y-0.5`}>{inside}<PIcon name="chevron_right" size={22} className="text-[var(--pdb-faint)] md:self-end" /></button>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div data-testid="quality-all-good" className="pdb-glass flex flex-col items-center gap-3 rounded-[24px] px-6 py-14 text-center">
                <Blob icon="check" from="#059669" to="#22c55e" size={72} />
                <p className="pdb-head text-[22px] font-extrabold">Nothing to fix</p>
              </div>
            )}
            {passed.length ? (
              <Btn className="!justify-start" onClick={() => setPassedOpen(true)}>
                <PIcon name="check_circle" fill size={24} className="text-[var(--pdb-ok)]" />
                <span className="flex-1 text-left">{passed.length} {passed.length === 1 ? "check" : "checks"} passed</span>
                <PIcon name="chevron_right" size={20} />
              </Btn>
            ) : null}
          </>
        )}
      </Waiting>
      {passedOpen ? (
        <Dialog title={`${passed.length} ${passed.length === 1 ? "check" : "checks"} passed`} onClose={() => setPassedOpen(false)} width={480} testId="quality-passed">
          <ul className="flex flex-col">
            {passed.map((c) => <li key={c.id} className="flex min-h-[52px] items-center gap-3 text-[15px] font-semibold"><PIcon name="check_circle" fill size={22} className="text-[var(--pdb-ok)]" />{c.passed}</li>)}
          </ul>
        </Dialog>
      ) : null}
    </>
  );
}
