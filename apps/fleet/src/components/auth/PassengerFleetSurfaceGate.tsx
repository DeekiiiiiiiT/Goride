// Stitch: Roam Fleet sign-in flow — screen 20 (This is a rider account)
import React from 'react';
import type { User } from '@supabase/supabase-js';
import { ArrowUpRight, Car, Truck, UserRound } from 'lucide-react';
import { userMetadataSurface } from '@roam/auth-client';
import { AuthCardShell, PrimaryButton, SecondaryButton, StatusIcon } from './fleet-auth/AuthKit';
import { IS_ENTERPRISE_PRODUCT } from '../../config/productLine';

const RIDES_PUBLIC = 'https://roam-s.co/login';
const HAUL_PUBLIC = 'https://roamhaul.co';

type Props = {
  user: User;
  onSignOut: () => Promise<void>;
};

export function PassengerFleetSurfaceGate({ user, onSignOut }: Props) {
  const isHauler = userMetadataSurface(user) === 'hauler';
  const appName = isHauler ? 'Roam Haul' : 'Roam Rides';

  return (
    <AuthCardShell showTopBar>
      <StatusIcon tone="indigo">
        <span className="relative">
          {isHauler ? <Truck className="h-6 w-6" aria-hidden /> : <UserRound className="h-6 w-6" aria-hidden />}
          {!isHauler ? (
            <Car className="absolute -bottom-2 -right-3 h-4 w-4 rounded bg-[#eef2ff] dark:bg-[#1e1b4b]" aria-hidden />
          ) : null}
        </span>
      </StatusIcon>
      <h1 className="text-[24px] font-semibold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
        {isHauler ? 'This is a hauler account' : 'This is a rider account'}
      </h1>
      <p className="mt-3 text-[15px] leading-relaxed text-[#475569] dark:text-[#a1a1aa]">
        You signed in with a {appName} account. {IS_ENTERPRISE_PRODUCT ? 'Roam Enterprise' : 'Roam Fleet'} is for fleet owners and their office staff.
      </p>
      <div className="mt-8 space-y-3">
        <PrimaryButton type="button" onClick={() => { window.location.href = isHauler ? HAUL_PUBLIC : RIDES_PUBLIC; }}>
          Open {appName}
          <ArrowUpRight className="h-4 w-4" aria-hidden />
        </PrimaryButton>
        {!isHauler ? (
          <SecondaryButton type="button" onClick={() => { window.location.href = HAUL_PUBLIC; }}>
            Open Roam Haul
          </SecondaryButton>
        ) : null}
        <SecondaryButton type="button" onClick={() => void onSignOut()}>
          Sign out
        </SecondaryButton>
      </div>
      <p className="mt-6 text-center text-[13px] text-[#64748b] dark:text-[#a1a1aa]">
        Own a fleet? Sign out, then choose Create your fleet.
      </p>
    </AuthCardShell>
  );
}
