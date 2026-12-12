/**
 * Platform expense category catalog. There is no vendor list: people type the vendor name.
 */
import type { Context } from "npm:hono@4.3.11";
import type { Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import type { ExpenseHubCategory } from "../../../packages/types/src/expenseHub.ts";

const ADMIN_CAT = "/make-server-37f42386/admin/platform-categories";

const CATEGORY_PREFIX = "platform_expense_category:";

function nowIso() {
  return new Date().toISOString();
}

async function listPlatformCategories(): Promise<ExpenseHubCategory[]> {
  return ((await kv.getByPrefix(CATEGORY_PREFIX)) as ExpenseHubCategory[]) || [];
}

const BUILT_IN_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: "Insurance", label: "Insurance" },
  { value: "Security", label: "Security (Tracker/GPS)" },
  { value: "Lease", label: "Vehicle Lease/Financing" },
  { value: "Maintenance", label: "Maintenance Contract" },
  { value: "Software", label: "Software Subscription" },
  { value: "Permits", label: "Permits & Licenses" },
  { value: "Equipment", label: "Equipment Rental" },
  { value: "Parking", label: "Parking" },
  { value: "Other", label: "Other" },
];

function builtInCategoryItems(): ExpenseHubCategory[] {
  return BUILT_IN_CATEGORIES.map((c) => ({
    id: `system:${c.value}`,
    value: c.value,
    label: c.label,
    isSystem: true,
    isActive: true,
    createdAt: "",
    updatedAt: "",
  }));
}

/** Merge platform + built-in categories (platform rows win on same value). */
export async function mergeCategoryCatalog(): Promise<ExpenseHubCategory[]> {
  const allPlatform = await listPlatformCategories();
  const platform = allPlatform.filter((c) => c.isActive !== false);
  // Inactive platform rows suppress matching built-ins after soft-delete.
  const suppressed = new Set(
    allPlatform
      .filter((c) => c.isActive === false)
      .map((c) => String(c.value || "").toLowerCase()),
  );
  const builtIn = builtInCategoryItems();
  const seen = new Set(platform.map((c) => String(c.value || "").toLowerCase()));
  const extras = builtIn.filter(
    (c) => !seen.has(c.value.toLowerCase()) && !suppressed.has(c.value.toLowerCase()),
  );
  return [...platform, ...extras];
}

type CategoryWrite =
  | { ok: true; data: ExpenseHubCategory }
  | { ok: false; status: number; error: string };

export async function createPlatformCategory(body: {
  id?: string;
  label?: string;
  name?: string;
  value?: string;
  notes?: string;
}): Promise<CategoryWrite> {
  const label = String(body.label || body.name || "").trim();
  if (!label) return { ok: false, status: 400, error: "Category name is required" };
  const slugParts = label.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  const autoValue = slugParts
    .map((p: string) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join("");
  const value = String(body.value || autoValue || "Custom").trim();
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value)) {
    return { ok: false, status: 400, error: "Category code must start with a letter (letters/numbers/_ only)" };
  }
  if (BUILT_IN_CATEGORIES.some((b) => b.value.toLowerCase() === value.toLowerCase())) {
    return { ok: false, status: 409, error: "That category already exists in the standard list" };
  }
  const existing = await listPlatformCategories();
  if (existing.some((row) => row.isActive !== false && String(row.value || "").toLowerCase() === value.toLowerCase())) {
    return { ok: false, status: 409, error: "A category with that code already exists" };
  }
  const category: ExpenseHubCategory = {
    id: body.id || crypto.randomUUID(),
    value,
    label,
    notes: body.notes ? String(body.notes).trim() : undefined,
    isSystem: false,
    isActive: true,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  await kv.set(`${CATEGORY_PREFIX}${category.id}`, category);
  return { ok: true, data: category };
}

