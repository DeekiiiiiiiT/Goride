// Gas-card programs (plan §5.8). Look: the owner's Stitch "Fuel control room" gas_card_programs (desktop table with a
// ⋯ dropdown per row; phone cards with a ⋯ bottom sheet). Board: + Add program, Programs and Active tiles.
// Dominion is master data only: a program shows its code, name, mode, status, own card fee and a company COUNT.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { CreditCard, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { FuelTabs } from "../fuel-kit/FuelTabs";
import { FuelBoard, FuelPage, ListSkeleton, LoadError, Meter, OfflineBar, SheetLayer, StateCard, Toast, timeOnly, useOnline } from "../fuel-kit/FuelKit";
import { ProgramSheet } from "./ProgramSheet";
import {
  MODE_WORD,
  STATUS_WORD,
  companiesWord,
  deleteProgram,
  gasCardKeys,
  setProgramStatus,
  useGasCardPrograms,
  type GasCardProgram,
} from "./gasCardsApi";
import "./gasCards.css";

type Ask = { kind: "pause" | "resume" | "delete"; program: GasCardProgram };

function useIsPhone() {
  const query = "(max-width: 767px)";
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setPhone(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}

export function GasCardProgramsPage({ role, onNavigate }: { role: string | null | undefined; onNavigate?: (page: string) => void }) {
  const canOwner = dominionCan(role, "fuel.settings");
  const online = useOnline();
  const phone = useIsPhone();
  const client = useQueryClient();
  const list = useGasCardPrograms();
  const [sheet, setSheet] = useState<{ program: GasCardProgram | null } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const items = list.data?.items ?? [];
  const active = items.filter((p) => p.status === "active").length;
  const refresh = () => void client.invalidateQueries({ queryKey: gasCardKeys.all });
  const openAdd = () => setSheet({ program: null });

  const actionsFor = (p: GasCardProgram): RowAction[] => [
    { label: "Edit", icon: <Pencil size={20} />, onPick: () => setSheet({ program: p }) },
    p.status === "active"
      ? { label: "Pause", icon: <Pause size={20} />, onPick: () => setAsk({ kind: "pause", program: p }) }
      : { label: "Resume", icon: <Play size={20} />, onPick: () => setAsk({ kind: "resume", program: p }) },
    {
      label: "Delete",
      icon: <Trash2 size={20} />,
      danger: true,
      onPick: () => setAsk({ kind: "delete", program: p }),
      disabledWhy: p.companies > 0 ? `In use by ${companiesWord(p.companies)}. Pause it instead.` : undefined,
    },
  ];

  return (
    <FuelPage>
      {!online ? <OfflineBar updatedAt={list.dataUpdatedAt || undefined} onRetry={refresh} /> : null}
      <FuelBoard
        crumbs={[{ label: "Fuel", page: "fuel-home" }, { label: "Gas-card programs" }]}
        title="Gas-card programs"
        tip="JAA company codes Roam knows. Roam managed: Roam uploads the statement. Self-serve: the company uploads its own."
        updated={list.dataUpdatedAt ? timeOnly(list.dataUpdatedAt) : null}
        onNavigate={onNavigate}
        onRefresh={refresh}
        refreshing={list.isFetching}
        actions={
          canOwner ? (
            <button type="button" className="fd-btn fd-btn-primary gc-add" onClick={openAdd} disabled={!online} aria-label="Add program">
              <Plus size={18} aria-hidden /> <span className="max-md:hidden">Add program</span>
            </button>
          ) : null
        }
      >
        <div className="grid grid-cols-2 gap-3 md:max-w-[440px] md:gap-4" aria-label="Programs summary">
          <div className="fd-tile">
            <Meter label="Programs" value={list.data ? String(items.length) : list.isError ? "—" : "…"} fill={items.length ? 1 : 0} colour="#fb923c" />
          </div>
          <div className="fd-tile">
            <Meter label="Active" value={list.data ? String(active) : list.isError ? "—" : "…"} fill={items.length ? active / items.length : 0} colour="#2dd4bf" />
          </div>
        </div>
      </FuelBoard>
      <FuelTabs current="fuel-jaa-cards" onNavigate={onNavigate} />

      {list.isError && !list.data ? (
        <LoadError what="gas-card programs" onRetry={() => void list.refetch()} busy={list.isFetching} />
      ) : !list.data ? (
        <ListSkeleton label="Loading gas-card programs" rows={3} />
      ) : !items.length ? (
        <StateCard tone="muted" icon={<CreditCard size={28} />} title="No programs yet" text="Add a JAA company code so fleets can put cards on it.">
          {canOwner ? (
            <button type="button" className="fd-btn fd-btn-primary" onClick={openAdd} disabled={!online}>
              <Plus size={18} aria-hidden /> Add program
            </button>
          ) : null}
        </StateCard>
      ) : (
        <section className="fd-card fd-panel gc-panel" aria-label="Gas-card programs">
          {list.isError ? (
            <p role="alert" className="mb-3 text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
              Couldn't refresh. Showing the last list.
            </p>
          ) : null}
          <div className="gc-head" aria-hidden>
            <span>Program</span>
            <span>Mode</span>
            <span>Status</span>
            <span>Companies</span>
            <span />
          </div>
          <ul className="gc-list">
            {items.map((p) => {
              const menu = canOwner ? <RowMenu title={p.name} items={actionsFor(p)} phone={phone} disabled={!online} /> : null;
              return (
                <li key={p.id}>
                  <div className="gc-row">
                    <span className="min-w-0">
                      <span className="block font-bold fd-heading text-[17px] truncate">{p.name}</span>
                      <span className="block text-sm fd-muted tabular-nums">Code {p.code}</span>
                    </span>
                    <span>{MODE_WORD[p.mode]}</span>
                    <span>
                      <StatusPill status={p.status} />
                    </span>
                    <span className="tabular-nums">{companiesWord(p.companies)}</span>
                    <span className="flex justify-end">{menu}</span>
                  </div>
                  <div className="gc-card">
                    <div className="flex-1 min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-bold fd-heading">{p.name}</span>
                        <StatusPill status={p.status} />
                      </p>
                      <p className="fd-muted text-[15px]">
                        {MODE_WORD[p.mode]} · {companiesWord(p.companies)}
                      </p>
                    </div>
                    {menu}
                  </div>
                </li>
              );
            })}
          </ul>
          {!canOwner ? <p className="mt-3 text-sm fd-muted">Only the owner can add or change programs.</p> : null}
        </section>
      )}

      <SheetLayer>
        {sheet ? (
          <ProgramSheet
            program={sheet.program}
            others={items.filter((p) => p.id !== sheet.program?.id).map((p) => p.code)}
            online={online}
            onClose={() => setSheet(null)}
            onSaved={(m) => {
              setSheet(null);
              setToast(m);
            }}
          />
        ) : null}
        {ask ? (
          <ReasonSheet
            ask={ask}
            online={online}
            onClose={() => setAsk(null)}
            onDone={(m) => {
              setAsk(null);
              setToast(m);
            }}
          />
        ) : null}
        <Toast text={toast} onDone={() => setToast(null)} />
      </SheetLayer>
    </FuelPage>
  );
}

function StatusPill({ status }: { status: GasCardProgram["status"] }) {
  return (
    <span className="fd-pill gc-status" data-v={status}>
      {STATUS_WORD[status]}
    </span>
  );
}

type RowAction = { label: string; icon: ReactNode; onPick: () => void; danger?: boolean; disabledWhy?: string };

/**
 * The row's ⋯: a dropdown on desktop, a bottom sheet on phone (Stitch). A blocked action stays in the list,
 * greyed out, with the reason under it.
 */
function RowMenu({ title, items, phone, disabled }: { title: string; items: RowAction[]; phone: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!phone && ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, phone]);

  const pick = (a: RowAction) => {
    if (a.disabledWhy) return;
    setOpen(false);
    a.onPick();
  };
  const entries = (cls: string) =>
    items.map((a) => (
      <button
        key={a.label}
        type="button"
        role="menuitem"
        className={`${cls}${a.danger ? " gc-danger" : ""}`}
        aria-disabled={a.disabledWhy ? true : undefined}
        onClick={() => pick(a)}
      >
        <span className="gc-menu-icon" aria-hidden>
          {a.icon}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block">{a.label}</span>
          {a.disabledWhy ? <span className="gc-menu-why">{a.disabledWhy}</span> : null}
        </span>
      </button>
    ));

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="fd-icon-btn gc-more"
        aria-label={`More for ${title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal size={20} />
      </button>
      {open && !phone ? (
        <div className="fd-menu gc-menu" role="menu" aria-label={`Actions for ${title}`}>
          {entries("fd-menu-item gc-menu-item")}
        </div>
      ) : null}
      {open && phone ? (
        <SheetLayer>
          <div className="fd-overlay" aria-hidden onClick={() => setOpen(false)} />
          <section className="fd-sheet gc-actions" role="dialog" aria-modal="true" aria-label={`Actions for ${title}`}>
            <div className="fd-grabber" aria-hidden />
            <header className="fd-sheet-head">
              <h2 className="flex-1 text-2xl font-extrabold fd-heading truncate">{title}</h2>
            </header>
            <div className="gc-actions-list" role="menu">
              {entries("gc-action")}
            </div>
          </section>
        </SheetLayer>
      ) : null}
    </div>
  );
}

const ASK_WORDS = {
  pause: {
    title: "Pause program?",
    text: "Fleets can't put new cards on a paused program. Cards already on it keep working.",
    button: "Pause program",
    busy: "Pausing…",
    done: "Program paused.",
  },
  resume: {
    title: "Resume program?",
    text: "Fleets can put new cards on it again.",
    button: "Resume program",
    busy: "Resuming…",
    done: "Program resumed.",
  },
  delete: {
    title: "Delete program?",
    text: "No company uses it. Deleting can't be undone; you can add the code again later.",
    button: "Delete program",
    busy: "Deleting…",
    done: "Program deleted.",
  },
} as const;

function ReasonSheet({ ask, online, onClose, onDone }: { ask: Ask; online: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const w = ASK_WORDS[ask.kind];
  const p = ask.program;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, busy]);

  const ready = useMemo(() => reason.trim().length > 0 && online && !busy, [reason, online, busy]);

  async function go() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      if (ask.kind === "delete") await deleteProgram(p.id, reason.trim());
      else await setProgramStatus(p.id, ask.kind === "pause" ? "paused" : "active", reason.trim());
      await client.invalidateQueries({ queryKey: gasCardKeys.all });
      onDone(w.done);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nothing was changed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="fd-overlay" aria-hidden onClick={busy ? undefined : onClose} />
      <section className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-labelledby="gc-ask-title">
        <div className="fd-grabber" aria-hidden />
        <header className="fd-sheet-head">
          <h2 id="gc-ask-title" className="flex-1 text-2xl font-extrabold fd-heading">
            {w.title}
          </h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </header>
        <div className="fd-sheet-body space-y-4">
          <p className="font-semibold">
            {p.name} · Code {p.code}
          </p>
          <p className="fd-muted">{w.text}</p>
          <label className="block">
            <span className="fd-label">Reason (required)</span>
            <textarea
              className="mt-1 gc-textarea"
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 500))}
              rows={3}
              placeholder="Say why"
              autoFocus
            />
          </label>
          {!online ? (
            <p className="fd-note" data-tone="warning" role="status">
              You're offline. Try again when you're back online.
            </p>
          ) : null}
          {error ? (
            <p className="fd-note" data-tone="danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <footer className="fd-sheet-foot">
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={`fd-btn ${ask.kind === "delete" ? "fd-btn-danger-solid" : "fd-btn-primary"}`}
            onClick={() => void go()}
            disabled={!ready}
          >
            {busy ? w.busy : w.button}
          </button>
        </footer>
      </section>
    </>
  );
}
