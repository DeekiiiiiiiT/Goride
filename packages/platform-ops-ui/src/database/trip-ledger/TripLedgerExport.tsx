import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Trip } from '@roam/types';
import { toast } from 'sonner';
import { mergeTripLedgerActiveColumns, type RenderColumnDef } from './TripLedgerTable';
import { getTripNetIncome } from '../../utils/tripNetIncome';
import { csvEscape, csvDocument } from '../../utils/ledgerCsvEscape';
import { api, TripFilterParams } from '../../services/ledgerApi';

/** Map a column key to a raw (non-JSX) string value for CSV */
export function getRawValue(trip: Trip, key: string): string {
  switch (key) {
    case 'id': return trip.id || '';
    case 'date': return trip.date || '';
    case 'tripDate': {
      if (!trip.date) return '';
      const d = new Date(trip.date);
      return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
    case 'tripTime': {
      if (!trip.date) return '';
      const d = new Date(trip.date);
      return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    }
    case 'driver': return trip.driverName || trip.driverId || '';
    case 'vehicle': return trip.vehicleId || '';
    case 'platform': return trip.platform || '';
    case 'status': return trip.status || '';
    case 'distance': return trip.distance != null ? String(trip.distance) : '';
    case 'duration': return trip.duration != null ? String(trip.duration) : '';
    case 'amount': return trip.amount != null ? String(trip.amount) : '';
    case 'netIncome': {
      const n = getTripNetIncome(trip);
      return n != null ? String(n) : '';
    }
    case 'paymentMethod': return trip.paymentMethod || '';
    case 'cashCollected': return trip.cashCollected != null ? String(trip.cashCollected) : '';
    case 'tips': return trip.fareBreakdown?.tips != null ? String(trip.fareBreakdown.tips) : '';
    case 'surge': return trip.fareBreakdown?.surge != null ? String(trip.fareBreakdown.surge) : '';
    case 'tolls': return trip.tollCharges != null ? String(trip.tollCharges) : '';
    case 'serviceFee': return trip.indriveServiceFee != null ? String(trip.indriveServiceFee) : '';
    case 'pickup': return trip.pickupLocation || '';
    case 'dropoff': return trip.dropoffLocation || '';
    case 'serviceCategory': return trip.serviceCategory || '';
    case 'batchSource': return trip.batchId || '';
    case 'efficiencyScore': return trip.efficiencyScore != null ? String(trip.efficiencyScore) : '';
    case 'requestTime': return trip.requestTime || '';
    case 'dropoffTime': return trip.dropoffTime || '';
    case 'serviceType': return trip.serviceType || trip.productType || '';
    case 'grossEarnings': return trip.grossEarnings != null ? String(trip.grossEarnings) : '';
    case 'netPayout': return trip.netPayout != null ? String(trip.netPayout) : '';
    case 'pickupArea': return trip.pickupArea || '';
    case 'dropoffArea': return trip.dropoffArea || '';
    case 'baseFare': return trip.fareBreakdown?.baseFare != null ? String(trip.fareBreakdown.baseFare) : '';
    case 'waitTime': return trip.fareBreakdown?.waitTime != null ? String(trip.fareBreakdown.waitTime) : '';
    case 'airportFees': return trip.fareBreakdown?.airportFees != null ? String(trip.fareBreakdown.airportFees) : '';
    case 'timeAtStop': return trip.fareBreakdown?.timeAtStop != null ? String(trip.fareBreakdown.timeAtStop) : '';
    case 'taxes': return trip.fareBreakdown?.taxes != null ? String(trip.fareBreakdown.taxes) : '';
    case 'indriveServiceFeePercent': return trip.indriveServiceFeePercent != null ? String(trip.indriveServiceFeePercent) : '';
    case 'indriveNetIncome': return trip.indriveNetIncome != null ? String(trip.indriveNetIncome) : '';
    case 'indriveBalanceDeduction': return trip.indriveBalanceDeduction != null ? String(trip.indriveBalanceDeduction) : '';
    case 'speed': return trip.speed != null ? String(trip.speed) : '';
    case 'earningsPerKm': return trip.earningsPerKm != null ? String(trip.earningsPerKm) : '';
    case 'earningsPerMin': return trip.earningsPerMin != null ? String(trip.earningsPerMin) : '';
    case 'tripRating': return trip.tripRating != null ? String(trip.tripRating) : '';
    case 'dayOfWeek': return trip.dayOfWeek || '';
    case 'anchorPeriod': return trip.anchorPeriodId || '';
    case 'routeId': return trip.routeId || '';
    case 'notes': return trip.notes || '';
    default: return '';
  }
}

export function buildCsv(trips: Trip[], columns: RenderColumnDef[]): string {
  const header = columns.map(c => csvEscape(c.label)).join(',');
  const rows = trips.map(trip =>
    columns.map(c => csvEscape(getRawValue(trip, c.key))).join(',')
  );
  return csvDocument([header, ...rows]);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadCsv(csv: string, filename: string) {
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), filename);
}

