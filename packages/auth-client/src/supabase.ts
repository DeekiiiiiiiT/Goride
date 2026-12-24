import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { projectId, publicAnonKey, supabaseUrl } from '@roam/api-client';
import { isNativeCapacitorPlatform } from '@roam/types';
import { shouldMainClientDetectSessionInUrl } from './detectSessionInUrl';

const roamFetch: typeof fetch = (url, options) => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), 15000);

  return fetch(url, { ...options, signal: controller.signal }).finally(() =>
    clearTimeout(id),
  );
};

type RoamAuthOptions = NonNullable<Parameters<typeof createClient>[2]>['auth'];

/** Shared factory — apps may pass custom `storage` (e.g. partner remember-me). */
export function createRoamAuthClient(
  storageKey: string,
  authOverrides?: Omit<RoamAuthOptions, 'storageKey'>,
): SupabaseClient {
  return createClient(supabaseUrl, publicAnonKey, {
    auth: {
      storageKey,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: shouldMainClientDetectSessionInUrl(),
      ...authOverrides,
    },
    global: { fetch: roamFetch },
  });
}

/**
 * Driver consumer app (`/`). Isolated from admin so signing in as a driver
 * does not replace the admin session on the same host (e.g. localhost:3002).
 *
 * In the phone app the sign-in comes back through a link another app could also claim, so it carries
 * a one-time code (PKCE), never the session. The website keeps its old way.
 */
export const supabaseDriverApp = createRoamAuthClient(`sb-${projectId}-auth-driver`, {
  flowType: isNativeCapacitorPlatform() ? 'pkce' : 'implicit',
});

/**
 * Driver admin portal (`/admin`). Isolated from the driver app session.
 */
export const supabaseDriverAdmin = createRoamAuthClient(`sb-${projectId}-auth-admin`);

/**
 * Roam Haul consumer app (`/`). Isolated from haul admin and other Roam apps.
 */
export const supabaseHaulApp = createRoamAuthClient(`sb-${projectId}-auth-haul`);

/**
 * Roam Haul admin portal (`/admin`).
 */
export const supabaseHaulAdmin = createRoamAuthClient(`sb-${projectId}-auth-haul-admin`);

/**
 * Roam Rush Courier app. Isolated from other Roam consumer sessions.
 */
export const supabaseCourierApp = createRoamAuthClient(`sb-${projectId}-auth-courier`);

/**
 * Roam Rush Courier admin portal (`/admin`). Isolated from the courier app session.
 */
export const supabaseCourierAdmin = createRoamAuthClient(`sb-${projectId}-auth-courier-admin`);

/**
 * Roam Rides admin portal (`/admin`). Isolated from driver consumer session.
 */
export const supabaseRidesAdmin = createRoamAuthClient(`sb-${projectId}-auth-rides-admin`);

/**
 * Roam Rush admin portal (`/admin`). Isolated from consumer sessions.
 */
export const supabaseDashAdmin = createRoamAuthClient(`sb-${projectId}-auth-dash-admin`);

/**
 * Roam Rush customer app (`/`). Isolated from driver/courier sessions on the same host.
 */
export const supabaseDashCustomer = createRoamAuthClient(`sb-${projectId}-auth-dash-customer`);

/**
 * Roam Rush merchant partner app (`/`). Isolated from admin and driver sessions.
 */
export const supabaseDashPartner = createRoamAuthClient(`sb-${projectId}-auth-dash-partner`);

/**
 * Roam Rush Command (in-store ops) app. Isolated from partner dash session.
 */
export const supabaseDashCommand = createRoamAuthClient(`sb-${projectId}-auth-dash-command`);

/**
 * Roam Fleet product admin portal (`/admin`).
 */
export const supabaseFleetAdmin = createRoamAuthClient(`sb-${projectId}-auth-fleet-admin`);

/**
 * Roam Enterprise tenant back-office (`/app`). Isolated from product-admin session.
 */
export const supabaseEnterpriseApp = createRoamAuthClient(`sb-${projectId}-auth-enterprise`);

/**
 * Roam Enterprise product admin portal (`/admin`).
 */
export const supabaseEnterpriseAdmin = createRoamAuthClient(
  `sb-${projectId}-auth-enterprise-admin`,
);

/** Roam Plug. Isolated from Fleet, driver, and Dominion sessions. */
export const supabasePlugApp = createRoamAuthClient(`sb-${projectId}-auth-plug`);

/** Default export for packages that expect a single client (driver app surface). */
export const supabase = supabaseDriverApp;
