// Stitch: dominion-redesign/c160c221588b4987b7a9d6737e69c3c2
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../auth/AuthContext";
import { fetchMaintenanceGovernanceFlag } from "../maintenance-master/maintenanceMasterApi";
import { MANUAL_WORDS, useSectionCounts, useWaitingTotal } from "../vehicle-catalog/manualLedger";
import { Blob, Btn, PIcon } from "./kit/pdbKit";

const MM_GOVERNANCE_STORAGE_KEY = "dominion.mmGovernance";

function readMmGovernanceFromStorage(): boolean | undefined {
  try {
    const raw = localStorage.getItem(MM_GOVERNANCE_STORAGE_KEY);
    if (raw == null) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "boolean") return parsed;
    return undefined;
  } catch {
    return undefined;
  }
}

function writeMmGovernanceToStorage(value: boolean): void {
  try {
    localStorage.setItem(MM_GOVERNANCE_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // ignore
  }
}

const MODULES: Array<{ id: string; label: string; detail: string; icon: string; from: string; to: string; tab?: string }> = [
  { id: "maintenance-templates", tab: "manuals", label: "Manuals", detail: "The makers' manuals. Everything below follows them.", icon: "menu_book", from: "#7c3aed", to: "#ec4899" },
  { id: "motor-vehicles", label: "Vehicle catalog", detail: "Every make, model and car.", icon: "dataset", from: "#2563eb", to: "#06b6d4" },
  { id: "platforms", label: "Platforms", detail: "Sister cars that share parts.", icon: "hub", from: "#0d9488", to: "#22c55e" },
  { id: "parts-catalog", label: "Parts database", detail: "Every part of a car, by the maker's own sections.", icon: "category", from: "#ea580c", to: "#f59e0b" },
  { id: "pending-motor-vehicles", label: "Pending catalog", detail: "Cars waiting for you to approve.", icon: "hourglass_top", from: "#db2777", to: "#f97316" },
  { id: "vehicle-pictures", label: "Car pictures", detail: "One studio picture per car and colour.", icon: "photo_camera", from: "#4f46e5", to: "#8b5cf6" },
  { id: "part-pictures", label: "Part pictures", detail: "One realistic picture per part, made from the maker's diagram.", icon: "photo_library", from: "#0284c7", to: "#6366f1" },
  { id: "maintenance-templates", label: "Service schedules", detail: "What each car needs, and when.", icon: "build_circle", from: "#059669", to: "#84cc16" },
  { id: "suppliers-prices", label: "Suppliers and prices", detail: "Who sells a part, and for how much.", icon: "storefront", from: "#c026d3", to: "#7c3aed" },
  { id: "catalog-quality", label: "Data quality", detail: "What fails a check, and the same car twice.", icon: "rule", from: "#dc2626", to: "#f43f5e" },
];

export function VehiclesHomePage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { session } = useAuth();
  const token = session?.access_token ?? "";
  const mmGovernanceInitial = readMmGovernanceFromStorage();
  const governanceQuery = useQuery({
    queryKey: ["mm-governance-flag"],
    queryFn: async () => {
      try {
        const result = await fetchMaintenanceGovernanceFlag(token);
        writeMmGovernanceToStorage(result);
        return result;
      } catch {
        return readMmGovernanceFromStorage() ?? false;
      }
    },
    enabled: Boolean(token),
    staleTime: 10 * 60 * 1000,
    initialData: mmGovernanceInitial,
    // The remembered value shows at once, but still ask the server on every visit.
    initialDataUpdatedAt: 0,
  });
  const mmGovernance = governanceQuery.data === true;
  const modules = MODULES.filter((m) => m.id !== "maintenance-templates" || mmGovernance);
  const counts = useSectionCounts();
  const waiting = useWaitingTotal(token);
  const c = counts.data;
  const say = (n: number | undefined) => (n == null ? "—" : n.toLocaleString("en-US"));
  const open = (m: (typeof MODULES)[number]) => {
    onNavigate(m.id);
    if (!m.tab) return;
    window.history.replaceState({ page: m.id }, "", `${window.location.pathname}?page=${m.id}&tab=${m.tab}`);
    window.dispatchEvent(new PopStateEvent("popstate", { state: { page: m.id } }));
  };

  return (
    <div className="pdb mx-auto flex w-full max-w-7xl flex-col gap-6 bg-transparent px-4 py-6 md:gap-8 md:px-8 md:py-8" data-testid="vehicles-home">
      <h1 className="pdb-head hidden text-[32px] font-extrabold tracking-tight md:block">Vehicles</h1>
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Kpi label="Vehicles" value={say(c?.cars)} hint={c ? `${say(c.models)} models` : ""} icon="directions_car" />
        <Kpi label={MANUAL_WORDS.verified} value={say(c?.verified)} hint={c ? `from ${say(c.manuals)} manuals` : ""} icon="menu_book" />
        <Kpi label="With parts" value={say(c?.carsWithParts)} hint={c ? `${say(c.partsOnFile)} parts on file` : ""} icon="extension" />
        <Kpi label="Waiting" value={say(waiting.data)} hint="for you to check" icon="pending_actions" />
      </div>
      {counts.isError || waiting.isError ? (
        <div className="flex flex-wrap items-center gap-3 text-[15px]" role="alert">
          Some numbers couldn&apos;t load.
          <Btn onClick={() => { void counts.refetch(); void waiting.refetch(); }}>Try again</Btn>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2 md:gap-4">
        {modules.map((m) => (
          <button
            key={m.label}
            type="button"
            className="flex min-h-[80px] w-full items-center gap-4 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-surface)] p-4 text-left hover:bg-[var(--pdb-raised)]"
            onClick={() => open(m)}
          >
            <Blob from={m.from} to={m.to} icon={m.icon} size={48} />
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold text-[var(--pdb-text)]">{m.label}</span>
              <span className="block text-[13px] text-[var(--pdb-muted)]">{m.detail}</span>
            </span>
            <PIcon name="chevron_right" className="text-[var(--pdb-muted)]" />
          </button>
        ))}
      </div>
    </div>
  );
}

function Kpi({ label, value, hint, icon }: { label: string; value: string; hint: string; icon: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-[20px] border border-[var(--pdb-border)] bg-[var(--pdb-surface)] p-4 md:p-5">
      <span className="flex items-start justify-between gap-2 text-[13px] font-semibold text-[var(--pdb-muted)]">
        {label}
        <PIcon name={icon} size={20} />
      </span>
      <span className="pdb-num text-[28px] font-extrabold leading-tight text-[var(--pdb-text)]">{value}</span>
      <span className="text-[13px] text-[var(--pdb-muted)]">{hint}</span>
    </div>
  );
}