export function generateFilename(kind: 'page' | 'filtered'): string {
  const ts = new Date().toISOString().slice(0, 10);
  return kind === 'filtered'
    ? `trip_ledger_filtered_export_${ts}.csv`
    : `trip_ledger_page_export_${ts}.csv`;
}

interface TripLedgerExportProps {
  trips: Trip[];
  visibleColumns: string[];
  columnConfig?: { key: string; label: string; visible: boolean }[];
  total: number;
  /** Current filters for server filtered export (F-08). */
  exportFilters?: Partial<TripFilterParams>;
}

export function TripLedgerExport({
  trips,
  visibleColumns,
  columnConfig,
  total,
  exportFilters,
}: TripLedgerExportProps) {
  const [exporting, setExporting] = useState(false);
  const [exportingFiltered, setExportingFiltered] = useState(false);

  const handleExportPage = () => {
    if (trips.length === 0) {
      toast.error('No trips to export');
      return;
    }

    setExporting(true);
    try {
      const activeCols = mergeTripLedgerActiveColumns(visibleColumns, columnConfig);
      const csv = buildCsv(trips, activeCols);
      downloadCsv(csv, generateFilename('page'));
      const pageNote =
        total > trips.length
          ? ` — page only (${trips.length} of ${total.toLocaleString()} matching)`
          : '';
      toast.success(`Exported this page: ${trips.length} trips${pageNote}`);
    } catch (err: any) {
      console.error('CSV export error:', err);
      toast.error('Export failed: ' + (err?.message || 'Unknown error'));
    } finally {
      setExporting(false);
    }
  };

  const handleExportFiltered = async () => {
    if (!exportFilters) {
      toast.error('Filtered export unavailable');
      return;
    }
    if (total === 0) {
      toast.error('No trips match filters');
      return;
    }
    if (total > 10_000) {
      const ok = window.confirm(
        `Export first 10,000 of ${total.toLocaleString()} matching trips?`,
      );
      if (!ok) return;
    }
    setExportingFiltered(true);
    const toastId = toast.loading(
      total > 10_000
        ? `Exporting filtered set (capped at 10,000 of ${total.toLocaleString()})…`
        : `Exporting ${total.toLocaleString()} filtered trips…`,
    );
    try {
      const blob = await api.exportTripsFiltered(exportFilters as TripFilterParams);
      downloadBlob(blob, generateFilename('filtered'));
      toast.success(
        total > 10_000
          ? `Exported filtered set (cap 10,000 of ${total.toLocaleString()})`
          : `Exported filtered set (${total.toLocaleString()} trips)`,
        { id: toastId },
      );
    } catch (err: any) {
      console.error('Filtered CSV export error:', err);
      toast.error('Filtered export failed: ' + (err?.message || 'Unknown error'), { id: toastId });
    } finally {
      setExportingFiltered(false);
    }
  };

  return (
    <div className="inline-flex items-center gap-2">
      <button
        onClick={handleExportPage}
        disabled={exporting || trips.length === 0}
        className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        title={
          trips.length > 0
            ? total > trips.length
              ? `Export this page only (${trips.length} of ${total.toLocaleString()} matching)`
              : `Export ${trips.length} trips as CSV`
            : 'No trips to export'
        }
      >
        <Download className={`h-4 w-4 ${exporting ? 'animate-bounce' : ''}`} />
        Export this page
        {trips.length > 0 && (
          <span className="text-xs text-slate-400 dark:text-slate-500">({trips.length})</span>
        )}
      </button>
      {exportFilters && (
        <button
          onClick={() => void handleExportFiltered()}
          disabled={exportingFiltered || total === 0}
          className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          title={
            total > 10_000
              ? `Export filtered set (server cap 10,000 of ${total.toLocaleString()})`
              : `Export all ${total.toLocaleString()} matching trips`
          }
        >
          <Download className={`h-4 w-4 ${exportingFiltered ? 'animate-bounce' : ''}`} />
          Export filtered set
          {total > 0 && (
            <span className="text-xs opacity-70">
              ({total > 10_000 ? '10k cap' : total.toLocaleString()})
            </span>
          )}
        </button>
      )}
    </div>
  );
}
