/**
 * Gas-card programs (plan §5.8): every call to the Dominion server's /admin/fuel/gas-card-programs routes.
 * A program carries its own card fee and a company count only: never a company, driver or card number.
 */
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { supabase } from "../../../utils/supabase/client";

export type ProgramMode = "roam_managed" | "self_serve";
export type ProgramStatus = "active" | "paused";

export type GasCardProgram = {
  id: string;
  code: string;
  name: string;
  mode: ProgramMode;
  status: ProgramStatus;
  card_fee: number | null;
  companies: number;
  updated_at: string | null;
};

export type ProgramInput = {
  id?: string;
  code: string;
  name: string;
  mode: ProgramMode;
  status: ProgramStatus;
  cardFee: number | null;
  reason: string;
};

const BASE = "/admin/fuel/gas-card-programs";

async function token() {
  return (await supabase.auth.getSession()).data.session?.access_token ?? "";
}

async function call<T>(path: string, init: RequestInit | undefined, fallback: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_ENDPOINTS.explorer}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", ...(init?.headers || {}) },
    });
  } catch {
    throw new Error(`${fallback} Check your connection.`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const said = (body as { error?: string }).error;
    if (response.status === 403) throw new Error(said || "Your role can't do this.");
    throw new Error(said || fallback);
  }
  return body as T;
}

export const gasCardKeys = { all: ["gas-card-programs"] as const };

export const useGasCardPrograms = () =>
  useQuery({
    queryKey: gasCardKeys.all,
    queryFn: () => call<{ items: GasCardProgram[] }>(BASE, undefined, "Couldn't load gas-card programs."),
    staleTime: 30_000,
  });

export const saveProgram = (p: ProgramInput) =>
  call<{ program: GasCardProgram }>(BASE, { method: "POST", body: JSON.stringify(p) }, "Couldn't save the program. Nothing was changed.");

export const setProgramStatus = (id: string, status: ProgramStatus, reason: string) =>
  call<{ program: GasCardProgram }>(
    `${BASE}/${encodeURIComponent(id)}/status`,
    { method: "POST", body: JSON.stringify({ status, reason }) },
    "Couldn't change the status. Nothing was changed.",
  );

export const deleteProgram = (id: string, reason: string) =>
  call<{ deleted: true }>(`${BASE}/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify({ reason }) }, "Couldn't delete the program. Nothing was changed.");

// ---- Words -------------------------------------------------------------------------------------

export const MODE_WORD: Record<ProgramMode, string> = { roam_managed: "Roam managed", self_serve: "Self-serve" };
export const STATUS_WORD: Record<ProgramStatus, string> = { active: "Active", paused: "Paused" };
export const companiesWord = (n: number) => `${n} ${n === 1 ? "company" : "companies"}`;
export const feeWord = (n: number | null) =>
  n == null ? "—" : `J$${n.toLocaleString("en-JM", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
