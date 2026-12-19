// Section 07 (Stitch P2 documents_credential_panel): Documents in the Cockpit look. Same data and offline rules (L3).
import React from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';
import { buildProfileDocuments } from './profileDocuments';
import { DriverProfileDocumentsList } from './DriverProfileDocumentsList';
import { SavedCopyNote } from '../offline/SavedCopyNote';
import { useNeedsSignal } from '../offline/NeedsSignal';
import { ArrowLeft } from 'lucide-react';
import { CockpitLoadingRows } from '../cockpit/CockpitState';
import { InfoTip } from '../cockpit/InfoTip';

type Props = {
  onBack: () => void;
};

export function IndependentProfileDocumentsPage({ onBack }: Props) {
  const { user } = useAuth();
  const { driverRecord, loading: driverLoading } = useCurrentDriver();
  const { vehicle, loading: extrasLoading, known, block } = useDriverProfileExtras(driverRecord, user);
  const offline = useNeedsSignal();
  const loading = driverLoading || extrasLoading;
  // Driver offline L3 (G2-09): names, status and dates only, from the saved copies on this phone.
  const documents = buildProfileDocuments(driverRecord, vehicle, { vehicleKnown: known, offline });

  return (
    <div className="flex flex-col gap-4 pb-4">
      <header className="flex min-h-12 items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <h1 className="ck-head text-[28px] font-bold leading-tight ck-text">Documents</h1>
        <InfoTip label="About documents" text="Your fleet keeps these up to date. You'll see a warning 30 days before one runs out." />
      </header>

      {loading ? (
        <div role="status" aria-label="Loading">
          <CockpitLoadingRows rows={5} />
        </div>
      ) : (
        <>
          <SavedCopyNote blocks={[block]} />
          <DriverProfileDocumentsList documents={documents} />
        </>
      )}
    </div>
  );
}
