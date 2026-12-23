/**
 * Disputes / adjustments step — extracted from FuelPeriodWizard.
 */
import React from 'react';
import { Button } from '../../ui/button';
import { Card, CardContent } from '../../ui/card';
import { CompactVehicleList } from './CompactVehicleList';
import type { FuelDispute } from '../../../types/fuel';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneRows } from '../../trips/analytics/phoneAnalytics';

export type FuelDisputesStepProps = {
  openDisputes: FuelDispute[];
  periodLocked: boolean;
  onResolveDispute: (d: FuelDispute) => void;
  onAddAdjustment: () => void;
  plateOf?: (vehicleId: string) => string;
};

export function FuelDisputesStep({
  openDisputes,
  periodLocked,
  onResolveDispute,
  onAddAdjustment,
  plateOf,
}: FuelDisputesStepProps) {
  if (usePhoneFrame() !== null) {
    return (
      <PhoneRows
        label="Open disputes"
        empty="No driver disputes this week."
        rows={openDisputes.map((d) => ({
          id: d.id,
          title: String(d.reason || 'Dispute'),
          sub: plateOf?.(d.vehicleId),
          chip: { text: 'Open', tone: 'bad' },
          onOpen: periodLocked ? undefined : () => onResolveDispute(d),
        }))}
      />
    );
  }
  return (
    <div className="space-y-3">
      {openDisputes.length === 0 ? (
        <CompactVehicleList rows={[]} />
      ) : (
        <ul className="space-y-2">
          {openDisputes.map((d) => (
            <Card key={d.id} className="rounded border border-slate-200">
              <CardContent className="flex items-center justify-between gap-3 p-3">
                <div>
                  <div className="font-medium text-slate-900">{String(d.reason || 'Dispute')}</div>
                  <div className="text-xs text-slate-500">Vehicle {d.vehicleId}</div>
                </div>
                {!periodLocked && (
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-11 bg-[#4f46e5] text-white hover:bg-[#4338ca]"
                    onClick={() => onResolveDispute(d)}
                  >
                    Resolve
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </ul>
      )}
      {!periodLocked && openDisputes.length === 0 && (
        <Button type="button" variant="outline" className="min-h-11" onClick={onAddAdjustment}>
          Add Adjustment
        </Button>
      )}
    </div>
  );
}
