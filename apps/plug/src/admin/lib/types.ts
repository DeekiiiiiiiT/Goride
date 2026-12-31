export type Access = 'owner' | 'support' | 'viewer';
export type Me = { id: string; email: string; secondStep: boolean; name: string; access: Access | null };
export type BusinessStatus = 'waiting' | 'approved' | 'suspended' | 'closed';
export type Condition = 'new' | 'used' | 'rebuilt';
export type PartType = 'genuine' | 'aftermarket';
export type Hours = Record<string, [string, string] | null>;
export type ShopPlug = { on: boolean; asks?: { on: boolean; offAt: string | null; hours: boolean }; whatsapp: string | null; state: 'showing' | 'waiting' | 'no' | 'no_pin' | 'off' | 'paused'; why: string | null; shownAs: string | null };
export type CatalogPart = { id: string; name: string; manufacturer: string; partNumber: string; type?: string; position?: string | null };
export type Car = { id: string; make: string; model: string; yearFrom: number | null; yearTo: number | null; trim: string | null; frame: string | null; engine: string | null; drive: string | null; fuel: string | null };
/** Closed businesses: when everything of theirs goes, or went. */
export type Cleanup = { deletesOn: string | null; deleting: boolean; stuck: boolean; deletedAt: string | null };
/** checking: they asked and Roam hasn't answered. on: approved. */
export type SectionKey = 'auto_parts' | 'mechanics';
export type SectionState = { state: 'off' | 'checking' | 'no' | 'on'; why: string | null };
export type GarageStep = { key: 'business' | 'map' | 'hours' | 'phone' | 'photo' | 'mechanics' | 'services' | 'orders'; state: 'done' | 'waiting' | 'no' | 'todo'; why: string | null };
export type Biz = { id: string; name: string; parish: string; status: BusinessStatus; signedUpAt: string; shops: number; items: number; cleanup?: Cleanup | null; sections?: Record<string, boolean>; sectionStates?: Record<SectionKey, SectionState> };
export type BizShop = { id: string; name: string; address: string | null; parish: string; phone: string | null; hours: Hours | null; lat: number | null; lng: number | null; status: string; plug?: ShopPlug; /** What's left before a garage's first order. */ garage?: GarageStep[] | null; /** A garage's services and prices. */ work?: GarageWork | null };
export type GarageWork = { problems: boolean; fee: number | null; feeOff: boolean; carsAnHour: number; services: { service: string; name: string; mode: 'set' | 'look'; car: number | null; suv: number | null; pickup: number | null; parts: 'included' | 'bring' | 'none' | null; note: string | null }[] };
export type BizFull = { id: string; name: string; phone: string | null; email: string | null; parish: string; status: BusinessStatus; statusReason: string | null; signedUpAt: string; approvedAt: string | null; closedAt: string | null; staff: number; sections: Record<string, boolean>; sectionStates: Record<SectionKey, SectionState>; shops: BizShop[]; stock: { items: number; low: number; out: number; notLinked: number; faulty: number }; cleanup?: Cleanup | null };
export type Act = { id: string; at: string; who: string; action: string; reason: string | null; section?: SectionKey | null; businessId: string | null; business: string | null; item: string | null; part: string | null; target: string | null };
