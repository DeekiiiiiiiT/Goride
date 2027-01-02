/** "Your car is ready", or "take a clearer photo", once for each answer. Used right after Dominion answers, and each morning for any that didn't go out. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Turn } from "./morning_turn.ts";
import type { Tell } from "./my_vehicle.ts";

type Ready = { waiting: string; user_id: string; vehicle_id: string; name: string; why: string };

export async function tellCarsReady(sb: SupabaseClient, tell: Tell, turn?: Turn): Promise<{ told: number; failed: number }> {
  const db = sb.schema("explorer");
  const everyone = async () => { const { data, error } = await db.rpc("cars_ready"); if (error) throw error; return (data || []) as Ready[]; };
  let told = 0, failed = 0;
  for await (const r of turn ? turn.people<Ready>("ready") : await everyone()) {
    try {
      // They added the car and are waiting for this, so the switch for service alerts doesn't stop it.
      if (r.why === "clearer") await tell(sb, r.user_id, "Take a clearer photo", "We couldn't read the ID label on your car.", { kind: "service", link: "/garage", asked: true, once: `label-clearer:${r.waiting}` });
      else await tell(sb, r.user_id, "Your car is ready", `Your ${r.name} is set up. See its service plan.`, { kind: "service", link: "/garage/plan", asked: true, once: `car-ready:${r.waiting}` });
      const { error: markError } = await db.from("waiting_vehicle").update({ told_at: new Date().toISOString() }).eq("id", r.waiting);
      if (markError) throw markError;
      told += 1;
    } catch (err) { console.error("[car ready]", (err as { message?: string })?.message || "failed"); failed += 1; }
  }
  return { told, failed };
}
