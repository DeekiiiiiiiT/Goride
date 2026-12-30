import { API_ENDPOINTS } from "./apiConfig";
import { publicAnonKey } from "../utils/supabase/info";

const base = () => `${API_ENDPOINTS.catalog}/admin`;
const coreBase = () => `${API_ENDPOINTS.admin}/admin`;

function adminApiBase(path: string): string {
  const root = path.split("?")[0] ?? path;
  if (
    root.startsWith("part-") ||
    root.startsWith("vehicle-catalog") ||
    root.startsWith("catalog-gate")
  ) {
    return base();
  }
  return coreBase();
}

function edgeHeaders(accessToken: string, contentType?: string): HeadersInit {
  const h: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    apikey: publicAnonKey,
  };
  if (contentType) h["Content-Type"] = contentType;
  return h;
}

async function parseError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const err = body.error ?? body.message;
  return typeof err === "string" && err.length ? err : `HTTP ${res.status}`;
}

async function adminGet(accessToken: string, path: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${adminApiBase(path)}/${path}`, { headers: edgeHeaders(accessToken) });
  if (!res.ok) throw new Error(await parseError(res));
  return await res.json();
}

async function adminSend(accessToken: string, path: string, method: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${adminApiBase(path)}/${path}`, {
    method,
    headers: edgeHeaders(accessToken, "application/json"),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return await res.json();
}

export const partsEnterpriseApi = {
  platforms: (token: string) => adminGet(token, "vehicle-platforms"),
  engines: (token: string) => adminGet(token, "engine-families"),
  groups: (token: string) => adminGet(token, "part-groups"),
  createGroup: (token: string, body: Record<string, unknown>) => adminSend(token, "part-groups", "POST", body),
  rules: (token: string) => adminGet(token, "part-rules"),
  createRule: (token: string, body: Record<string, unknown>) => adminSend(token, "part-rules", "POST", body),
  supersede: (token: string, body: { oldPartId: string; newPartId: string }) => adminSend(token, "part-supersession", "POST", body),
  search: (token: string, q: string) => adminGet(token, `part-search?q=${encodeURIComponent(q)}`),
  ruleReviews: (token: string) => adminGet(token, "part-rule-reviews"),
  resolveRuleReview: (token: string, id: string, notes: string) => adminSend(token, `part-rule-reviews/${id}`, "PATCH", { notes }),
  proposals: (token: string) => adminGet(token, "part-rule-proposals"),
  decideProposal: (token: string, id: string, status: "approved" | "rejected") => adminSend(token, `part-rule-proposals/${id}/decision`, "POST", { status }),
  components: (token: string) => adminGet(token, "service-components"),
  catalogVariants: (token: string, q: string) => adminGet(token, `catalog-variants?q=${encodeURIComponent(q)}`),
  catalogReview: (token: string) => adminGet(token, "part-catalog-review"),
  decidePart: (token: string, partId: string, decision: "confirmed" | "rejected", evidenceUrl?: string) => adminSend(token, "part-catalog-decision", "POST", { partId, decision, evidenceUrl }),
  attachPart: (token: string, partId: string, chassisCode: string) => adminSend(token, "part-catalog-attach", "POST", { partId, chassisCode }),
  addCatalogPart: (token: string, body: Record<string, unknown>) => adminSend(token, "part-catalog-add", "POST", body),
  previewFit: (token: string, body: Record<string, unknown>) => adminSend(token, "catalog/parts/preview", "POST", body),
  saveGuidedPart: (token: string, body: Record<string, unknown>) => adminSend(token, "catalog/parts/guided", "POST", body),
  replaceFit: (token: string, groupId: string, body: Record<string, unknown>) => adminSend(token, `catalog/parts/${groupId}/fit`, "PATCH", body),
  removeFromVehicle: (token: string, body: Record<string, unknown>) => adminSend(token, "catalog/parts/remove", "POST", body),
  saveApplicability: (token: string, body: Record<string, unknown>) => adminSend(token, "catalog/applicability", "POST", body),
  checklist: (token: string, variantId: string) => adminGet(token, `catalog/variants/${variantId}/checklist`),
  specKeys: (token: string) => adminGet(token, "catalog/spec-keys"),
  saveSpec: (token: string, body: Record<string, unknown>) => adminSend(token, "catalog/specs", "POST", body),
  universalParts: (token: string) => adminGet(token, "catalog/universal-parts"),
  saveUniversalPart: (token: string, body: Record<string, unknown>) => adminSend(token, "catalog/universal-parts", "POST", body),
  matrix: (token: string) => adminGet(token, "catalog/matrix"),
  refreshDemand: (token: string) => adminSend(token, "catalog/refresh-demand", "POST", {}),
  seedInUse: (token: string) => adminSend(token, "catalog/seed-in-use", "POST", {}),
  tieredKill: (token: string, killed: boolean) => adminSend(token, "catalog/tiered-kill", "POST", { killed }),
  blast: async (token: string, kind: string, id: string) => {
    const data = await adminGet(token, `catalog/blast?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`);
    return { variantCount: Number(data.variantCount ?? 0), makeCount: Number(data.makeCount ?? 0) };
  },
};
