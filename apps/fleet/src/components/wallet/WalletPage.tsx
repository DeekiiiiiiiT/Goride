import { useEffect, useState } from 'react';
import { initialEarningsPeriod, periodFromUrl, type EarningsPeriodValue } from '../earnings/EarningsPeriodFilter';
import { MoneyHeader, MoneyPageStrip, PillTabs, readParam, writeParams } from '../money/moneyLook';
import { BalancesTab } from './BalancesTab';
import { PaymentMethodsTab } from './PaymentMethodsTab';
import { PayoutTab } from './PayoutTab';
import { PhoneFixed } from '../phone/PhoneFrame';

type DeskTab = 'balances' | 'payment-methods' | 'payout';

const TABS: { id: DeskTab; label: string }[] = [
  { id: 'balances', label: 'Balances' },
  { id: 'payment-methods', label: 'Payment methods' },
  { id: 'payout', label: 'Payout' },
];

function tabFromUrl(): DeskTab {
  const t = readParam('tab');
  return t === 'payment-methods' || t === 'payout' ? t : 'balances';
}

type Props = {
  onNavigate?: (page: string) => void;
  onOpenDriver?: (driverId: string) => void;
};

export function WalletPage({ onNavigate, onOpenDriver }: Props) {
  const [tab, setTab] = useState<DeskTab>(tabFromUrl);
  const [period, setPeriod] = useState<EarningsPeriodValue>(periodFromUrl);

  // Reload, Back and copied links keep the same tab and period.
  useEffect(() => {
    const def = initialEarningsPeriod();
    const isDefault = period.startDate === def.startDate && period.endDate === def.endDate;
    writeParams({
      tab: tab === 'balances' ? null : tab,
      from: tab !== 'balances' || isDefault ? null : period.startDate,
      to: tab !== 'balances' || isDefault ? null : period.endDate,
    });
  }, [tab, period]);

  const subtitle =
    tab === 'balances'
      ? 'Cash drivers are holding, Roam rider debt, and platform bank payouts for the selected period.'
      : tab === 'payment-methods'
        ? 'Cards Roam can use later for debt collection and Roam Cash loads (WiPay).'
        : 'Bank account for future Roam period deposits.';

  const tabs = <PhoneFixed><PillTabs<DeskTab> label="Wallet sections" value={tab} onChange={setTab} items={TABS} className="w-full md:w-auto" /></PhoneFixed>;

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 max-md:gap-0 max-md:pb-2" data-testid="wallet-page">
      <MoneyPageStrip current="wallet" onNavigate={onNavigate} />
      <MoneyHeader title="Wallet" subtitle={subtitle} />

      {tab === 'balances' ? (
        <BalancesTab period={period} onPeriodChange={setPeriod} onNavigate={onNavigate} onOpenDriver={onOpenDriver} tabs={tabs} />
      ) : (
        <>
          {tabs}
          {tab === 'payment-methods' ? <PaymentMethodsTab /> : <PayoutTab />}
        </>
      )}
    </div>
  );
}
