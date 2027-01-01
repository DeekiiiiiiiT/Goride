import { BusinessType } from '@roam/types';

/**
 * Canonical business-type defs for Fleet + Enterprise.
 * All apps/admin-core/edge lists must derive from here (or the Deno mirror).
 */

export const BUSINESS_TYPE_KEYS = [
  'rideshare',
  'delivery',
  'taxi',
  'trucking',
  'shipping',
  'freight_forwarding',
  'warehouse',
  'rental',
] as const satisfies readonly BusinessType[];

export const BUSINESS_TYPES = [
  {
    key: 'rideshare' as BusinessType,
    label: 'Rideshare',
    description: 'Uber, Lyft-style ride services',
    icon: 'Car',
  },
  {
    key: 'delivery' as BusinessType,
    label: 'Delivery / Courier',
    description: 'Package delivery, document courier, last-mile',
    icon: 'Package',
  },
  {
    key: 'taxi' as BusinessType,
    label: 'Taxi / Cab',
    description: 'Traditional taxi and dispatch services',
    icon: 'Navigation',
  },
  {
    key: 'trucking' as BusinessType,
    label: 'Trucking / Haulage',
    description: 'Long-haul freight, cargo transport',
    icon: 'Truck',
  },
  {
    key: 'shipping' as BusinessType,
    label: 'Shipping / Logistics',
    description: 'Maritime, port logistics, container transport',
    icon: 'Ship',
  },
  {
    key: 'freight_forwarding' as BusinessType,
    label: 'Freight Forwarding (Courier)',
    description: 'Mailbox courier / JA freight — customer-facing ops',
    icon: 'Boxes',
  },
  {
    key: 'warehouse' as BusinessType,
    label: 'Freight Forwarder',
    description:
      'Freight Forwarder product — US/origin receive floor that connects to Courier companies',
    icon: 'Package',
  },
  {
    key: 'rental' as BusinessType,
    label: 'Car rental',
    description: 'Cars rented to the public by the day, week or month',
    icon: 'KeyRound',
  },
] as const;

/** Business types shown/toggleable on the Enterprise product line (self-serve). */
export const ENTERPRISE_BUSINESS_TYPES: BusinessType[] = [
  'freight_forwarding',
  'trucking',
  'shipping',
  'delivery',
];

/**
 * Enterprise verticals provisioned by invite / Dominion only (not open signup).
 * Freight Forwarder is sold later; until then only invited partner orgs.
 */
export const INVITATION_ONLY_ENTERPRISE_BUSINESS_TYPES: BusinessType[] = [
  'warehouse',
];

/** Full Enterprise catalog including invitation-only verticals (Dominion). */
export const ENTERPRISE_ALL_BUSINESS_TYPES: BusinessType[] = [
  ...ENTERPRISE_BUSINESS_TYPES,
  ...INVITATION_ONLY_ENTERPRISE_BUSINESS_TYPES,
];

/** Business types excluded from Enterprise Dominion toggles. */
export const ENTERPRISE_EXCLUDED_BUSINESS_TYPES: BusinessType[] = [
  'rideshare',
  'taxi',
  'rental',
];

export const DEFAULT_BUSINESS_TYPE: BusinessType = 'rideshare';

export const DEFAULT_ENTERPRISE_BUSINESS_TYPE: BusinessType = 'freight_forwarding';

export function isValidBusinessType(value: unknown): value is BusinessType {
  return (
    typeof value === 'string' &&
    (BUSINESS_TYPE_KEYS as readonly string[]).includes(value)
  );
}

export function businessTypesForSegment(
  segment: 'fleet' | 'enterprise',
  opts?: { includeInvitationOnly?: boolean },
): typeof BUSINESS_TYPES[number][] {
  if (segment === 'enterprise') {
    const allowed = opts?.includeInvitationOnly
      ? ENTERPRISE_ALL_BUSINESS_TYPES
      : ENTERPRISE_BUSINESS_TYPES;
    return BUSINESS_TYPES.filter((bt) => allowed.includes(bt.key));
  }
  return [...BUSINESS_TYPES];
}

export function isInvitationOnlyEnterpriseBusinessType(
  value: unknown,
): boolean {
  return (
    typeof value === 'string' &&
    (INVITATION_ONLY_ENTERPRISE_BUSINESS_TYPES as readonly string[]).includes(
      value,
    )
  );
}

// ---------------------------------------------------------------------------
// Sidebar Visibility Rules (Fleet admin shell)
// ---------------------------------------------------------------------------

export const SIDEBAR_VISIBILITY: Record<string, BusinessType[]> = {
  dashboard: [
    'rideshare',
    'rental',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
    'warehouse',
  ],
  imports: [
    'rideshare',
    'rental',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
  ],
  drivers: [
    'rideshare',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
  ],
  vehicles: [
    'rideshare',
    'rental',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
  ],
  fleet: [
    'rideshare',
    'rental',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
  ],
  'fuel-management': [
    'rideshare',
    'rental',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
  ],
  trips: [
    'rideshare',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
  ],
  reports: [
    'rideshare',
    'rental',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
  ],
  settings: [
    'rideshare',
    'rental',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
    'warehouse',
  ],
  'earnings-policy': ['rideshare', 'delivery'],
  'tier-config': ['rideshare'],
  performance: ['rideshare', 'taxi', 'delivery'],
  'toll-management': [
    'rideshare',
    'rental',
    'delivery',
    'taxi',
    'trucking',
    'shipping',
    'freight_forwarding',
  ],
  shipments: ['freight_forwarding', 'trucking', 'shipping'],
  carriers: ['freight_forwarding', 'trucking', 'shipping'],
  clients: ['freight_forwarding', 'trucking', 'shipping', 'delivery'],
  'rate-cards': ['freight_forwarding', 'trucking', 'shipping'],
  claims: ['freight_forwarding', 'trucking', 'shipping'],
};

export function isSidebarItemVisible(
  itemKey: string,
  businessType: BusinessType,
): boolean {
  const allowed = SIDEBAR_VISIBILITY[itemKey];
  if (!allowed) return true;
  return allowed.includes(businessType);
}
