import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthContext";
import { api, getLastFleetCoreLatencyMs } from "../../services/api";
import { CarFront, LayoutGrid, MoreHorizontal, Users } from "lucide-react";
import { useSidebar } from "../ui/sidebar";

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function FleetStatusStrip({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const now = useClock();
  const [query, setQuery] = useState("");
  const { user, role } = useAuth();
  const who = user?.user_metadata?.full_name || user?.email?.split("@")[0] || "You";
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Jamaica";
  return (
    <div className="hidden shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-950 px-4 py-2 text-slate-100 lg:flex">
      <form
        className="flex min-w-0 flex-1 items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onNavigate?.("vehicles");
          if (query.trim()) sessionStorage.setItem("fleet-vehicle-search", query.trim());
        }}
      >
        <label className="sr-only" htmlFor="fleet-hub-search">Switch vehicle or search hub...</label>
        <input
          id="fleet-hub-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Switch vehicle or search hub..."
          className="h-9 w-full max-w-md rounded-md bg-slate-800 px-3 text-sm text-slate-100 placeholder:text-slate-400"
        />
      </form>
      <div className="flex items-center gap-4 text-xs">
        <span>{now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short" })}</span>
        <span className="text-slate-400">{zone}</span>
        <span>JM (JMD)</span>
        <span className="rounded-full bg-slate-800 px-2 py-1">{who.slice(0, 2).toUpperCase()} · {who}{role ? ` · ${role}` : ""}</span>
      </div>
    </div>
  );
}

function useFleetHealthStatus() {
  const health = useQuery({
    queryKey: ["fleet-parts-health"],
    queryFn: async () => {
      try {
        await api.partsMyVehicles();
        return "ALL SYSTEMS NOMINAL";
      } catch {
        return "FLEET-CORE UNREACHABLE";
      }
    },
    refetchInterval: 60_000,
  });
  return health.data || "CHECKING…";
}

export function FleetFooter() {
  const [latency, setLatency] = useState<number | null>(() => getLastFleetCoreLatencyMs());
  const [hideForFindPartsResults, setHideForFindPartsResults] = useState(
    () => typeof document !== "undefined" && document.body.hasAttribute("data-fleet-find-parts-results"),
  );
  const status = useFleetHealthStatus();
  useEffect(() => {
    const sync = () => setLatency(getLastFleetCoreLatencyMs());
    sync();
    window.addEventListener("fleet-core-latency", sync);
    return () => window.removeEventListener("fleet-core-latency", sync);
  }, []);
  useEffect(() => {
    const sync = () => setHideForFindPartsResults(document.body.hasAttribute("data-fleet-find-parts-results"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-fleet-find-parts-results"] });
    return () => observer.disconnect();
  }, []);
  if (hideForFindPartsResults) return null;
  return (
    <footer className="hidden shrink-0 items-center justify-between border-t border-slate-200 bg-white px-4 py-1 text-[11px] tracking-wide text-slate-500 lg:flex dark:border-slate-800 dark:bg-slate-950">
      <span>LATENCY: {latency ?? 0}ms</span>
      <span>STATUS: {status}</span>
      <span>© {new Date().getFullYear()} Roam Fleet</span>
    </footer>
  );
}

const PHONE = [
  { id: "dashboard", label: "Dashboard", Icon: LayoutGrid },
  { id: "drivers", label: "Drivers", Icon: Users },
  { id: "vehicles", label: "Vehicles", Icon: CarFront },
] as const;

/** Phone bottom bar: a floating card with three main places and More (opens the full menu). */
export function FleetPhoneNav({
  currentPage,
  onNavigate,
}: {
  currentPage?: string;
  onNavigate?: (page: string) => void;
}) {
  const { openMobile, setOpenMobile } = useSidebar();
  const item = (on: boolean) =>
    `flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl text-[13px] font-semibold transition-colors ${
      on ? "bg-gradient-to-r from-indigo-600 to-sky-500 text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]" : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
    }`;
  return (
    <div className="shrink-0 px-3 pb-[max(10px,env(safe-area-inset-bottom,0px))] pt-2 md:mx-auto md:w-full md:max-w-[560px]">
      <nav
        className="flex gap-1 rounded-[22px] bg-white p-1.5 shadow-[0_6px_24px_rgba(55,60,90,0.14)] ring-1 ring-slate-200/70 dark:bg-slate-900 dark:ring-slate-800"
        aria-label="Main"
        data-fleet-bottom-bar=""
      >
        {PHONE.map(({ id, label, Icon }) => {
          const on = currentPage === id;
          return (
            <button
              key={id}
              type="button"
              className={item(on)}
              aria-current={on ? "page" : undefined}
              onClick={() => onNavigate?.(id)}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              {label}
            </button>
          );
        })}
        <button type="button" className={item(openMobile)} aria-haspopup="menu" onClick={() => setOpenMobile(true)}>
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          More
        </button>
      </nav>
    </div>
  );
}
