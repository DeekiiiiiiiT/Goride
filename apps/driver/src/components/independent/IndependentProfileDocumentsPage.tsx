import React from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';
import { buildProfileDocuments } from './profileDocuments';
import { DriverProfileDocumentsList } from './DriverProfileDocumentsList';
import { SavedCopyNote } from '../offline/SavedCopyNote';
import { useNeedsSignal } from '../offline/NeedsSignal';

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
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#004ac6] transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Back to profile"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Documents</h1>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-[#004ac6]" />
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
