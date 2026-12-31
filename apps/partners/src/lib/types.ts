import type { Place } from './format';
import type { PriceHow, RoundTo } from './prices';
import type { SectionKey, SectionState } from './sections';
export type Role = 'owner' | 'manager' | 'staff';
export type BusinessStatus = 'waiting' | 'approved' | 'suspended' | 'closed';
export type ShopRef = { id: string; name: string; parish: string; status: 'open' | 'closed' };
export type Membership = {
  id: string; name: string; status: BusinessStatus; statusReason: string | null; role: Role; memberId: string;
  sections: Record<string, boolean>; /** Its country's money sign and clock. Missing, like the next, in an answer kept from an older server. */ place?: Place; sectionStates?: Partial<Record<SectionKey, SectionState>>; shops: ShopRef[];
};
export type Me = { id: string; email: string; secondStep: boolean; name: string; roamRole: string | null; businesses: Membership[]; /** The Android app is too old to go on. */ update?: boolean };
export type Condition = 'new' | 'used' | 'rebuilt';
export type PartType = 'genuine' | 'aftermarket';
/** For lists: the shop's main photo, or Roam's own picture of that part. Names, not addresses (`photoUrl`). */
export type Picture = { key: string; example: boolean };
/** `plug`: Roam's check, before customers see it. Counter staff get neither. */
export type Photo = { id: string; key: string; small: string; width: number; height: number; plug?: 'waiting' | 'yes' | 'no'; why?: string | null };
export type Item = {
  id: string; shopId: string; name: string; brand: string | null; partNumber: string | null; condition: Condition; partType: PartType | null;
  price: number; cost?: number | null; shelfSpot: string | null; sku: string; barcode: string | null; lowStockAt: number | null;
  onHand: number; faulty: number; /** For customers: still in the count, not free to sell. */ held: number; linked: boolean; archived: boolean; updatedAt: string; /** None left to sell: how many others in stock go in its place. */ othersFit?: number; part?: CatalogPart | null;
  photo?: Picture | null; /** Only on one part's own answer. */ photos?: Photo[]; /** Not linked, and Roam was asked. Owners and managers only. */ ask?: Ask | null; supplier?: SupplierRef | null; reorder?: boolean; ordered?: { qty: number; at: string } | null;
};
export type AskReason = 'number_not_found' | 'not_a_car_part' | 'wrong_maker';
/** A part Roam was asked to list. */
export type Ask = { itemId: string; shopId: string; name: string; maker: string; partNumber: string; car: string | null; at: string; state: 'waiting' | 'added' | 'no'; reason: AskReason | null; /** The one Roam added. */ part: CatalogPart | null };
export type PriceChange = { id: string; at: string; who: string; how: PriceHow; percent: number | null; amount: number | null; round: RoundTo | null; parts: number; undoes: { id: string; at: string } | null; undone: { id: string; at: string; who: string; parts: number } | null };
export type PriceChangeItem = { itemId: string; name: string; brand: string | null; partNumber: string | null; shopId: string; old: number | null; new: number | null; now: number | null; archived: boolean };
export type PriceChangePage = PriceChange & { items: PriceChangeItem[]; next: number | null; shops: string[] };
export type PastPrice = { id: number; at: string; who: string; old: number | null; new: number | null; source: 'edit' | 'upload' | 'bulk' | 'undo'; changeId: string | null; others: number | null };
export type SupplierRef = { id: string; name: string };
/** Staff only get the id and name. */
export type Supplier = SupplierRef & { phone?: string | null; note?: string | null; parts?: number; lastDelivery?: string | null };
export type ReorderItem = { itemId: string; name: string; brand: string | null; partNumber: string | null; shopId: string; supplierId: string | null; onHand: number; lowStockAt: number | null; state: 'out' | 'low' | 'running_out'; daysLeft: number | null; sold: number; suggest: number; cost: number | null };
export type Reorder = { items: ReorderItem[]; total: number; ordered: number; started: boolean; suppliers: { id: string; name: string; phone: string | null }[] };
export type OrderedItem = { itemId: string; name: string; brand: string | null; shopId: string; supplierId: string | null; supplier: string | null; onHand: number; qty: number; at: string };
export type OrderedPage = { items: OrderedItem[]; next: { afterAt: string; afterId: string } | null };
export type CatalogPart = { id: string; name: string; manufacturer: string; partNumber: string; type?: string; position?: string | null };
export type Car = { id: string; make: string; model: string; yearFrom: number | null; yearTo: number | null; trim: string | null; frame: string | null; engine: string | null; drive: string | null; fuel: string | null };
export type MoveKind = 'received' | 'sold' | 'returned' | 'transfer_out' | 'transfer_in' | 'correction' | 'faulty_out' | 'faulty_fixed' | 'undo';
export type Move = {
  id: string; at: string; kind: MoveKind; bucket: 'for_sale' | 'faulty'; qty: number; price: number | null; cost?: number | null; reason: string | null; note: string | null;
  shopId: string; who: string; item: { id: string; name: string; sku: string; partNumber: string | null }; otherShopId: string | null;
  saleId: string | null; saleParts: number | null; returned: number | null; undoneAt: string | null; undoes: { id: string; kind: MoveKind; at: string } | null; supplier?: SupplierRef | null; countId?: string | null; /** A correction that belongs to a sale made offline: it goes with that sale. */ lateSaleId?: string | null;
};
/** A sale made offline that didn't fit when it arrived. The counts are as they are now. */
export type LateLine = { itemId: string; name: string; brand: string | null; partNumber: string | null; qty: number; price: number; onHand: number; held: number; archived: boolean; /** What recording it adds to the count first. */ missing: number };
export type LateSale = { id: string; shopId: string; shopClosed: boolean; at: string; sentAt: string; who: string; note: string | null; total: number; lines: LateLine[] };
export type Sale = { id: string; at: string; /** Only when it was made offline. */ sentAt?: string | null; who: string; shopId: string; note: string | null; total: number; lines: Move[]; undoBlocked: 'already_undone' | 'has_return' | null };
/** What Roam Plug brought one shop in a week, and what nobody had. */
export type RefusedPhoto = { photoId: string; small: string; why: string | null; /** Neither for the shop front's photo. */ itemId: string | null; name: string | null };
export type Wanted = { key: string; name: string; number: string | null; maker: string | null; make: string | null; model: string | null; count: number; have: boolean };
export type PlugResults = { shopId: string; plug: ShopPlug; /** Its page in Roam Plug, only while customers can open it. */ place: string | null; open: boolean; from: string; to: string; counts: Record<'look' | 'call' | 'whatsapp' | 'directions', number>; waiting: number; refused: RefusedPhoto[]; wanted: Wanted[]; /** How this week's asks to hold went. */ asks?: { asked: number; yes: number; missed: number } };
export type Hours = Record<string, [string, string] | null>;
/** On Roam Plug. `shownAs`: what customers still see while a change waits. */
export type ShopPlug = { on: boolean; /** Can customers ask to hold a part. `offAt`: it turned itself off after 3 without an answer. `hours`: false when the shop has none, so nobody can ask. */ asks?: { on: boolean; offAt: string | null; hours: boolean }; whatsapp: string | null; state: 'showing' | 'waiting' | 'no' | 'no_pin' | 'off' | 'paused'; why: string | null; shownAs: string | null };
export type Shop = ShopRef & { plug?: ShopPlug; /** The shop front's photo. */ front?: Photo | null; address: string; phone: string; hours: Hours; lat: number | null; lng: number | null; items?: number };
export type Business = { id: string; name: string; phone: string; email: string; parish: string; status: BusinessStatus; statusReason: string | null; people: { userId: string; name: string }[] };
export type Member = { id: string; name: string; email: string; role: Role; isMe: boolean };
export type Invite = { id: string; email: string; role: Role; expiresAt: string; expired: boolean; sentAt: string | null };
export type Upload = { id: string; shopId: string; fileName: string; status: string; who: string; at: string; loadedAt: string | null; total: number; loaded: number; skipped: number };
export type UploadRow = { rowNo: number; result: 'new' | 'updated' | 'skipped'; problem: string | null; raw: Record<string, string>; data: Record<string, unknown> | null; itemId: string | null; part: CatalogPart | null };
export type SalesTotals = { sales: number; profit: number | null; parts: number; saleCount: number; returnedParts: number; returnedMoney: number; noCostParts: number; noCostMoney: number };
export type SalesBar = { from: string; to: string; sales: number };
export type BestSeller = { itemId: string; name: string; brand: string | null; shopId: string; parts: number; sales: number; profit: number | null; archived: boolean };
export type SalesReport = { totals: SalesTotals; before: SalesTotals | null; bars: SalesBar[]; bestByMoney: BestSeller[]; bestByCount: BestSeller[]; noCostItems: { itemId: string; name: string }[] };
export type Unsold = { itemId: string; name: string; brand: string | null; shopId: string; onHand: number; tiedUp: number | null; lastSoldAt: string | null };
export type NotSelling = { items: Unsold[]; next: { afterKey: string; afterId: string } | null; totals: { items: number; tiedUp: number | null; noCostItems: number }; inStock: boolean };
export type Counts = { itemId: string; onHand: number; faulty: number; held: number };
/** Kept aside for a customer. One that ran out is here for a day more. */
export type Hold = { id: string; itemId: string; name: string; photo?: Picture | null; brand: string | null; partNumber: string | null; shopId: string; qty: number; price: number | null; customer: string; phone: string | null; until: string; ranOut: boolean; at: string; who: string; /** The part's own counts now. */ onHand: number; held: number; /** From a customer on Roam Plug: they're told when it changes or is let go. */ asked?: boolean };
/** A customer on Roam Plug asking for a hold. It ends by itself at `answerBy`. */
export type HoldAsk = { id: string; itemId: string; name: string; photo?: Picture | null; brand: string | null; partNumber: string | null; shopId: string; qty: number; /** When they asked, and now. */ price: number | null; priceNow: number | null; customer: string; phone: string; day: string; tomorrow: boolean; answerBy: string; at: string; free: number };
export type RunningCount = { id: string; startedAt: string; startedBy: string; parts: number; counted: number };
/** `different` only for owners and managers. */
export type EarlierCount = { id: string; status: 'finished' | 'thrown_away'; startedAt: string; startedBy: string; endedAt: string; endedBy: string; counted: number; different?: number };
export type CountsPage = { running: RunningCount | null; counts: EarlierCount[]; next: { afterAt: string; afterId: string } | null };
export type Shelf = { shelf: string | null; parts: number; counted: number };
export type StockCount = { id: string; shopId: string; status: 'counting' | 'finished' | 'thrown_away'; startedAt: string; startedBy: string; endedAt: string | null; endedBy: string | null; parts?: number; counted?: number; shelves?: Shelf[] };
export type CountPart = { itemId: string; name: string; photo?: Picture | null; brand: string | null; partNumber: string | null; faulty: number; held: number; shelf: string | null; qty: number | null; by: string | null; at: string | null };
export type CountParts = { status: StockCount['status']; items: CountPart[]; parts: number; left: number; next: number | null };
export type CheckShow = 'different' | 'again' | 'notCounted';
export type CheckRow = { itemId: string; name: string; brand: string | null; partNumber: string | null; had: number; qty: number; diff: number; willBe: number | null; since: Partial<Record<MoveKind, number>> | null; cost: number | null; big: boolean; undoneAt: string | null; shelf?: string | null };
type Sum = { parts: number; cost: number; noCost: number };
export type CountCheck = { id: string; shopId: string; status: 'counting' | 'finished'; startedAt: string; startedBy: string; endedAt: string | null; endedBy: string | null; same: number; different: number; again: number; counted: number; notCounted: number; missing: Sum; extra: Sum; asOf: string; items: CheckRow[]; next: number | null };
