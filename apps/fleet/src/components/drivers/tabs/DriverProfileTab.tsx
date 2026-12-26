/**
 * Driver Profile tab — documents, personal info, notes, compliance verify, audit trail.
 */
import { NoteAssignSelect, useNoteTeam } from '../AddDriverNoteDialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useMemo, useState } from 'react';
import { format, differenceInCalendarDays, isValid } from 'date-fns';
import { CheckCircle2, Clock, ExternalLink, Eye, FileText, Loader2, MapPin, Pencil, Plus } from 'lucide-react';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ui/dialog';
import { toast } from 'sonner';
import { api } from '../../../services/api';
import { useAuth } from '../../auth/AuthContext';
import { StateBox } from '../look/F';
import { UpdateLicenceDialog } from '../UpdateLicenceDialog';
import { DriverLoadError } from '../DriverLoadError';
import { getPlaceDetails, searchAddress, type AddressResult } from '../../../utils/locationService';
import {
  useDriverAudit,
  useDriverCompliance,
  useDriverNotes,
  useInvalidateDriverProfileQueries,
} from '../../../hooks/useDriverProfileQueries';
import { PhoneFixed, PhoneFooter, usePhoneFrame } from '../../phone/PhoneFrame';
import { MoneyPopup, btn } from '../../money/moneyLook';
import { PhoneFacts, PhoneRow, PhoneRowList, PhoneSheetRow } from '../look/PhoneRows';
import { cn } from '../../ui/utils';

/** Lightweight date parse for display — avoids circular import with DriverDetail. */
function parseDisplayDate(dateStr: string | Date | undefined | null): Date | null {
  if (!dateStr) return null;
  if (dateStr instanceof Date) return Number.isNaN(dateStr.getTime()) ? null : dateStr;
  // Date-only "YYYY-MM-DD" is a local calendar day. `new Date('2027-03-30')` is UTC
  // midnight, which shows as Mar 29 in Jamaica — the header showed Mar 30 (B-18).
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr).trim());
  if (ymd) {
    const local = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    return Number.isNaN(local.getTime()) ? null : local;
  }
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? null : d;
}

function daysUntilExpiry(expiryRaw: string | null | undefined): number | null {
  if (!expiryRaw) return null;
  const d = parseDisplayDate(expiryRaw);
  if (!d) return null;
  return differenceInCalendarDays(d, new Date());
}

function expiryCue(days: number | null): { label: string; className: string } | null {
  if (days == null) return null;
  if (days < 0) {
    return {
      label: `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`,
      className: 'bg-rose-50 text-rose-800 border-rose-200',
    };
  }
  if (days === 0) {
    return { label: 'Expires today', className: 'bg-rose-50 text-rose-800 border-rose-200' };
  }
  if (days <= 30) {
    return {
      label: `Renew within ${days} day${days === 1 ? '' : 's'}`,
      className: 'bg-amber-50 text-amber-900 border-amber-200',
    };
  }
  if (days <= 90) {
    return {
      label: `Renewal due in ${days} days`,
      className: 'bg-slate-50 text-slate-700 border-slate-200',
    };
  }
  return null;
}

export type DriverDocument = {
  id: string;
  name: string;
  type: string;
  status: 'Verified' | 'Pending' | 'Expired' | 'Rejected';
  expiryDate: string;
  uploadDate: string;
  url?: string;
  verifiedAt?: string;
  verifiedBy?: string;
};

/** Network-error fallback only — compliance API is the primary document source. */
export function buildDriverDocuments(driver: any): DriverDocument[] {
  if (!driver) return [];
  const docs: DriverDocument[] = [];
  const expiry = String(driver.licenseExpiry || '').slice(0, 10);
  const verifications = (driver.complianceVerifications || {}) as Record<
    string,
    { status?: string; verifiedAt?: string; verifiedBy?: string }
  >;
  const expiryExpired = (() => {
    if (!expiry) return false;
    const d = parseDisplayDate(expiry);
    return !!(d && d < new Date());
  })();

  const resolveStatus = (
    docId: string,
    fallback: DriverDocument['status'],
  ): DriverDocument['status'] => {
    const v = verifications[docId];
    if (v?.status === 'Verified' || v?.status === 'Rejected' || v?.status === 'Pending') {
      if (expiryExpired && (docId === 'license-front' || docId === 'license-back')) return 'Expired';
      return v.status;
    }
    if (expiryExpired && (docId === 'license-front' || docId === 'license-back')) return 'Expired';
    return fallback;
  };

  if (driver.licenseFrontUrl) {
    const id = 'license-front';
    const v = verifications[id];
    docs.push({
      id,
      name: 'Driver License (Front)',
      type: 'License',
      status: resolveStatus(id, 'Pending'),
      expiryDate: expiry || '',
      uploadDate: '',
      url: driver.licenseFrontUrl,
      verifiedAt: v?.verifiedAt,
      verifiedBy: v?.verifiedBy,
    });
  }
  if (driver.licenseBackUrl) {
    const id = 'license-back';
    const v = verifications[id];
    docs.push({
      id,
      name: 'Driver License (Back)',
      type: 'License Back',
      status: resolveStatus(id, 'Pending'),
      expiryDate: expiry || '',
      uploadDate: '',
      url: driver.licenseBackUrl,
      verifiedAt: v?.verifiedAt,
      verifiedBy: v?.verifiedBy,
    });
  }
  if (driver.proofOfAddressUrl || driver.addressDocUrl) {
    const id = 'proof-address';
    const v = verifications[id];
    docs.push({
      id,
      name: `Proof of Address (${driver.proofOfAddressType || 'Document'})`,
      type: 'Address Proof',
      status: resolveStatus(id, 'Pending'),
      expiryDate: '',
      uploadDate: '',
      url: driver.proofOfAddressUrl || driver.addressDocUrl,
      verifiedAt: v?.verifiedAt,
      verifiedBy: v?.verifiedBy,
    });
  }
  return docs;
}

