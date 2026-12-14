/**
 * Shared payout status chrome — exhaustive Record so missing union members fail tsc.
 * Exported for vitest coverage of Object.keys (R4-1 / R6).
 */
import React from 'react';
import { CheckCircle, Clock, Wallet } from 'lucide-react';
import type { PayoutStatus } from '../../types/driverPayoutPeriod';

export const payoutStatusConfig: Record<
  PayoutStatus,
  {
    icon: React.ReactNode;
    color: string;
    bg: string;
    description: string;
    /** Roam chip tone (rfd-chip-<tone>) for the new-look sheets. */
    tone: 'good' | 'warn' | 'bad' | 'info' | 'neutral';
  }
> = {
  Finalized: {
    tone: 'good',
    icon: <CheckCircle className="h-4 w-4" />,
    color: 'text-emerald-700',
    bg: 'bg-emerald-50',
    description: 'Fuel confirmed and cash cleared — week is closed',
  },
  'Awaiting Cash': {
    tone: 'info',
    icon: <Wallet className="h-4 w-4" />,
    color: 'text-blue-700',
    bg: 'bg-blue-50',
    description: 'Fuel confirmed — cash still needs to be settled',
  },
  'Awaiting Tolls': {
    tone: 'warn',
    icon: <Clock className="h-4 w-4" />,
    color: 'text-orange-800',
    bg: 'bg-orange-50',
    description: 'Fuel locked — toll reconciliation still open for this week',
  },
  Pending: {
    tone: 'warn',
    icon: <Clock className="h-4 w-4" />,
    color: 'text-amber-700',
    bg: 'bg-amber-50',
    description: 'Fuel report not finalized — numbers may be estimates',
  },
};
