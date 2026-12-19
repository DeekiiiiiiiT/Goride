// Stitch: desktop screen 1 "Find parts home"; phone screen 1. Plan F1.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchPartTerm } from "../partsDatabaseApi";
import { Btn, Card, CouldNotLoad, LoadingTiles, NoMatch, PIcon, SearchBox, makerGradient } from "../kit/pdbKit";
import { clearRecentCars, loadRecentCars, useCarLines, yearsText, type CarLine, type RecentCar } from "./findShared";

type Suggestion =
  | { kind: "car"; key: string; line: CarLine; text: string; sub: string }
  | { kind: "frame"; key: string; line: CarLine; text: string; sub: string }
  | { kind: "part"; key: string; number: string; text: string; sub: string };

export function FindPartsHome({
  owner,
  onMake,
  onModel,
  onCar,
  onPartNumber,
  onAddCar,
}: {
  owner: boolean;
  onMake: (make: string) => void;
  onModel: (make: string, model: string) => void;
  onCar: (id: string, make: string, model: string) => void;
  onPartNumber: (number: string) => void;
  onAddCar: () => void;
}) {
  const lines = useCarLines();
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [recent, setRecent] = useState<RecentCar[]>(loadRecentCars);
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(text.trim()), 250);
    return () => window.clearTimeout(t);
  }, [text]);
  const partHits = useQuery({
    queryKey: ["fp-part-term", term],
    queryFn: () => fetchPartTerm(term),
    enabled: term.length >= 3,
    staleTime: 60_000,
  });

  const makers = useMemo(() => {
    const map = new Map<string, { make: string; models: number; withParts: number }>();
    for (const l of lines.data ?? []) {
      const m = map.get(l.make) ?? { make: l.make, models: 0, withParts: 0 };
      m.models += 1;
      if (l.hasParts) m.withParts += 1;
      map.set(l.make, m);
    }
    return [...map.values()].sort((a, b) => a.make.localeCompare(b.make));
  }, [lines.data]);
  const withParts = makers.filter((m) => m.withParts > 0);
  const known = (lines.data ?? []).some((l) => l.hasParts !== null);

  const suggestions = useMemo<Suggestion[]>(() => {
    const q = term.toLowerCase();
    if (q.length < 2) return [];
    const words = q.split(/\s+/).filter(Boolean);
    const out: Suggestion[] = [];
    for (const l of lines.data ?? []) {
      const name = `${l.make} ${l.model}`.toLowerCase();
      if (words.every((w) => name.includes(w))) {
        out.push({ kind: "car", key: `c-${l.make}-${l.model}`, line: l, text: `${l.make} ${l.model}${yearsText(l.yearFrom, l.yearTo) ? ` ${yearsText(l.yearFrom, l.yearTo)}` : ""}`, sub: "Car" });
      }
      for (const f of l.frames) {
        if (f.toLowerCase().includes(q.replace(/\s+/g, ""))) out.push({ kind: "frame", key: `f-${f}-${l.make}-${l.model}`, line: l, text: f, sub: `${l.make} ${l.model}` });
      }
    }
    for (const h of partHits.data?.hits ?? []) {
      if (h.kind === "part" && h.number) out.push({ kind: "part", key: `p-${h.id}`, number: h.number, text: h.number, sub: h.plainName });
    }
    return out.slice(0, 12);
  }, [term, lines.data, partHits.data]);

  function pick(s: Suggestion) {
    if (s.kind === "part") onPartNumber(s.number);
    else onModel(s.line.make, s.line.model);
  }

  return (
    <div className="flex flex-col gap-8" data-testid="fp-home">
      <Card className="flex flex-col gap-3">
        <h2 className="pdb-head text-[22px] font-bold">Find a part</h2>
        <SearchBox
          value={text}
          onChange={setText}
          label="Search for a car, frame code or part number"
          placeholder="Type a car, frame code or part number"
          testId="fp-search"
          onKeyDown={(e) => { if (e.key === "Enter" && suggestions[0]) pick(suggestions[0]); }}
        />
        {term.length >= 2 ? (
          suggestions.length ? (
            <ul className="flex flex-col gap-1" data-testid="fp-suggestions">
              {suggestions.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => pick(s)}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-[16px] px-3 text-left transition hover:bg-[var(--pdb-raised)]"
                  >
                    <PIcon name={s.kind === "part" ? "settings" : s.kind === "frame" ? "tag" : "directions_car"} className="text-[20px] text-[var(--pdb-accent)]" />
                    <span className={`font-semibold ${s.kind === "car" ? "" : "pdb-num"}`}>{s.text}</span>
                    <span className="text-[13px] text-[var(--pdb-muted)]">· {s.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : lines.isSuccess && !partHits.isFetching ? (
            <NoMatch text={`No car matches '${term}'.`} onClear={() => setText("")} extra={owner ? <Btn kind="primary" icon="add" onClick={onAddCar}>Add this car</Btn> : null} />
          ) : null
        ) : null}
      </Card>

      {recent.length ? (
        <section className="flex flex-col gap-3" data-testid="fp-recent">
          <div className="flex items-center justify-between gap-3">
            <h2 className="pdb-head text-[17px] font-bold">Recent cars</h2>
            <Btn onClick={() => { clearRecentCars(); setRecent([]); }}>Clear recent</Btn>
          </div>
          <div className="flex flex-wrap gap-2">
            {recent.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onCar(r.id, r.make, r.model)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 text-[14px] font-semibold transition hover:bg-[var(--pdb-raised)]"
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: makerGradient(r.make) }} />
                {r.label}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {lines.isLoading ? <LoadingTiles count={8} /> : null}
      {lines.isError ? <CouldNotLoad onRetry={() => { void lines.refetch(); }} /> : null}
      {lines.data ? (
        <>
          {known && withParts.length ? (
            <section className="flex flex-col gap-3">
              <h2 className="pdb-head text-[17px] font-bold">Makers with parts</h2>
              <MakerGrid makers={withParts} onMake={onMake} />
            </section>
          ) : null}
          <section className="flex flex-col gap-3">
            <h2 className="pdb-head text-[17px] font-bold">All makers A–Z</h2>
            <MakerGrid makers={makers} onMake={onMake} />
          </section>
        </>
      ) : null}
    </div>
  );
}

function MakerGrid({ makers, onMake }: { makers: Array<{ make: string; models: number; withParts: number }>; onMake: (m: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {makers.map((m) => (
        <button
          key={m.make}
          type="button"
          data-testid="fp-maker"
          onClick={() => onMake(m.make)}
          className="pdb-glass flex min-h-[112px] flex-col justify-between gap-3 rounded-[24px] p-4 text-left transition hover:-translate-y-0.5"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full text-[17px] font-bold text-[#ffffff]" style={{ background: makerGradient(m.make) }}>
            {m.make.charAt(0).toUpperCase()}
          </span>
          <span>
            <span className="pdb-head block text-[16px] font-bold">{m.make}</span>
            <span className="block text-[12px] text-[var(--pdb-muted)]">
              {m.models} model{m.models === 1 ? "" : "s"}{m.withParts ? ` · ${m.withParts} with parts` : ""}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
