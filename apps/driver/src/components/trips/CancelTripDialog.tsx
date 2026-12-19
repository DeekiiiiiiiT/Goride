import { ReceiptText, Wallet } from 'lucide-react';
import { CockpitConfirm } from '../cockpit/CockpitConfirm';

type CancelTripDialogProps = {
  open: boolean;
  onGoBack: () => void;
  onConfirm: () => void;
};

/** Stitch cancel_current_trip_discard_confirm — only for an open, unsaved manual trip. */
export function CancelTripDialog({ open, onGoBack, onConfirm }: CancelTripDialogProps) {
  return (
    <CockpitConfirm
      open={open}
      title="Cancel this trip?"
      rows={[
        { icon: ReceiptText, label: 'Fare not saved', tone: 'danger' },
        { icon: Wallet, label: 'Fleet Settlement unchanged' },
      ]}
      confirmLabel="Yes, cancel trip"
      keepLabel="Keep trip"
      onConfirm={onConfirm}
      onKeep={onGoBack}
    />
  );
}
