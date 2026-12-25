import { CategoriesPage } from "./categories/CategoriesPage";
import type { Go } from "./register/PlaceSheet";
import { RegisterPage } from "./register/RegisterPage";
import type { ParishMapSlot } from "./review/CoverageView";
import { ReviewPage } from "./review/ReviewPage";

export type { ParishMapSlot };

export function PlacesDesk({ apiBase, getToken, mode, canWrite = false, onNavigate, renderMap }: {
  apiBase: string;
  getToken: () => Promise<string | null>;
  mode: "register" | "categories" | "review";
  canWrite?: boolean;
  onNavigate?: Go;
  /** Draws Jamaica on the Coverage page. The borders are Dominion's own data, so Dominion draws it. */
  renderMap?: ParishMapSlot;
}) {
  if (mode === "categories") return <CategoriesPage apiBase={apiBase} getToken={getToken} canWrite={canWrite} />;
  if (mode === "review") return <ReviewPage apiBase={apiBase} getToken={getToken} canWrite={canWrite} onNavigate={onNavigate} renderMap={renderMap} />;
  return <RegisterPage apiBase={apiBase} getToken={getToken} canWrite={canWrite} onNavigate={onNavigate} />;
}
