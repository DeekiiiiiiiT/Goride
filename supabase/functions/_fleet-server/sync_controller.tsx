import { Hono } from "npm:hono@4.3.11";
import * as kv from "./kv_store.tsx";
import { fromKvStore } from "./fleet_sql_bridge.ts";
import { requireAuth, requirePermission, requirePlatformStaff, type RbacUser } from "./rbac_middleware.ts";

const syncApp = new Hono();

// Auth gate: every route in this controller requires a valid user JWT (Wave 1B).
syncApp.use("*", requireAuth({ strict: true }));

// State Locking Mechanism: Prevent concurrent audits
syncApp.post("/make-server-37f42386/sync/lock", async (c) => {
    try {
        // Wave 1B: userId derived from JWT, NOT from body (never trust body userId)
        const rbacUser = c.get('rbacUser') as RbacUser;
        const userId = rbacUser.userId;
        const userName = rbacUser.email || 'Unknown';
        const { resourceId, resourceType } = await c.req.json();
        const lockKey = `lock:${resourceType}:${resourceId}`;
        
        // Check if existing lock
        const existingLock = await kv.get(lockKey);
        
        if (existingLock) {
            // Lock exists. Check if expired (locks last 5 minutes)
            const now = Date.now();
            const lockTime = new Date(existingLock.timestamp).getTime();
            if (now - lockTime < 5 * 60 * 1000 && existingLock.userId !== userId) {
                return c.json({ 
                    success: false, 
                    message: "Resource is currently locked", 
                    lockedBy: existingLock.userName 
                }, 409);
            }
        }
        
        // Create/Refresh lock — ownership forced from JWT
        const lockData = {
            resourceId,
            resourceType,
            userId,
            userName,
            timestamp: new Date().toISOString()
        };
        
        await kv.set(lockKey, lockData);
        return c.json({ success: true, lock: lockData });
    } catch (e: any) {
        return c.json({ error: e.message }, 500);
    }
});

syncApp.delete("/make-server-37f42386/sync/lock", async (c) => {
    try {
        // Wave 1B: userId derived from JWT, NOT from body (never trust body userId)
        const rbacUser = c.get('rbacUser') as RbacUser;
        const userId = rbacUser.userId;
        const { resourceId, resourceType } = await c.req.json();
        const lockKey = `lock:${resourceType}:${resourceId}`;
        
        const existingLock = await kv.get(lockKey);
        if (existingLock && existingLock.userId === userId) {
            await kv.del(lockKey);
            return c.json({ success: true });
        }
        
        return c.json({ success: false, message: "Lock not found or owned by another user" });
    } catch (e: any) {
        return c.json({ error: e.message }, 500);
    }
});

// Enterprise User Preferences Persistence
syncApp.get("/make-server-37f42386/sync/preferences", async (c) => {
    try {
        // Wave 1B: userId derived from JWT, NOT from query (never trust query userId)
        const rbacUser = c.get('rbacUser') as RbacUser;
        const userId = rbacUser.userId;
        
        const prefs = await kv.get(`prefs:${userId}`);
        return c.json(prefs || { theme: 'light', sidebarCollapsed: false, dashboardFilters: {} });
    } catch (e: any) {
        return c.json({ error: e.message }, 500);
    }
});

syncApp.post("/make-server-37f42386/sync/preferences", async (c) => {
    try {
        // Wave 1B: userId derived from JWT, NOT from body (never trust body userId)
        const rbacUser = c.get('rbacUser') as RbacUser;
        const userId = rbacUser.userId;
        const { preferences } = await c.req.json();
        await kv.set(`prefs:${userId}`, preferences);
        return c.json({ success: true });
    } catch (e: any) {
        return c.json({ error: e.message }, 500);
    }
});

// Locked records list — Roam staff only. Locks for every company are stored together with the
// person's email, so company users must never read this. Shown in Fleet Admin → Health
// (it used to sit in Settings → Maintenance, which any signed-in user could open).
syncApp.get("/make-server-37f42386/sync/audit-trail", requirePlatformStaff(), async (c) => {
    try {
        // Fetch all active locks to show who is doing what
        const { data: lockData } = await fromKvStore()
            .select("value")
            .like("key", "lock:%");
            
        const activeLocks = (lockData || []).map(d => d.value);
        
        // Simulated sync health metrics
        return c.json({
            activeSessions: activeLocks.length,
            locks: activeLocks,
            lastGlobalSync: new Date().toISOString(),
            integrityStatus: 'Operational',
            latencyMs: Math.floor(Math.random() * 50) + 10
        });
    } catch (e: any) {
        return c.json({ error: e.message }, 500);
    }
});

export default syncApp;
