// Section 07: one card per document — icon tile, name, date line, status chip (Cockpit look).
import React from 'react';
import { CircleAlert, CircleCheck, CloudOff, FileText, TriangleAlert } from 'lucide-react';
import type { DocStatus } from '../../hooks/useDriverProfileExtras';
import type { ProfileDocumentItem } from './profileDocuments';
import { Chip } from '../fleet/expenses/ExpenseListParts';

type Props = {
  documents: ProfileDocumentItem[];
};

export function DriverProfileDocumentsList({ documents }: Props) {
  return (
    <ul className="space-y-3" aria-label="Documents">
      {documents.map((doc) => (
        <li key={doc.id}>
          <DocumentRow label={doc.label} status={doc.status} subtitle={doc.subtitle} />
        </li>
      ))}
    </ul>
  );
}

const TILE: Record<DocStatus, string> = {
  valid: 'border-[var(--ck-mint)] text-[var(--ck-mint)]',
  warning: 'border-[var(--ck-gold)] text-[var(--ck-gold)]',
  error: 'border-[var(--ck-danger-border)] text-[var(--ck-danger)]',
  unknown: 'border-[var(--ck-raised-border)] ck-muted',
};

function StatusChip({ status }: { status: DocStatus }) {
  if (status === 'valid') return <Chip tone="mint" icon={CircleCheck}>Valid</Chip>;
  if (status === 'warning') return <Chip tone="gold" icon={TriangleAlert}>Renew soon</Chip>;
  if (status === 'error') return <Chip tone="danger" icon={CircleAlert}>Needed</Chip>;
  return <CloudOff className="h-5 w-5 shrink-0 ck-muted" aria-label="Needs signal" />;
}

function DocumentRow({ label, status, subtitle }: { label: string; status: DocStatus; subtitle: string }) {
  return (
    <div className="ck-glass flex min-h-20 items-center gap-4 rounded-3xl px-4 py-3">
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border bg-[var(--ck-raised)] ${TILE[status]}`}>
        <FileText className="h-6 w-6" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[17px] font-semibold ck-text">{label}</p>
        <p
          className={`text-[15px] ${
            status === 'error' ? 'text-[var(--ck-danger)]' : status === 'warning' ? 'ck-gold' : 'ck-muted'
          }`}
        >
          {subtitle}
        </p>
      </div>
      <StatusChip status={status} />
    </div>
  );
}