type DriverNote = {
  id: string;
  text: string;
  createdAt: string;
  createdBy: string;
  followUpDate?: string | null;
  assignedTo?: string | null;
};

type AuditEvent = {
  id?: string;
  action?: string;
  actorId?: string;
  reason?: string;
  at?: string;
};

export type DriverProfileTabProps = {
  driverId: string;
  driverName: string;
  driver?: any;
  canEditDrivers: boolean;
  onComplianceChanged?: () => void;
  /** Open Notes sub-tab when set (e.g. "Add note" from header). */
  initialSubTab?: 'documents' | 'personal-info' | 'notes';
};

/** 'you' for the signed-in user, 'a team member' for a bare account id, otherwise the stored name. */
function actorLabel(actorId: string, currentUserId: string | undefined): string {
  if (currentUserId && actorId === currentUserId) return 'you';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actorId)) return 'a team member';
  return actorId;
}

export function DriverProfileTab({
  driverId,
  driverName,
  driver,
  canEditDrivers,
  onComplianceChanged,
  initialSubTab = 'documents',
}: DriverProfileTabProps) {
  const fallbackDocs = useMemo(() => buildDriverDocuments(driver), [driver]);
  const currentUserId = useAuth().user?.id;
  const complianceQuery = useDriverCompliance(driverId, fallbackDocs);
  const notesQuery = useDriverNotes(driverId);
  const auditQuery = useDriverAudit(driverId);
  // Never kept after the page closes: it can hold the full account number.
  const bankQuery = useQuery({
    queryKey: ['driver-bank-account', driverId],
    queryFn: async () => (await api.getDriverBankAccount(driverId)).data,
    enabled: Boolean(driverId),
    staleTime: 0,
    gcTime: 0,
    meta: { persist: false },
  });
  const bank = bankQuery.data;
  const { invalidateCompliance, invalidateNotes, invalidateAudit } =
    useInvalidateDriverProfileQueries();

  const notes = (notesQuery.data || []) as DriverNote[];
  const notesLoading = notesQuery.isLoading || notesQuery.isFetching;
  const auditEvents = (auditQuery.data || []) as AuditEvent[];
  const auditLoading = auditQuery.isLoading || auditQuery.isFetching;
  const localDocs = (complianceQuery.data?.documents ||
    (complianceQuery.isError ? fallbackDocs : [])) as DriverDocument[];
  const [noteText, setNoteText] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<DriverDocument | null>(null);
  const [subTab, setSubTab] = useState(initialSubTab);
  const [complianceExpiry, setComplianceExpiry] = useState<string | null>(
    driver?.licenseExpiry ? String(driver.licenseExpiry).slice(0, 10) : null,
  );
  const [homeQuery, setHomeQuery] = useState(String(driver?.homeAddress || ''));
  const [homeHits, setHomeHits] = useState<AddressResult[]>([]);
  const [savingHome, setSavingHome] = useState(false);
  const queryClient = useQueryClient();
  // Names for 'Assigned to' on saved notes (the picker stores a user id).
  const noteTeamQuery = useNoteTeam(true);
  const teamNameById = React.useMemo(
    () => new Map((noteTeamQuery.data || []).map((p) => [p.id, p.name || p.email])),
    [noteTeamQuery.data],
  );
  const [licenceOpen, setLicenceOpen] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (complianceQuery.data?.licenseExpiry) {
      setComplianceExpiry(complianceQuery.data.licenseExpiry);
    } else if (driver?.licenseExpiry) {
      setComplianceExpiry(String(driver.licenseExpiry).slice(0, 10));
    }
  }, [complianceQuery.data?.licenseExpiry, driver?.licenseExpiry]);

  const licenseDays = useMemo(() => daysUntilExpiry(complianceExpiry), [complianceExpiry]);
  const licenseCue = expiryCue(licenseDays);

  const handleAddNote = async () => {
    const text = noteText.trim();
    if (!text || !canEditDrivers) return;
    setSavingNote(true);
    try {
      await api.addDriverNote(
        driverId,
        text,
        followUpDate || undefined,
        assignedTo.trim() || undefined,
      );
      await invalidateNotes(driverId);
      setNoteText('');
      setFollowUpDate('');
      setAssignedTo('');
      setNoteOpen(false);
      toast.success('Note saved');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to save note');
    } finally {
      setSavingNote(false);
    }
  };

  const handleVerify = async (doc: DriverDocument) => {
    if (!canEditDrivers || doc.status === 'Verified') return;
    setVerifyingId(doc.id);
    try {
      await api.verifyDriverDocument(driverId, doc.id);
      await invalidateCompliance(driverId);
      toast.success(`${doc.name} marked verified`);
      void api
        .appendDriverAudit(driverId, {
          action: 'compliance_verify',
          after: { documentId: doc.id, status: 'Verified' },
        })
        .then(() => invalidateAudit(driverId))
        .catch(() => {});
      onComplianceChanged?.();
    } catch (e: any) {
      toast.error(e?.message || 'Verify failed');
    } finally {
      setVerifyingId(null);
    }
  };

  const saveHome = async (hit: AddressResult) => {
    if (!canEditDrivers || !hit.place_id) return;
    setSavingHome(true);
    try {
      const details = await getPlaceDetails(hit.place_id);
      if (!details) {
        toast.error('Could not place that address');
        return;
      }
      // Start from the stored driver record, not the page's row (that row carries worked-out status/tier).
      const profiles = await queryClient.fetchQuery({
        queryKey: ['drivers'],
        queryFn: () => api.getDrivers(),
        staleTime: 60 * 1000,
      });
      const stored = (Array.isArray(profiles) ? profiles : []).find((p: any) => p?.id === driverId);
      if (!stored) throw new Error("Couldn't load this driver's record. Try again.");
      await api.saveDriver({
        ...stored,
        id: driverId,
        homeAddress: details.address || hit.display_name,
        homeLat: details.lat,
        homeLng: details.lon,
        homePinSource: 'home',
      });
      setHomeQuery(details.address || hit.display_name);
      setHomeHits([]);
      toast.success('Home saved');
    } catch (e: any) {
      toast.error(e?.message || 'Could not save home');
    } finally {
      setSavingHome(false);
    }
  };

  const phone = usePhoneFrame() !== null;
  const licenceExpired = licenseDays != null && licenseDays < 0;
  const expiryLabel = (() => {
    if (!complianceExpiry) return null;
    const d = parseDisplayDate(complianceExpiry);
    return d ? format(d, 'd MMM yyyy') : complianceExpiry;
  })();
  const savedHome = String(driver?.homeAddress || '').trim();
  const fmtDocDate = (raw: string) => {
    if (!raw) return '—';
    const d = parseDisplayDate(raw);
    return d ? format(d, 'd MMM yyyy') : '—';
  };
  const docStatusChip = (doc: DriverDocument, expired: boolean) => {
    if (expired) return <span className="rfd-chip rfd-chip-dot rfd-chip-bad">Expired</span>;
    if (doc.status === 'Verified') return <span className="rfd-chip rfd-chip-dot rfd-chip-good">Verified</span>;
    if (doc.status === 'Pending') return <span className="rfd-chip rfd-chip-dot rfd-chip-info">Waiting to check</span>;
    if (doc.status === 'Rejected') return <span className="rfd-chip rfd-chip-dot rfd-chip-bad">Rejected</span>;
    return <span className="rfd-chip rfd-chip-dot rfd-chip-neutral">{doc.status}</span>;
  };
  const closeLicence = (open: boolean) => {
    setLicenceOpen(open);
    if (!open) {
      // Same refresh as after a document check.
      void invalidateCompliance(driverId);
      void invalidateAudit(driverId);
      onComplianceChanged?.();
    }
  };

  const homeForm = (
    <>
    <label htmlFor="rff-home-input" className="block text-[14px] font-semibold text-[var(--rfd-ink)]">
      Home address
    </label>
    <div className="relative">
      <MapPin className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--rfd-muted)]" aria-hidden="true" />
      <Input
        id="rff-home-input"
        value={homeQuery}
        disabled={!canEditDrivers || savingHome}
        placeholder="Type a home address"
        className="!h-12 rounded-[14px] pl-11"
        onChange={(e) => {
          const next = e.target.value;
          setHomeQuery(next);
          if (next.trim().length < 3) {
            setHomeHits([]);
            return;
          }
          void searchAddress(next).then(setHomeHits);
        }}
      />
    </div>
    {homeHits.length > 0 && (
      <div className="space-y-1 rounded-2xl border border-[var(--rfd-line)] p-1">
        {homeHits.slice(0, 5).map((hit) => (
          <button
            key={hit.place_id || hit.display_name}
            type="button"
            className="block min-h-11 w-full rounded-xl px-3 py-2 text-left text-[15px] hover:bg-[var(--rfd-hover)]"
            onClick={() => void saveHome(hit)}
          >
            {hit.display_name}
          </button>
        ))}
      </div>
    )}
    {!savedHome && <p className="rff-sub">No home address saved yet.</p>}
    {savingHome && <p className="rff-sub">Saving…</p>}
    </>
  );
  const auditList = (
    auditLoading ? (
      <StateBox kind="loading" rows={3} text="Loading change history" />
    ) : auditQuery.isError ? (
      <DriverLoadError what="the audit trail" onRetry={() => void auditQuery.refetch()} />
    ) : auditEvents.length === 0 ? (
      <p className="py-6 text-center text-[14px] text-[var(--rfd-muted)]" data-testid="profile-audit-empty">
        Nothing has been done for this driver yet.
      </p>
    ) : (
      <ul className="relative ml-1.5 space-y-4 border-l border-[var(--rfd-border)]">
        {auditEvents.slice(0, 40).map((ev, idx) => {
          const at = parseDisplayDate(ev.at);
          return (
            <li key={ev.id || `${ev.at}-${idx}`} className="relative pl-5">
              <span className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-[var(--rfd-primary)]" aria-hidden="true" />
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <p className="text-[15px] text-[var(--rfd-ink)]">
                  {plainAction(ev.action)}
                  {ev.actorId ? <span className="text-[var(--rfd-body)]"> · by {actorLabel(ev.actorId, currentUserId)}</span> : null}
                </p>
                <p className="shrink-0 text-[13px] text-[var(--rfd-muted)]">
                  {at ? format(at, 'd MMM yyyy, h:mm a') : ev.at || '—'}
                </p>
              </div>
              {ev.reason ? <p className="mt-0.5 text-[13px] text-[var(--rfd-body)]">{ev.reason}</p> : null}
            </li>
          );
        })}
      </ul>
    )
  );
  const bankChanged = bank?.changedAt ? parseDisplayDate(bank.changedAt) : null;
  const bankLines = bankQuery.isLoading ? (
    <StateBox kind="loading" rows={2} text="Loading bank account" />
  ) : bankQuery.isError ? (
    <DriverLoadError what="the bank account" onRetry={() => void bankQuery.refetch()} />
  ) : !bank ? (
    <p className="mt-4 text-[15px] text-[var(--rfd-body)]" data-testid="profile-bank-none">
      No bank account on file. The driver adds it in their app.
    </p>
  ) : (
    <>
      <dl className="rff-dl mt-4" data-testid="profile-bank">
        <div><dt>Name on account</dt><dd>{bank.accountName || 'Not set'}</dd></div>
        <div><dt>Bank</dt><dd>{bank.bankName || 'Not set'}</dd></div>
        <div><dt>Branch</dt><dd>{bank.branch || 'Not set'}</dd></div>
        <div>
          <dt>Account number</dt>
          <dd className="tabular-nums">{bank.accountNumber || (bank.last4 ? `••••${bank.last4}` : 'Not set')}</dd>
        </div>
        <div><dt>Type</dt><dd>{bank.accountType ? bank.accountType.charAt(0).toUpperCase() + bank.accountType.slice(1) : 'Not set'}</dd></div>
      </dl>
      {bankChanged ? <p className="mt-3 text-[13px] text-[var(--rfd-muted)]">Changed on {format(bankChanged, 'EEE d MMM yyyy')}</p> : null}
    </>
  );
  const noteForm = (
    <>
    <div className="space-y-4 rounded-2xl bg-[var(--rfd-panel)] p-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-2">
          <Label htmlFor="note-text">Note</Label>
          <Textarea
            id="note-text"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Add a note…"
            className="min-h-[100px] rounded-[14px] bg-[var(--rfd-card)]"
            aria-label="New driver note"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="note-follow-up">Follow-up date (optional)</Label>
          <Input
            id="note-follow-up"
            type="date"
            value={followUpDate}
            onChange={(e) => setFollowUpDate(e.target.value)}
            className="!h-12 rounded-[14px] bg-[var(--rfd-card)]"
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="note-assigned-to">Assign to (optional)</Label>
        <NoteAssignSelect id="note-assigned-to" value={assignedTo} onChange={setAssignedTo} />
      </div>
    </div>
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className="rfd-btn rfd-btn-primary"
        disabled={!noteText.trim() || savingNote}
        onClick={() => void handleAddNote()}
      >
        {savingNote ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
        Add note
      </button>
      {!noteText.trim() && <p className="text-[13px] text-[var(--rfd-muted)]">Write something to save.</p>}
    </div>
    </>
  );
  const noteItems = (
    notes.map((n) => {
      const d = parseDisplayDate(n.createdAt);
      const fu = n.followUpDate ? parseDisplayDate(n.followUpDate) : null;
      return (
        <li key={n.id} className="rff-rowcard space-y-2">
          <p className="text-[15px] font-semibold text-[var(--rfd-ink)]">
            {n.createdBy ? `${n.createdBy} · ` : ''}
            {d ? format(d, 'd MMM yyyy, HH:mm') : n.createdAt}
          </p>
          <p className="whitespace-pre-wrap text-[15px] text-[var(--rfd-ink)]">{n.text}</p>
          {(fu && isValid(fu)) || n.assignedTo ? (
            <div className="flex flex-wrap items-center gap-3">
              {fu && isValid(fu) ? (
                <span className="rfd-chip rfd-chip-info">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Follow-up {format(fu, 'd MMM yyyy')}
                </span>
              ) : null}
              {n.assignedTo ? <span className="text-[13px] text-[var(--rfd-body)]">Assigned to {teamNameById.get(n.assignedTo) || actorLabel(n.assignedTo, currentUserId)}</span> : null}
            </div>
          ) : null}
        </li>
      );
    })
  );
  const dialogs = (
    <>
      <DocumentPreview
        doc={selectedDocument}
        onClose={() => setSelectedDocument(null)}
        onReupload={
          canEditDrivers && selectedDocument?.type === 'License'
            ? () => {
                setSelectedDocument(null);
                setLicenceOpen(true);
              }
            : undefined
        }
      />

      {canEditDrivers && (
        <UpdateLicenceDialog open={licenceOpen} onOpenChange={closeLicence} driverId={driverId} driver={driver} />
      )}
    </>
  );

  if (phone) {
    const licenceText = [driver?.licenseNumber || 'No number on file', expiryLabel ? `${licenceExpired ? 'expired' : 'expires'} ${expiryLabel}` : null].filter(Boolean).join(' · ');
    const licenceChip = !complianceExpiry ? undefined : licenceExpired ? (
      <span className="rfd-chip rfd-chip-dot rfd-chip-bad">Can&apos;t drive</span>
    ) : licenseCue ? (
      <span className="rfd-chip rfd-chip-warn">{licenseCue.label}</span>
    ) : (
      <span className="rfd-chip rfd-chip-dot rfd-chip-good">Can drive</span>
    );
    return (
      <>
        <PhoneFixed order={5} className="rfd rfd-skin">
          <div role="tablist" aria-label="Profile sections" className="rff-underline">
            {([['documents', 'Documents'], ['personal-info', 'Personal information'], ['notes', 'Notes']] as const).map(([key, name]) => (
              <button key={key} type="button" role="tab" aria-selected={subTab === key} data-state={subTab === key ? 'active' : 'inactive'} onClick={() => setSubTab(key as typeof subTab)}>
                {name}
              </button>
            ))}
          </div>
        </PhoneFixed>

        {subTab === 'documents' ? (
          <PhoneRowList label="Documents">
            <PhoneRow
              title="Driver's licence"
              sub={licenceText}
              chip={licenceChip}
              label={canEditDrivers ? `Update licence, ${licenceText}` : undefined}
              onClick={canEditDrivers ? () => setLicenceOpen(true) : undefined}
            />
            {localDocs.map((doc) => {
              const docDays = daysUntilExpiry(doc.expiryDate);
              const cue = expiryCue(docDays);
              const expired = doc.status === 'Expired' || (docDays != null && docDays < 0);
              return (
                <PhoneSheetRow
                  key={doc.id}
                  title={doc.name}
                  sub={cue && !expired ? cue.label : doc.expiryDate ? `Expiry ${fmtDocDate(doc.expiryDate)}` : doc.type}
                  chip={docStatusChip(doc, expired)}
                  sheetTitle={doc.name}
                >
                  {(close) => (
                    <div className="rfd rfd-skin space-y-4">
                      <PhoneFacts
                        items={[
                          { label: 'Type', value: doc.type },
                          { label: 'Status', value: docStatusChip(doc, expired) },
                          { label: 'Expiry', value: fmtDocDate(doc.expiryDate), tone: expired ? 'bad' : cue ? 'warn' : undefined },
                        ]}
                      />
                      {docActions(doc, expired, true, close)}
                    </div>
                  )}
                </PhoneSheetRow>
              );
            })}
            {localDocs.length === 0 ? (
              <li className="rff-card" data-testid={complianceQuery.isLoading ? undefined : 'profile-docs-empty'}>
                {complianceQuery.isLoading ? <StateBox kind="loading" rows={3} text="Loading documents" /> : <StateBox kind="empty" text="No documents on file for this driver." />}
              </li>
            ) : null}
            <PhoneSheetRow title="Change history" sub="Checks, write-offs and payouts by your team" sheetTitle="Change history">
              <div className="rfd rfd-skin">{auditList}</div>
            </PhoneSheetRow>
          </PhoneRowList>
        ) : subTab === 'personal-info' ? (
          <div className="space-y-3">
            <section className="rff-card !py-2" aria-label="Personal information">
              <PhoneFacts
                items={[
                  { label: 'Full name', value: driverName || 'Not set' },
                  { label: 'Phone', value: driver?.phone || 'Not set' },
                  { label: 'Email', value: <span className="break-all">{driver?.email || 'Not set'}</span> },
                  { label: 'Licence number', value: driver?.licenseNumber || '—' },
                  { label: 'Licence expiry', value: expiryLabel || '—', note: licenseCue?.label, tone: licenceExpired ? 'bad' : undefined },
                ]}
              />
            </section>
            <PhoneRowList label="Home and bank">
              <PhoneSheetRow title="Home address" sub={savedHome || 'Not saved yet'} sheetTitle="Home address">
                <div className="rfd rfd-skin space-y-3">
                  {homeForm}
                  <p className="text-[14px] leading-5 text-[#64748b]">Used to explain the drive to and from home. Until it is set, those kilometres show as unexplained.</p>
                </div>
              </PhoneSheetRow>
              <PhoneSheetRow title="Bank account" sub={bankQuery.isLoading ? 'Loading…' : bankQuery.isError ? "Couldn't load" : bank?.bankName || 'Not set'} sheetTitle="Bank account">
                <div className="rfd rfd-skin">{bankLines}</div>
              </PhoneSheetRow>
            </PhoneRowList>
          </div>
        ) : (
          <>
            {notesLoading ? (
              <StateBox kind="loading" rows={3} text="Loading notes" />
            ) : notesQuery.isError ? (
              <DriverLoadError what="notes" onRetry={() => void notesQuery.refetch()} />
            ) : notes.length === 0 ? (
              <div className="rff-card" data-testid="profile-notes-empty"><StateBox kind="empty" text="No notes yet" /></div>
            ) : (
              <ul className="space-y-2.5">{noteItems}</ul>
            )}
            {canEditDrivers ? (
              <PhoneFooter>
                <button type="button" className={`${btn.primary} w-full`} onClick={() => setNoteOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden />
                  Add note
                </button>
              </PhoneFooter>
            ) : null}
            <MoneyPopup open={noteOpen} onOpenChange={setNoteOpen} title="Add note" description="Only your team can see it.">
              <div className="rfd rfd-skin space-y-4">{noteForm}</div>
            </MoneyPopup>
          </>
        )}
        {dialogs}
      </>
    );
  }

  return (
    <>
      {/* Home + Licence sit above the sub-tabs (Stitch). */}
      {/* Phone: the sub-tabs come first; the licence is with the documents and home with the personal information. */}
      <div className={cn('mb-6 grid grid-cols-1 gap-4 md:gap-6 md:grid-cols-2', subTab === 'notes' && 'max-md:hidden')}>
        <section className={cn('rff-card space-y-3', subTab !== 'personal-info' && 'max-md:hidden')} aria-labelledby="rfd-home">
          <div>
            <h3 id="rfd-home" className="rfd-h3">Home</h3>
            <p className="rff-sub mt-1">
              Used to explain the drive to and from home. Until it is set, those kilometres show as unexplained.
            </p>
          </div>
          {homeForm}
        </section>

        <section className={cn('rff-card flex flex-col gap-3', subTab !== 'documents' && 'max-md:hidden')} aria-labelledby="rff-licence">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="rff-licence" className="rfd-h3">Licence</h3>
              {complianceExpiry ? (
                licenceExpired ? (
                  <span className="rfd-chip rfd-chip-dot rfd-chip-bad">Can&apos;t drive</span>
                ) : (
                  <span className="rfd-chip rfd-chip-good">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Can drive
                  </span>
                )
              ) : null}
              {licenseCue && !licenceExpired && (
                <span className="rfd-chip rfd-chip-warn">{licenseCue.label}</span>
              )}
            </div>
            {canEditDrivers && (
              <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm hidden xl:inline-flex" onClick={() => setLicenceOpen(true)}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Update licence
              </button>
            )}
          </div>
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-[15px] text-[var(--rfd-ink)]">
            <span>Licence <span className="font-semibold">{driver?.licenseNumber || '—'}</span></span>
            <span className={licenceExpired ? 'rff-bad' : undefined}>
              {licenceExpired ? 'Expired' : 'Expires'} <span className="font-semibold">{expiryLabel || '—'}</span>
            </span>
          </p>
          <p className="rff-sub mt-auto">
            {licenseCue ? `${licenseCue.label}. ` : ''}A future expiry unblocks dispatch as soon as it is saved.
          </p>
          {/* Stitch phone and tablet: a full-width button at the foot of the card. */}
          {canEditDrivers && (
            <button type="button" className="rfd-btn rfd-btn-secondary w-full xl:hidden" onClick={() => setLicenceOpen(true)}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Update licence
            </button>
          )}
        </section>
      </div>

      <Tabs value={subTab} onValueChange={(v) => setSubTab(v as typeof subTab)} className="w-full">
        <PhoneFixed order={5} className="rfd">
        <TabsList className="rff-underline md:mb-6" aria-label="Profile sections">
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="personal-info">Personal information</TabsTrigger>
          <TabsTrigger value="notes">Notes</TabsTrigger>
        </TabsList>
        </PhoneFixed>

        <TabsContent value="documents" className="space-y-6">
          <section className="rff-card space-y-4" aria-labelledby="rff-docs">
            <div>
              <h3 id="rff-docs" className="rfd-h3">Documents</h3>
              <p className="rff-sub mt-1">Uploaded at onboarding. People who can edit drivers can mark documents verified.</p>
            </div>
            {localDocs.length === 0 ? (
              complianceQuery.isLoading ? (
                <StateBox kind="loading" rows={3} text="Loading documents" />
              ) : (
                <div data-testid="profile-docs-empty">
                  <StateBox kind="empty" text="No documents on file for this driver." />
                </div>
              )
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="rff-table xl:min-w-[680px]">
                    <thead>
                      <tr>
                        <th>Document</th>
                        <th className="max-xl:!hidden">Type</th>
                        <th>Status</th>
                        <th>Expiry</th>
                        <th className="rff-r">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {localDocs.map((doc) => {
                        const docDays = daysUntilExpiry(doc.expiryDate);
                        const cue = expiryCue(docDays);
                        const expired = doc.status === 'Expired' || (docDays != null && docDays < 0);
                        return (
                          <tr key={doc.id}>
                            <td className="font-medium">
                              {doc.name}
                              {/* Tablet (Stitch): the type sits under the name instead of its own column. */}
                              <span className="block text-[13px] font-normal text-[var(--rfd-muted)] xl:hidden">{doc.type}</span>
                            </td>
                            <td className="text-[var(--rfd-body)] max-xl:!hidden">{doc.type}</td>
                            <td>
                              <div className="flex flex-col items-start gap-1">
                                {docStatusChip(doc, expired)}
                                {cue && !expired && <span className="text-[12px] font-medium rff-warn">{cue.label}</span>}
                              </div>
                            </td>
                            <td className={expired ? 'rff-bad font-medium' : cue && docDays != null && docDays <= 30 ? 'rff-warn font-medium' : ''}>
                              {fmtDocDate(doc.expiryDate)}
                            </td>
                            <td className="rff-r">
                              {docActions(doc, expired)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <ul className="space-y-3 md:hidden">
                  {localDocs.map((doc) => {
                    const docDays = daysUntilExpiry(doc.expiryDate);
                    const cue = expiryCue(docDays);
                    const expired = doc.status === 'Expired' || (docDays != null && docDays < 0);
                    return (
                      <li key={`m-${doc.id}`} className="rff-rowcard space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[15px] font-semibold text-[var(--rfd-ink)]">{doc.name}</p>
                            <p className="rff-sub">{doc.type} · Expiry {fmtDocDate(doc.expiryDate)}</p>
                          </div>
                          {docStatusChip(doc, expired)}
                        </div>
                        {cue && !expired && <p className="text-[13px] font-medium rff-warn">{cue.label}</p>}
                        {docActions(doc, expired, true)}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          <section className="rounded-[24px] border border-[var(--rfd-line)] bg-[var(--rfd-panel)] p-5 md:p-7" aria-labelledby="rff-audit">
            <h3 id="rff-audit" className="rfd-h3">Change history</h3>
            <p className="rff-sub mt-1">What your team did for this driver: checks, write-offs, payouts.</p>
            <div className="mt-4">
              {auditList}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="personal-info" className="space-y-6">
          <section className="rff-card" aria-labelledby="rff-personal">
            <h3 id="rff-personal" className="rfd-h2">Personal information</h3>
            <p className="rff-sub mt-1">Read-only. The licence is changed with Update licence.</p>
            <dl className="rff-dl mt-4">
              <div><dt>Full name</dt><dd>{driverName || 'Not set'}</dd></div>
              <div><dt>Email</dt><dd>{driver?.email || 'Not set'}</dd></div>
              <div><dt>Phone</dt><dd>{driver?.phone || 'Not set'}</dd></div>
              <div><dt>Driver ID</dt><dd className="text-[14px] tabular-nums">{driverId}</dd></div>
              <div><dt>Licence number</dt><dd>{driver?.licenseNumber || '—'}</dd></div>
              <div>
                <dt>Licence expiry</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  {expiryLabel || '—'}
                  {licenseCue && <span className={licenceExpired ? 'rfd-chip rfd-chip-bad' : 'rfd-chip rfd-chip-warn'}>{licenseCue.label}</span>}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rff-card" aria-labelledby="rff-bank">
            <h3 id="rff-bank" className="rfd-h2">Bank account</h3>
            {bankLines}
          </section>
        </TabsContent>

        <TabsContent value="notes">
          <section className="rff-card space-y-5" aria-labelledby="rff-notes">
            <div>
              <h3 id="rff-notes" className="rfd-h3">Driver notes</h3>
              <p className="rff-sub mt-1">Notes only your team can see.</p>
            </div>
            {canEditDrivers && (
              <div className="space-y-4">
                {noteForm}
              </div>
            )}
            {notesLoading ? (
              <StateBox kind="loading" rows={3} text="Loading notes" />
            ) : notesQuery.isError ? (
              <DriverLoadError what="notes" onRetry={() => void notesQuery.refetch()} />
            ) : notes.length === 0 ? (
              <p className="py-8 text-center text-[14px] text-[var(--rfd-muted)]" data-testid="profile-notes-empty">
                No notes yet.
              </p>
            ) : (
              <ul className="space-y-3">
                {noteItems}
              </ul>
            )}
          </section>
        </TabsContent>
      </Tabs>

      {dialogs}
    </>
  );

  function docActions(doc: DriverDocument, expired: boolean, wide = false, before?: () => void) {
    return (
      <div className={`flex items-center gap-2 ${wide ? '' : 'justify-end'}`}>
        {doc.url ? (
          <button
            type="button"
            className={wide ? 'rfd-btn rfd-btn-secondary rfd-btn-sm flex-1' : 'rfd-icon-btn'}
            aria-label={`View ${doc.name}`}
            onClick={() => { before?.(); setSelectedDocument(doc); }}
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            {wide ? 'View' : null}
          </button>
        ) : (
          <span className="text-[13px] text-[var(--rfd-muted)]">No file</span>
        )}
        {canEditDrivers && doc.status !== 'Verified' && !expired && (
          <button
            type="button"
            className={`rfd-btn rfd-btn-primary rfd-btn-sm ${wide ? 'flex-1' : ''}`}
            disabled={verifyingId === doc.id}
            onClick={() => { before?.(); void handleVerify(doc); }}
            aria-label={`Verify ${doc.name}`}
          >
            {verifyingId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Verify'}
          </button>
        )}
      </div>
    );
  }
}

/** Document pop-up: picture, PDF, loading and couldn't-load states (Stitch Document Preview). */
function DocumentPreview({
  doc,
  onClose,
  onReupload,
}: {
  doc: DriverDocument | null;
  onClose: () => void;
  /** Licence pictures: opens Update licence so a missing picture can be sent again. */
  onReupload?: () => void;
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const url = doc?.url || '';
  const isPdf = /\.pdf($|\?)/i.test(url) || url.startsWith('data:application/pdf');
  useEffect(() => {
    setState('loading');
    // A PDF frame loads even when the file is gone (it shows the store's error page), so check the
    // link first and show the missing state instead. Pictures use the <img> error event below.
    if (!isPdf || !url || url.startsWith('data:')) return;
    let cancelled = false;
    fetch(url, { method: 'GET', headers: { Range: 'bytes=0-0' } })
      .then((res) => {
        if (!cancelled && !res.ok) setState('failed');
      })
      .catch(() => {
        // Network or cross-site block: can't tell, so leave the frame to try.
      });
    return () => {
      cancelled = true;
    };
  }, [url, isPdf]);
  const meta = [
    isPdf ? 'PDF' : doc?.type,
    doc?.status,
    doc?.expiryDate
      ? (() => {
          const d = parseDisplayDate(doc.expiryDate);
          return d ? format(d, 'd MMM yyyy') : null;
        })()
      : doc?.uploadDate
        ? (() => {
            const d = parseDisplayDate(doc.uploadDate);
            return d ? `Uploaded ${format(d, 'd MMM yyyy')}` : null;
          })()
        : null,
  ].filter(Boolean);
  return (
    <Dialog open={!!doc} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rfd rfd-dialog flex h-auto max-h-[90vh] w-full max-w-[900px] flex-col sm:max-w-[900px] gap-0 overflow-hidden !p-0 max-sm:!top-auto max-sm:!bottom-0 max-sm:!left-0 max-sm:!translate-x-0 max-sm:!translate-y-0 max-sm:!max-w-full max-sm:!rounded-b-none max-sm:!rounded-t-[28px] max-sm:max-h-[94dvh]">
        {/* Phone (Stitch): a bottom sheet with a grabber. */}
        <span className="mx-auto mt-3 block h-1.5 w-12 rounded-full bg-[var(--rfd-line)] sm:hidden" aria-hidden="true" />
        <DialogHeader className="px-5 pb-4 pt-4 pr-12 text-left sm:border-b sm:border-[var(--rfd-line)] sm:px-6 sm:py-5">
          <DialogTitle className="rfd-h2">{doc?.name}</DialogTitle>
          <DialogDescription className="text-[14px] text-[var(--rfd-body)]">{meta.join(' · ')}</DialogDescription>
        </DialogHeader>
        <div className="mx-4 flex min-h-[360px] flex-1 items-center justify-center overflow-auto rounded-2xl bg-[var(--rfd-panel)] p-4 sm:mx-0 sm:rounded-none md:min-h-[520px] md:p-6">
          {!url ? (
            <StateBox kind="empty" text="No preview available" />
          ) : state === 'failed' ? (
            <div className="flex flex-col items-center gap-3 text-center" role="alert">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600" aria-hidden="true">
                <FileText className="h-5 w-5" />
              </span>
              <p className="text-[15px] font-semibold text-[var(--rfd-ink)]">This picture is missing</p>
              <p className="max-w-[320px] text-[14px] text-[var(--rfd-body)]">
                The file can&apos;t be found any more.{onReupload ? ' Upload the licence again to replace it.' : ' Ask for a new copy and upload it again.'}
              </p>
              {onReupload && (
                <button type="button" className="rfd-btn rfd-btn-primary rfd-btn-sm" onClick={onReupload}>
                  Upload again
                </button>
              )}
            </div>
          ) : (
            <div className="relative w-full overflow-hidden rounded-2xl border border-[var(--rfd-line)] bg-[var(--rfd-card)]">
              {state === 'loading' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--rfd-card)]" aria-busy="true">
                  <Loader2 className="h-6 w-6 animate-spin text-[var(--rfd-primary)]" aria-hidden="true" />
                  <p className="rff-sub">Loading document…</p>
                </div>
              )}
              {isPdf ? (
                <iframe
                  key={url}
                  src={url}
                  title={doc?.name || 'Document'}
                  className="h-[65vh] w-full"
                  onLoad={() => setState('ready')}
                />
              ) : (
                <img
                  src={url}
                  alt={doc?.name || 'Document'}
                  className="mx-auto max-h-[65vh] w-auto max-w-full object-contain"
                  onLoad={() => setState('ready')}
                  onError={() => setState('failed')}
                />
              )}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2 px-4 pb-5 pt-4 sm:flex-row sm:justify-end sm:border-t sm:border-[var(--rfd-line)] sm:px-6 sm:py-4">
          {url && state !== 'failed' && (
            <a className="rfd-btn rfd-btn-secondary" href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Open in new tab
            </a>
          )}
          <button type="button" className="rfd-btn rfd-btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** "uber_activity_timeline_import" → "Uber activity timeline import". */
function plainAction(action: string | null | undefined): string {
  const words = String(action || '').replace(/[_.-]+/g, ' ').trim();
  if (!words) return 'Change';
  return words.charAt(0).toUpperCase() + words.slice(1).replace(/\buber\b/gi, 'Uber');
}