export async function updatePlatformCategory(
  id: string,
  body: { label?: string; notes?: string; isActive?: boolean },
): Promise<CategoryWrite> {
  const label = body.label != null ? String(body.label).trim() : "";
  if (id.startsWith("system:")) {
    const value = id.slice("system:".length);
    const builtIn = BUILT_IN_CATEGORIES.find((b) => b.value === value);
    if (!builtIn) return { ok: false, status: 404, error: "Category not found" };
    const nextLabel = label || builtIn.label;
    if (!nextLabel) return { ok: false, status: 400, error: "Category name is required" };
    const all = await listPlatformCategories();
    const existingOverride = all.find((row) => String(row.value || "").toLowerCase() === value.toLowerCase());
    const now = nowIso();
    const next: ExpenseHubCategory = existingOverride
      ? {
          ...existingOverride,
          label: nextLabel,
          notes: body.notes !== undefined ? String(body.notes).trim() || undefined : existingOverride.notes,
          isActive: body.isActive !== undefined ? Boolean(body.isActive) : existingOverride.isActive !== false,
          updatedAt: now,
        }
      : {
          id: crypto.randomUUID(),
          value: builtIn.value,
          label: nextLabel,
          notes: body.notes !== undefined ? String(body.notes).trim() || undefined : undefined,
          isSystem: false,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        };
    await kv.set(`${CATEGORY_PREFIX}${next.id}`, next);
    return { ok: true, data: next };
  }
  const existing = (await kv.get(`${CATEGORY_PREFIX}${id}`)) as ExpenseHubCategory | null;
  if (!existing) return { ok: false, status: 404, error: "Category not found" };
  const nextLabel = label || existing.label;
  if (!nextLabel) return { ok: false, status: 400, error: "Category name is required" };
  const next: ExpenseHubCategory = {
    ...existing,
    label: nextLabel,
    notes: body.notes !== undefined ? String(body.notes).trim() || undefined : existing.notes,
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive !== false,
    updatedAt: nowIso(),
  };
  await kv.set(`${CATEGORY_PREFIX}${id}`, next);
  return { ok: true, data: next };
}

export async function retirePlatformCategory(id: string): Promise<CategoryWrite> {
  if (id.startsWith("system:")) {
    const value = id.slice("system:".length);
    const builtIn = BUILT_IN_CATEGORIES.find((b) => b.value === value);
    if (!builtIn) return { ok: false, status: 404, error: "Category not found" };
    const all = await listPlatformCategories();
    const existingOverride = all.find((row) => String(row.value || "").toLowerCase() === value.toLowerCase());
    const now = nowIso();
    const next: ExpenseHubCategory = existingOverride
      ? { ...existingOverride, isActive: false, updatedAt: now }
      : {
          id: crypto.randomUUID(),
          value: builtIn.value,
          label: builtIn.label,
          isSystem: false,
          isActive: false,
          createdAt: now,
          updatedAt: now,
        };
    await kv.set(`${CATEGORY_PREFIX}${next.id}`, next);
    return { ok: true, data: next };
  }
  const existing = (await kv.get(`${CATEGORY_PREFIX}${id}`)) as ExpenseHubCategory | null;
  if (!existing) return { ok: false, status: 404, error: "Category not found" };
  const next: ExpenseHubCategory = { ...existing, isActive: false, updatedAt: nowIso() };
  await kv.set(`${CATEGORY_PREFIX}${id}`, next);
  return { ok: true, data: next };
}

type VerifyFn = (
  c: Context,
) => Promise<{ userId: string; email: string; name: string } | Response>;

export function registerPlatformVendorRoutes(app: Hono, verifySuperadmin: VerifyFn) {
  // ── Super Admin: categories ────────────────────────────────────────────
  app.get(ADMIN_CAT, async (c: Context) => {
    const auth = await verifySuperadmin(c);
    if (auth instanceof Response) return auth;
    const items = await mergeCategoryCatalog();
    return c.json({ items });
  });

  app.post(ADMIN_CAT, async (c: Context) => {
    const auth = await verifySuperadmin(c);
    if (auth instanceof Response) return auth;
    return c.json({ error: "Save categories from the Dominion catalog" }, 410);
  });

  app.put(`${ADMIN_CAT}/:id`, async (c: Context) => {
    const auth = await verifySuperadmin(c);
    if (auth instanceof Response) return auth;
    return c.json({ error: "Save categories from the Dominion catalog" }, 410);
  });

  app.delete(`${ADMIN_CAT}/:id`, async (c: Context) => {
    const auth = await verifySuperadmin(c);
    if (auth instanceof Response) return auth;
    return c.json({ error: "Save categories from the Dominion catalog" }, 410);
  });
}
