/** The owner turns Rental on (docs/plans/fleet-rental.md S13). */
import React, { useState } from 'react';
import { CalendarDays, Camera, KeyRound, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { clearEnterpriseModulesCache } from '../../services/enterpriseModulesClient';
import { turnOnRental } from '../../services/rentalsService';
import { useBusinessConfig } from '../auth/BusinessConfigContext';
import { useFeatureFlags } from '../auth/FeatureFlagContext';
import { btn, Busy, Choices, Note, RSheet } from '../rentals/rentalLook';

const GOOD = [
  { icon: CalendarDays, say: 'Book your cars by the day, week or month' },
  { icon: Camera, say: 'Photos and a signature every time' },
  { icon: Wallet, say: 'Deposits and charges worked out for you' },
];

export function AddRental({ onClose }: { onClose: () => void }) {
  const { refreshConfig } = useBusinessConfig();
  const { refresh } = useFeatureFlags();
  const [gct, setGct] = useState<'yes' | 'no' | null>(null), [busy, setBusy] = useState(false), [fail, setFail] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setFail(null);
    try {
      await turnOnRental(gct === 'yes');
      // The services list is kept for a minute: drop it so the new menus show at once.
      clearEnterpriseModulesCache();
      refresh();
      await refreshConfig();
      toast.success('Rental is on. Offer your first car for rent.');
      onClose();
    } catch (e) {
      setFail(e instanceof Error ? e.message : 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <RSheet title="Add Rental" icon={KeyRound} busy={busy} onClose={onClose} testId="add-rental" footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Not now</button><button type="button" className={btn.primary} disabled={busy || gct !== 'no'} onClick={() => void go()}><Busy on={busy}>Add Rental</Busy></button></>}>
      <ul className="space-y-3 rounded-2xl bg-[#f5f6fe] p-4">{GOOD.map(({ icon: Icon, say }) => <li key={say} className="flex items-center gap-3 text-[15px]"><span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#4338ca]"><Icon className="h-5 w-5" /></span>{say}</li>)}</ul>
      <Choices label="Registered for GCT?" value={gct} onChange={setGct} items={[{ id: 'yes', name: 'Yes' }, { id: 'no', name: 'No' }]} />
      {gct === 'yes' ? <Note role="alert" tone="amber">Bills with GCT aren't ready yet, so Rental can't be added for a company that charges it.</Note> : null}
      {fail ? <Note role="alert" tone="rose">{fail}</Note> : null}
    </RSheet>
  );
}
