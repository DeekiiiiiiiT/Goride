/**
 * S8 notice banners (Stitch screen 16): open dominion_system_notice rows, each with a link to research settings (S4)
 * or trusted sources (S5). Only the banners are kept from that screen; the page under them is unchanged.
 */
import { useEffect, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { researchApi, type ResearchNotice } from "../../../services/researchEngineService";
import { DIcon, PartsButton } from "./ReKit";
import { siteName } from "./researchModel";

/** Go to another Dominion page the way the portal does (address bar + popstate). */
export function goToDominion(search: string) {
  window.history.pushState({}, "", `${window.location.pathname}?${search}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export const openResearchSettings = () => goToDominion("page=pending-motor-vehicles&view=settings");
export const openTrustedSources = () => goToDominion("page=parts-catalog&tab=trusted-sources");

function utcTime(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
}

export function noticeText(n: ResearchNotice): { text: string; target: "settings" | "sites"; tone: "amber" | "blue" } {
  const at = utcTime(n.resumeAt);
  const again = at ? ` It starts again at ${at} UTC.` : "";
  switch (n.kind) {
    case "engine_paused":
      return { text: `Research is paused${n.reason ? `: ${n.reason}` : ""}.${again}`, target: "settings", tone: "amber" };
    case "grounding_limit":
      return { text: `Research is paused: Google's daily search limit was reached.${again}`, target: "settings", tone: "amber" };
    case "spend_cap":
      return { text: `Research is paused: today's research spend reached the daily cap.${again}`, target: "settings", tone: "amber" };
    case "site_blocked":
      return { text: `${siteName(n.subject)} blocks Roam. Its items are now browser checks.`, target: "sites", tone: "blue" };
    case "evidence_changed":
      return { text: `A saved catalogue page changed${n.subject ? ` (${siteName(n.subject)})` : ""}. Its item is back to Needs checking.`, target: "sites", tone: "blue" };
    default:
      return { text: "Research needs a look.", target: "settings", tone: "blue" };
  }
}

/** The open notices that stop research. Empty while loading and when they can't be read. */
export function useResearchNotices(): ResearchNotice[] {
  const { session } = useAuth();
  const token = session?.access_token;
  const [items, setItems] = useState<ResearchNotice[]>([]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    researchApi
      .notices(token)
      .then((rows) => {
        // Owner 27 Nov: "site blocks Roam" is not a banner. Those sites are listed under Settings and health and
        // Trusted sources; a banner is only for something that stops research (paused, limits, spend cap).
        if (!cancelled) setItems(rows.filter((n) => n.kind !== "site_blocked"));
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return items;
}

export function ResearchNoticeBanners({
  onOpenSettings = openResearchSettings,
  onOpenTrustedSources = openTrustedSources,
}: {
  onOpenSettings?: () => void;
  onOpenTrustedSources?: () => void;
}) {
  const items = useResearchNotices();

  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="research-notice-banners">
      {items.map((n) => {
        const t = noticeText(n);
        const amber = t.tone === "amber";
        return (
          <div key={n.id} data-testid={`notice-${n.kind}`} className="pdb-glass flex flex-col gap-3 rounded-[16px] p-4 md:flex-row md:items-center">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                amber ? "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]" : "bg-[var(--pdb-info-bg)] text-[var(--pdb-info)]"
              }`}
            >
              <DIcon name={amber ? "pause" : "shield"} className="text-[20px]" />
            </span>
            <p className="min-w-0 flex-1 text-[14px] text-[var(--pdb-text)]">{t.text}</p>
            <PartsButton variant="secondary" className="w-full shrink-0 md:w-auto" onClick={t.target === "settings" ? onOpenSettings : onOpenTrustedSources}>
              {t.target === "settings" ? "Open settings" : "Open trusted sources"}
            </PartsButton>
          </div>
        );
      })}
    </div>
  );
}
