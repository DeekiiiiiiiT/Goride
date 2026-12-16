/**
 * Peeled from index.tsx — Wave F0. Behavior unchanged.
 */
import type { Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { requireAuth } from "./rbac_middleware.ts";
import {
  belongsToOrg,
  filterByOrg,
  getOrgId,
  isPlatformCatalogueEditor,
  stampOrg,
} from "./org_scope.ts";
import {
  isStrictOrgIsolationEnabled,
  isUnclaimedCompanyValue,
} from "./org_scope_policy.ts";
import {
  validateEarningsPolicyPayload,
  normalizeEarningsPolicyForPersist,
} from "./earnings_policy_validation.ts";

export function registerEarningsPolicyRoutes(app: Hono) {
  // --- EARNINGS POLICIES ---
  // Bundled tiers + quotas + personalAllowance with version scheduling.
  // Empty by default — does NOT auto-seed Default on GET.
  // Runtime consumers fall back to legacy prefs when policies empty.

  app.get("/make-server-37f42386/earnings-policies", requireAuth(), async (c) => {
    try {
      const items = await kv.getByPrefix("earnings_policy:");
      // NO auto-seed — return empty array when library is empty
      return c.json(filterByOrg(items || [], c, { kind: "earnings_policies" }));
    } catch (e: any) { return c.json({ error: e.message }, 500); }
  });

  app.post("/make-server-37f42386/earnings-policies", requireAuth(), async (c) => {
    try {
      const isolationOn = isStrictOrgIsolationEnabled();
      const raw = await c.req.json();
      const validationError = validateEarningsPolicyPayload(raw);
      if (validationError) return c.json({ error: validationError }, 400);

      // Persist migrated assignments shape (legacy driverIds windows → assignments)
      const item = normalizeEarningsPolicyForPersist(raw);
      if (!item.id) item.id = crypto.randomUUID();

      const allPolicies = (await kv.getByPrefix("earnings_policy:")) || [];
      const existing = allPolicies.find((p: any) => p?.id === item.id);
      if (isolationOn && existing) {
        const canEdit = belongsToOrg(existing, c, { kind: "earnings_policies", forWrite: true });
        if (!canEdit) {
          const shared = isUnclaimedCompanyValue(existing.organizationId);
          return c.json(
            { error: shared ? "Only platform staff can change shared earnings policies" : "Earnings policy not found" },
            shared ? 403 : 404,
          );
        }
      }

      // Enforce single default — clear isDefault from other policies
      if (item.isDefault) {
        for (const other of allPolicies) {
          if (other?.id && other.id !== item.id && other.isDefault) {
            if (!isolationOn || belongsToOrg(other, c, { kind: "earnings_policies", forWrite: true })) {
              await kv.set(`earnings_policy:${other.id}`, { ...other, isDefault: false });
            }
          }
        }
      }

      let toSave: Record<string, unknown> = item as Record<string, unknown>;
      if (isolationOn) {
        toSave = { ...toSave };
        delete toSave.organizationId;
        const existingOrg = String((existing as Record<string, unknown> | undefined)?.organizationId || "").trim();
        const keepShared = Boolean(
          existing &&
          isPlatformCatalogueEditor(c) &&
          isUnclaimedCompanyValue(existing.organizationId)
        );
        const preservePrivateOrg = Boolean(
          existing &&
          isPlatformCatalogueEditor(c) &&
          !getOrgId(c) &&
          existingOrg &&
          !isUnclaimedCompanyValue(existingOrg)
        );
        if (preservePrivateOrg) {
          // Platform editing another company's private copy must not strip its stamp.
          toSave.organizationId = existingOrg;
        } else if (!keepShared) {
          // Editing a shared default stays shared; a company always gets its own stamp.
          toSave = stampOrg(toSave, c);
        }
      } else {
        toSave = stampOrg(toSave, c);
      }
      await kv.set(`earnings_policy:${item.id}`, toSave);
      return c.json({ success: true, data: item });
    } catch (e: any) { return c.json({ error: e.message }, 500); }
  });

  app.delete("/make-server-37f42386/earnings-policies/:id", requireAuth(), async (c) => {
    const id = c.req.param("id");
    try {
      const isolationOn = isStrictOrgIsolationEnabled();
      const existing = (await kv.getByPrefix("earnings_policy:")) || [];
      const target = existing.find((p: any) => p?.id === id);
      if (!target) return c.json({ success: true });

      if (isolationOn) {
        const canDelete = belongsToOrg(target, c, { kind: "earnings_policies", forWrite: true });
        if (!canDelete) {
          const shared = isUnclaimedCompanyValue(target.organizationId);
          return c.json(
            { error: shared ? "Only platform staff can delete shared earnings policies" : "Earnings policy not found" },
            shared ? 403 : 404,
          );
        }
      }

      // Block deleting last policy
      if (existing.length <= 1) {
        return c.json({ error: "Cannot delete the last remaining earnings policy." }, 409);
      }
      // Block deleting default
      if (target.isDefault) {
        return c.json({ error: "Cannot delete the default policy. Set another policy as default first." }, 409);
      }

      await kv.del(`earnings_policy:${id}`);
      return c.json({ success: true });
    } catch (e: any) { return c.json({ error: e.message }, 500); }
  });

}
