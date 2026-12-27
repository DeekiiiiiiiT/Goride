import { PhoneAlert } from '../phone/PhoneFrame';

/** Conditional IN17 banners only (R3-09) — not the full state catalog. */
export function In17OperationalBanners({
  showError,
  showDiscrepancy,
  showReadOnly,
  errorMessage,
  discrepancyMessage,
}: {
  showError?: boolean;
  showDiscrepancy?: boolean;
  showReadOnly?: boolean;
  errorMessage?: string;
  discrepancyMessage?: string;
}) {
  if (!showError && !showDiscrepancy && !showReadOnly) return null;

  return (
    <>
    {showError ? <PhoneAlert wide="header" id="inventory-error" tone="danger" title="Couldn't load inventory" body={errorMessage ?? 'Connection or server error. Showing last loaded snapshot.'} /> : null}
    {showDiscrepancy ? <PhoneAlert wide="header" id="inventory-ledger" tone="warning" title="Ledger discrepancy detected" body={discrepancyMessage ?? 'Review Movements and run verify before posting.'} /> : null}
    {showReadOnly ? <PhoneAlert wide="bell" id="inventory-readonly" title="Read-only mode" body="You can view stock but not post movements." /> : null}
    </>
  );
}
