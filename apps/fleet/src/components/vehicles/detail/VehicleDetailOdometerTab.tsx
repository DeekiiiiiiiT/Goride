import React, { useState } from 'react';
import {
  Plus,
  ShieldCheck,
  Info,
  RotateCw,
  FileUp,
  ChevronDown,
  ListChecks,
  MoreHorizontal,
} from 'lucide-react';
import { format } from 'date-fns';
import { Button } from '../../ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../ui/card';
import { TabsContent } from '../../ui/tabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { Vehicle } from '../../../types/vehicle';
import { PhoneActionSheet } from '../../drivers/look/PhoneActionSheet';
import { btn } from '../../money/moneyLook';
import { PhoneFooter, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { OdometerHistory } from '../odometer/OdometerHistory';
import { ImportOdometerModal } from '../odometer/ImportOdometerModal';

export interface VehicleDetailOdometerTabProps {
  digits: string[];
  lastVerifiedDate: string;
  odometerHistory: Array<{ source?: string; type?: string; date?: string; value?: number }>;
  setIsUpdateOdometerOpen: (open: boolean) => void;
  fetchOdometerHistory: () => void;
  vehicle: Vehicle;
  handleExportMasterLog: () => void;
  handleExportCheckins: () => void;
  odometerRefreshTrigger: number;
}

export function VehicleDetailOdometerTab({
  digits,
  lastVerifiedDate,
  odometerHistory,
  setIsUpdateOdometerOpen,
  fetchOdometerHistory,
  vehicle,
  handleExportMasterLog,
  handleExportCheckins,
  odometerRefreshTrigger,
}: VehicleDetailOdometerTabProps) {
  const phone = usePhoneFrame() !== null;
  const [menuOpen, setMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  // Phone: the reading in one slim card, the readings under it, one main button; the rest is behind More.
  if (phone) {
    return (
      <TabsContent value="odometer">
        <ErrorBoundary name="OdometerView">
          <PhoneStats
            label="Odometer"
            items={[
              { label: 'Odometer', value: `${Number(digits.join('')).toLocaleString()} km` },
              { label: 'Last checked', value: lastVerifiedDate ? format(new Date(lastVerifiedDate), 'd MMM yyyy') : 'Not yet' },
            ]}
          />
          <OdometerHistory vehicleId={vehicle.id || vehicle.licensePlate} refreshTrigger={odometerRefreshTrigger} />
          <PhoneFooter>
            <div className="flex gap-2">
              <button type="button" onClick={() => setIsUpdateOdometerOpen(true)} className={`${btn.primary} flex-1`}>
                <Plus className="h-5 w-5" aria-hidden />
                Manual odometer entry
              </button>
              <button type="button" aria-label="More odometer actions" aria-haspopup="dialog" onClick={() => setMenuOpen(true)} className={`${btn.secondary} !px-4`}>
                <MoreHorizontal className="h-5 w-5" aria-hidden />
              </button>
            </div>
          </PhoneFooter>
          <PhoneActionSheet
            open={menuOpen}
            onOpenChange={setMenuOpen}
            title="Odometer"
            actions={[
              { key: 'refresh', label: 'Refresh odometer', icon: <RotateCw className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-700', onSelect: fetchOdometerHistory },
              { key: 'import', label: 'Import readings', icon: <FileUp className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => setImportOpen(true) },
              { key: 'export', label: 'Export master log', icon: <FileUp className="h-5 w-5" />, tint: 'bg-violet-100 text-violet-700', onSelect: handleExportMasterLog },
              { key: 'checkins', label: 'Export check-ins', icon: <ListChecks className="h-5 w-5" />, tint: 'bg-emerald-100 text-emerald-700', onSelect: handleExportCheckins },
            ]}
          />
          <ImportOdometerModal vehicleId={vehicle.id || vehicle.licensePlate} onImportComplete={fetchOdometerHistory} open={importOpen} onOpenChange={setImportOpen} />
        </ErrorBoundary>
      </TabsContent>
    );
  }

  return (
          <TabsContent value="odometer" className="space-y-6 mt-6">
              <ErrorBoundary name="OdometerView">
                {/* Live Fleet Status - Unified Header */}
                <div className="relative overflow-hidden rounded-3xl bg-white p-6 ring-1 ring-[#e9ecf5] md:p-7 dark:bg-slate-900">
                    
                    
                    
                    <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-8 relative z-10">
                        <div className="space-y-6">
                            <div className="flex items-center gap-3">
                                <div className="rounded-full bg-indigo-50 p-2">
                                    <ShieldCheck className="h-5 w-5 text-indigo-600" />
                                </div>
                                <div>
                                    <h3 className="text-[12px] font-semibold text-slate-500">Verified odometer anchor</h3>
                                    <div className="flex items-center gap-2">
                                        <span className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">Live fleet status</span>
                                    </div>
                                </div>
                            </div>
                            
                            <div className="flex items-end gap-3">
                                <div className="flex gap-1">
                                    {digits.map((digit, i) => (
                                        <div key={i} className="flex h-16 w-11 items-center justify-center rounded-xl bg-[#f5f6fe] text-[32px] font-extrabold tabular-nums text-slate-900 dark:bg-slate-800 dark:text-slate-50">
                                            {digit}
                                        </div>
                                    ))}
                                </div>
                                <div className="pb-2">
                                    <span className="text-[15px] text-slate-500">km</span>
                                </div>
                            </div>
                            
                            <div className="flex flex-wrap gap-4 pt-2">
                                <div className="flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    <div className="h-2 w-2 rounded-full bg-emerald-500"></div>
                                    <span>Verified Anchor: {lastVerifiedDate ? format(new Date(lastVerifiedDate), 'MMM d, yyyy') : 'N/A'}</span>
                                </div>
                                <div className="flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    <Info className="h-4 w-4 text-indigo-600" />
                                    <span>Source: {odometerHistory[0]?.source || 'None'}</span>
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row lg:flex-col gap-3 w-full lg:w-auto">
                            <Button 
                                onClick={() => setIsUpdateOdometerOpen(true)} 
                                className="h-12 rounded-[14px] bg-gradient-to-r from-indigo-600 to-sky-500 px-6 font-semibold text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] hover:brightness-110"
                            >
                                <Plus className="w-4 h-4 mr-2" />
                                Manual odometer entry
                            </Button>
                            <div className="flex gap-2">
                                <Button 
                                    variant="outline" 
                                    className="flex-1 h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-slate-900 hover:bg-slate-50"
                                    onClick={fetchOdometerHistory}
                                    title="Refresh odometer" aria-label="Refresh odometer"
                                >
                                    <RotateCw className="w-4 h-4" />
                                </Button>
                                <ImportOdometerModal 
                                    vehicleId={vehicle.id || vehicle.licensePlate} 
                                    onImportComplete={fetchOdometerHistory} 
                                    triggerClassName="flex-1 h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-slate-900 hover:bg-slate-50 px-4"
                                />
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button 
                                            variant="outline" 
                                            className="flex-1 h-12 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white text-slate-900 hover:bg-slate-50 px-4 min-w-[60px]"
                                            title="Export" aria-label="Export"
                                        >
                                            <FileUp className="w-4 h-4 mr-2" />
                                            <ChevronDown className="w-3 h-3 opacity-50" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-56">
                                        <DropdownMenuLabel>Export Options</DropdownMenuLabel>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem onClick={handleExportMasterLog}>
                                            <FileUp className="w-4 h-4 mr-2 text-indigo-500" />
                                            <span>Export Master Log</span>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onClick={handleExportCheckins}>
                                            <ListChecks className="w-4 h-4 mr-2 text-emerald-500" />
                                            <span>Export Check-ins</span>
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        </div>
                    </div>
                </div>

                <Card>
                    <CardHeader>
                        <CardTitle>Odometer History</CardTitle>
                        <CardDescription>
                            Track mileage verification and history. Gap audit (anchors → trips → personal km) lives in Consumption Reconciliation → Stop-to-Stop → Explain gap.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <OdometerHistory 
                            vehicleId={vehicle.id || vehicle.licensePlate} 
                            refreshTrigger={odometerRefreshTrigger}
                        />
                    </CardContent>
                </Card>
              </ErrorBoundary>
          </TabsContent>
  );
}
