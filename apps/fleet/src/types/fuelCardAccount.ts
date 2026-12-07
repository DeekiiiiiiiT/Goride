/** Shape of GET fleet-fuel /fuel/card-account (one company's Roam gas cards). */
export type FleetCardAccount = {
  hasRoamCards: boolean;
  cardPrice: number;
  balance: number;
  prepaid: number;
  lastTopup: { date: string; amount: number } | null;
  thisMonth: { month: string; fuel: number; fills: number; litres: number; cardCharges: number; cards: number };
  cards: Array<{
    cardCode: string;
    reg: string;
    thisMonth: { fuel: number; fills: number; litres: number };
    lastUsed: { date: string; station: string } | null;
  }>;
  statements: Array<{
    month: string;
    final: boolean;
    start: number;
    topups: number;
    fuel: number;
    cardCharges: number;
    end: number;
    cards: Array<{ cardCode: string; reg: string; fuel: number; fills: number; litres: number }>;
  }>;
  topups: Array<{ date: string; amount: number; method: string; reference: string }>;
};

export type FleetCardStat = FleetCardAccount['cards'][number];
