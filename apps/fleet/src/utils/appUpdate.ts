/**
 * "A new version is ready" for the installed app (same rules as Roam Driver's). The store itself says when a newer
 * version is out, so nothing has to be done at release time. Fleet Admin > Settings > App version only adds which
 * versions must update, and what's new.
 */
import { Capacitor } from '@capacitor/core';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { API_ENDPOINTS } from '../services/apiConfig';

/** From GET /platform-status?segment=fleet. */
export interface UpdateRules {
  minBuild: number | null;
  whatsNew: string[];
  whatsNewBuild: number | null;
}
export interface StoreInfo {
  android: boolean;
  /** This phone's build. */
  build: number;
  /** 2 = a newer version is in the store, 3 = an update was started and not finished. */
  availability: number;
}
export interface UpdateOffer {
  must: boolean;
  whatsNew: string[];
}

/** null = nothing to offer. Nobody is ever stopped unless the store really has something newer for them. */
export function decideUpdate(store: StoreInfo, rules: UpdateRules | null): UpdateOffer | null {
  if (store.availability !== 2 && store.availability !== 3) return null;
  // The numbers in the settings are Android's; an iPhone's builds are counted on their own.
  const older = (than: number | null | undefined) => store.android && store.build > 0 && than != null && store.build < than;
  return { must: older(rules?.minBuild), whatsNew: older(rules?.whatsNewBuild) ? rules!.whatsNew.slice(0, 3) : [] };
}

async function readRules(): Promise<UpdateRules | null> {
  try {
    const res = await fetch(`${API_ENDPOINTS.fleetCore}/platform-status?segment=fleet`, { headers: supabaseAnonFunctionHeaders() });
    const rules = res.ok ? (await res.json())?.appUpdate : null;
    return rules && Array.isArray(rules.whatsNew) ? rules : null;
  } catch {
    return null;
  }
}

/**
 * Roam Fleet's number in Apple's App Store (App Store Connect > App Information > Apple ID). An iPhone can only
 * open the store page with it, so iPhones are not asked until it is filled in.
 */
const APPLE_ID = '';

/** null on the website, when the store has nothing newer, or when it can't be asked. */
export async function checkForUpdate(): Promise<UpdateOffer | null> {
  if (!Capacitor.isNativePlatform() || (Capacitor.getPlatform() === 'ios' && !APPLE_ID)) return null;
  try {
    const { AppUpdate } = await import('@capawesome/capacitor-app-update');
    const info = await AppUpdate.getAppUpdateInfo();
    const store: StoreInfo = {
      android: Capacitor.getPlatform() === 'android',
      build: Number(info.currentVersionCode) || 0,
      availability: info.updateAvailability,
    };
    return decideUpdate(store, null) ? decideUpdate(store, await readRules()) : null;
  } catch {
    return null;
  }
}

/** Android: Google Play updates over the app and opens it again. Anything else: the app's store page. */
export async function startUpdate(): Promise<void> {
  const { AppUpdate } = await import('@capawesome/capacitor-app-update');
  if (Capacitor.getPlatform() === 'android') {
    try {
      const info = await AppUpdate.getAppUpdateInfo();
      if (info.immediateUpdateAllowed) {
        const { code } = await AppUpdate.performImmediateUpdate();
        // 0 = accepted, 1 = they said no in Google's own window.
        if (code === 0 || code === 1) return;
      }
    } catch {
      /* the store page still works */
    }
  }
  await AppUpdate.openAppStore({ appId: APPLE_ID });
}

const LATER = 'roam_fleet_update_later';
const today = (now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Jamaica' }).format(now);
/** "Later" lasts until the next day. */
export function saidLater(now = Date.now()): boolean {
  try {
    return localStorage.getItem(LATER) === today(now);
  } catch {
    return false;
  }
}
export function sayLater(now = Date.now()) {
  try {
    localStorage.setItem(LATER, today(now));
  } catch {
    /* asked again next time */
  }
}
