/** Shape of GET fleet-fuel /fuel/card-account (one company's Roam gas cards). */
export type FleetCardAccount = {
  hasRoamCards: boolean;
  /** The day counting starts. */
  openedOn: string | null;
  cardPrice: number;
  balance: number;
  /** Less left than was used in the last 7 days. */
  low: boolean;
  /** When the numbers last came in from the card company. */
  updatedAt: string | null;
  spent: { today: number; todayFills: number; week: number; weekFills: number; month: number; monthFills: number };
  lastTopup: { date: string; amount: number } | null;
  /** Sent by the fleet, not on the account yet: shown, never counted. */
  onTheWay: Array<{ date: string; amount: number }>;
  thisMonth: { month: string; fuel: number; fills: number; litres: number; cardCharges: number; cards: number };
  cards: Array<{
    cardCode: string;
    reg: string;
    today: number;
    week: number;
    thisMonth: { fuel: number; fills: number; litres: number };
    lastUsed: { date: string; station: string } | null;
    /** What the card can still buy, and what stops it: its own limit, the account, or the card is off. Null = not known yet. */
    left: { amount: number; limit: number | null; every: string | null; heldBy: 'card' | 'account' | 'off' } | null;
  }>;
  statements: Array<{
    month: string;
    final: boolean;
    start: number;
    topups: number;
    fuel: number;
    cardCharges: number;
    end: number;
    cards: Array<{ cardCode: string; reg: string; fuel: number; fills: number; litres: number; fee: number }>;
  }>;
  topups: Array<{ date: string; amount: number; reference: string }>;
};

export type FleetCardStat = FleetCardAccount['cards'][number];
