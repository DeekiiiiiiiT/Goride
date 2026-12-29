import React, { useState, useEffect, useRef } from 'react';
import { 
  ResponsiveDialog, 
  ResponsiveDialogContent, 
  ResponsiveDialogHeader, 
  ResponsiveDialogTitle, 
  ResponsiveDialogDescription,
  ResponsiveDialogFooter 
} from '../ui/responsive-dialog';
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "../ui/select";
import { Textarea } from "../ui/textarea";
import { CalendarIcon, Clock, DollarSign, MapPin, Loader2, Route, Car, WifiOff, Info, XCircle, Plus, Trash2, Package } from "lucide-react";
import { format } from "date-fns";
import { ManualTripInput } from '../../utils/tripFactory';
import { RoutePoint, TripStop } from '../../types/tripSession';
import { LocationInput } from '../ui/LocationInput';
import { calculateMultiLegRouteDistance, calculatePathDistance } from '../../utils/locationService';
import { LeafletMap } from '../maps/LeafletMap';
import { StopList } from './StopList';
import { jmd } from '../finance/ledgerMoney';
import { toast } from 'sonner';
import { useOffline } from '../providers/OfflineProvider';

interface ManualTripFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: ManualTripInput, driverId?: string) => Promise<void>;
  isAdmin?: boolean;
  drivers?: { id: string; name: string }[];
  vehicles?: { id: string; plate: string }[];
  currentDriverId?: string; // For Admin to default select
  defaultVehicleId?: string;
  editingTrip?: any; // When set, form is in "Edit" mode — changes title/button labels
  initialData?: {
    date?: string;
    time?: string;
    endTime?: string;
    duration?: number;
    pickupLocation?: string;
    pickupCoords?: { lat: number; lon: number };
    endLocation?: string;
    dropoffCoords?: { lat: number; lon: number };
    route?: RoutePoint[];
    stops?: TripStop[];
    totalWaitTime?: number;
    distance?: number;
    isLiveRecorded?: boolean;
    resolutionMethod?: 'instant' | 'background' | 'manual' | 'pending';
    resolutionTimestamp?: string;
    geocodeError?: string;
  };
}

export function ManualTripForm({ 
  open, 
  onOpenChange, 
  onSubmit, 
  isAdmin = false,
  drivers = [],
  vehicles = [],
  currentDriverId,
  defaultVehicleId,
  editingTrip,
  initialData
}: ManualTripFormProps) {
  const { isOnline, addToQueue } = useOffline();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState<ManualTripInput>({
    date: format(new Date(), 'yyyy-MM-dd'),
    time: format(new Date(), 'HH:mm'),
    amount: 0,
    platform: 'InDrive',
    paymentMethod: 'Cash',
    pickupLocation: '',
    dropoffLocation: '',
    notes: '',
    distance: 0,
    vehicleId: defaultVehicleId || '',
    route: [],
    stops: [],
    totalWaitTime: 0,
    pickupCoords: undefined,
    dropoffCoords: undefined,
    resolutionMethod: 'manual',
    tripStatus: 'Completed' as const,
    cancelledBy: undefined,
    cancellationReason: undefined,
    cancellationFee: undefined,
  });
  
  const [selectedDriverId, setSelectedDriverId] = useState<string>(currentDriverId || '');
  
  // Coordinates for distance calculation
  const [pickupCoords, setPickupCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [dropoffCoords, setDropoffCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false);
  const lastNotifiedDistanceRef = useRef<number | undefined>(undefined);
  const distanceManuallyEditedRef = useRef(false);

  // Intermediate stops for multi-stop trips (e.g. InDrive)
  const [intermediateStops, setIntermediateStops] = useState<{ id: string; address: string; coords?: { lat: number; lon: number } }[]>([]);

  const addIntermediateStop = () => {
    setIntermediateStops(prev => [...prev, { id: crypto.randomUUID(), address: '' }]);
  };

  const updateIntermediateStop = (id: string, address: string, coords?: { lat: number; lon: number }) => {
    setIntermediateStops(prev => prev.map(s => s.id === id ? { ...s, address, ...(coords ? { coords } : {}) } : s));
  };

  const removeIntermediateStop = (id: string) => {
    setIntermediateStops(prev => prev.filter(s => s.id !== id));
  };
  
  // Reset form when opened
  useEffect(() => {
    if (open) {
      lastNotifiedDistanceRef.current = undefined;
      distanceManuallyEditedRef.current = false;
      if (initialData) {
        // Calculate distance from route points if available (more accurate for multi-stop)
        let routeDistance = 0;
        
        if (initialData.distance !== undefined) {
             routeDistance = initialData.distance;
        } else if (initialData.route && initialData.route.length > 1) {
             routeDistance = calculatePathDistance(initialData.route);
        }

        setFormData({
          date: initialData.date || format(new Date(), 'yyyy-MM-dd'),
          time: initialData.time || format(new Date(), 'HH:mm'),
          endTime: initialData.endTime,
          duration: initialData.duration,
          amount: editingTrip?.amount ?? 0,
          platform: editingTrip?.platform ?? (initialData.isLiveRecorded ? 'Roam' : 'InDrive'),
          paymentMethod: editingTrip?.paymentMethod ?? 'Cash',
          pickupLocation: initialData.pickupLocation || '',
          dropoffLocation: initialData.endLocation || '',
          notes: editingTrip?.notes ?? '',
          distance: routeDistance,
          vehicleId: editingTrip?.vehicleId ?? defaultVehicleId ?? '',
          route: initialData.route || [],
          stops: initialData.stops || [],
          totalWaitTime: initialData.totalWaitTime || 0,
          isLiveRecorded: editingTrip ? false : initialData.isLiveRecorded, // Always show all fields when editing
          pickupCoords: initialData.pickupCoords,
          dropoffCoords: initialData.dropoffCoords,
          resolutionMethod: initialData.resolutionMethod,
          resolutionTimestamp: initialData.resolutionTimestamp,
          geocodeError: initialData.geocodeError,
          tripStatus: (editingTrip?.status as 'Completed' | 'Cancelled') ?? 'Completed',
          cancelledBy: editingTrip?.cancelledBy,
          cancellationReason: editingTrip?.cancellationReason,
          cancellationFee: editingTrip?.cancellationFee,
          indriveNetIncome: editingTrip?.indriveNetIncome,
          indriveServiceFee: editingTrip?.indriveServiceFee,
          indriveServiceFeePercent: editingTrip?.indriveServiceFeePercent,
          // Keep "the bonus paid InDrive's fee" when a trip logged that way is edited.
          indriveFeePaidFrom: editingTrip?.indriveFeePaidFrom,
          indriveBonusFee: editingTrip?.indriveBonusFee,
          serviceCategory: editingTrip?.serviceCategory,
        });
        if (initialData.pickupCoords) {
          setPickupCoords(initialData.pickupCoords);
        } else {
          setPickupCoords(null);
        }
        if (initialData.dropoffCoords) {
          setDropoffCoords(initialData.dropoffCoords);
        } else {
          setDropoffCoords(null);
        }
      } else {
        setFormData({
          date: format(new Date(), 'yyyy-MM-dd'),
          time: format(new Date(), 'HH:mm'),
          amount: 0,
          platform: 'InDrive',
          paymentMethod: 'Cash',
          pickupLocation: '',
          dropoffLocation: '',
          notes: '',
          distance: 0,
          vehicleId: defaultVehicleId || '',
          route: [],
          stops: [],
          totalWaitTime: 0,
          pickupCoords: undefined,
          dropoffCoords: undefined,
          resolutionMethod: 'manual',
          tripStatus: 'Completed' as const,
          cancelledBy: undefined,
          cancellationReason: undefined,
          cancellationFee: undefined,
        });
        setPickupCoords(null);
        setDropoffCoords(null);
      }
      
      if (currentDriverId) setSelectedDriverId(currentDriverId);
      setIntermediateStops([]); // Reset intermediate stops on form open
    }
  }, [open, currentDriverId, defaultVehicleId, initialData]);

  // Auto-calculate distance: pickup → each intermediate stop (with coords) → dropoff
  useEffect(() => {
    const calculateDistance = () => {
      // Skip if we have a live route (distance already calculated from track)
      if (initialData?.route && initialData.route.length > 1) return;
      // Respect manual distance entry (e.g. 0 km for cancelled trips before driving)
      if (distanceManuallyEditedRef.current) return;

      if (pickupCoords && dropoffCoords) {
        setIsCalculatingDistance(true);
        try {
          const stopsWithCoords = intermediateStops
            .filter((s) => s.coords)
            .map((s) => s.coords as { lat: number; lon: number });
          const waypoints = [pickupCoords, ...stopsWithCoords, dropoffCoords];
          const dist = calculateMultiLegRouteDistance(waypoints);
          if (dist !== null) {
            setFormData((prev) => ({ ...prev, distance: dist }));
            if (lastNotifiedDistanceRef.current !== dist) {
              lastNotifiedDistanceRef.current = dist;
              toast.success(`Distance calculated: ${dist.toFixed(2)} km`);
            }
          }
        } catch (error) {
          console.error("Failed to calculate distance", error);
        } finally {
          setIsCalculatingDistance(false);
        }
      }
    };

    calculateDistance();
  }, [pickupCoords, dropoffCoords, intermediateStops, initialData?.route]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Completed trips require a positive amount; cancelled trips allow $0
    if (formData.tripStatus !== 'Cancelled' && (!formData.amount || formData.amount <= 0)) return;
    if (isAdmin && !selectedDriverId) return;
    // InDrive trips require net income (skip for cancelled trips)
    if (formData.tripStatus !== 'Cancelled' && formData.platform === 'InDrive' && !formData.isLiveRecorded) {
      if (!formData.indriveNetIncome || formData.indriveNetIncome <= 0) return;
      if (formData.indriveNetIncome > formData.amount) {
        toast.error("Net income cannot exceed the fare amount.");
        return;
      }
    }
    // Cancelled trips require who cancelled
    if (formData.tripStatus === 'Cancelled' && !formData.cancelledBy) return;

    try {
      setLoading(true);
      
      if (!isOnline) {
        addToQueue({
          type: 'SUBMIT_TRIP',
          payload: {
            tripData: {}, 
            formData: { ...formData, intermediateStops: intermediateStops.filter(s => s.address.trim()) },
            rawRoute: formData.route || [],
            calculatedDistance: Number.isFinite(formData.distance) ? formData.distance! : 0
          }
        });
        
        toast.success("Trip saved successfully");
        onOpenChange(false);
      } else {
        const submissionData = { ...formData, distanceTyped: distanceManuallyEditedRef.current, intermediateStops: intermediateStops.filter(s => s.address.trim()) };
        await onSubmit(submissionData, selectedDriverId);
        onOpenChange(false);
      }
    } catch (error) {
      console.error("Form submission failed", error);
      toast.error("Failed to save trip");
    } finally {
      setLoading(false);
    }
  };

  const handleDistanceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    distanceManuallyEditedRef.current = true;
    const raw = e.target.value;
    if (raw === '') {
      handleInputChange('distance', 0);
      return;
    }
    const parsed = parseFloat(raw);
    handleInputChange('distance', Number.isFinite(parsed) ? parsed : 0);
  };

  const handleInputChange = (field: keyof ManualTripInput, value: any) => {
    setFormData(prev => {
      const newData = { ...prev, [field]: value };
      
      // If manually editing location, mark as manual resolution
      if (field === 'pickupLocation' || field === 'dropoffLocation') {
        newData.resolutionMethod = 'manual';
        newData.resolutionTimestamp = new Date().toISOString();
        newData.geocodeError = undefined; // Clear error on manual fix
      }
      
      // Clear InDrive fee fields when switching away from InDrive
      if (field === 'platform' && value !== 'InDrive') {
        newData.indriveNetIncome = undefined;
        newData.indriveServiceFee = undefined;
        newData.indriveServiceFeePercent = undefined;
        newData.indriveFeePaidFrom = undefined;
        newData.indriveBonusFee = undefined;
        newData.serviceCategory = undefined; // Clear courier/ride when leaving InDrive
      }
      
      return newData;
    });
  };

  const handleOpenNavigation = () => {
    if (!formData.dropoffLocation) return;
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(formData.dropoffLocation)}`;
    window.open(url, '_blank');
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      {/* Phone (under 768px): a full-screen step with "‹ Back" and a sticky bottom bar (Stitch file 13 screens 85–86).
          Desktop and tablet keep the centred dialog. */}
      <ResponsiveDialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[500px] max-md:!mt-0 max-md:!h-[100dvh] max-md:!max-h-[100dvh] max-md:!rounded-none max-md:!border-0 max-md:[&>div:first-child]:!hidden">
        <div className="shrink-0 border-b border-slate-200 px-6 pb-4 pt-6 dark:border-slate-700 max-md:px-5 max-md:pt-[max(16px,var(--safe-t))]">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="mb-3 inline-flex h-11 items-center gap-1 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-[15px] font-semibold text-[#0b1026] md:hidden dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
          >
            <span aria-hidden="true">‹</span> Back
          </button>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle className="max-md:!text-[20px] max-md:!font-extrabold">
              <span className="md:hidden">{editingTrip ? 'Edit trip' : initialData ? 'Confirm trip details' : 'Log manual trip'}</span>
              <span className="hidden md:inline">{editingTrip ? 'Edit Trip' : initialData ? 'Confirm Trip Details' : 'Log Manual Trip'}</span>
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {editingTrip ? (
                <>
                  <span className="md:hidden">Update any field and save.</span>
                  <span className="hidden md:inline">{`Editing trip ${editingTrip.id?.slice(0, 12)}… — update any fields and save.`}</span>
                </>
              ) : initialData
                ? 'Review and confirm the details of your recorded trip.'
                : 'Record a completed trip or log a cancelled trip for tracking.'}
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-y-contain px-6 py-4 [scrollbar-gutter:stable]">
          
          {/* Admin: Driver Selector */}
          {isAdmin && (
            <div className="space-y-2">
              <Label>Select Driver</Label>
              <Select value={selectedDriverId} onValueChange={setSelectedDriverId}>
                <SelectTrigger className="data-[size=default]:h-[52px] md:data-[size=default]:h-11">
                  <SelectValue placeholder="Search or select a driver" />
                </SelectTrigger>
                <SelectContent>
                  {drivers.map(d => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Date & Time Row - Only show for manual entries */}
          {!formData.isLiveRecorded && (
            <div className="space-y-4">
              {/* Date - full width */}
              <div className="space-y-2">
                <Label>Date</Label>
                <div className="relative">
                  <CalendarIcon className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
                  <Input 
                    type="date" 
                    className="pl-9"
                    value={formData.date}
                    onChange={(e) => handleInputChange('date', e.target.value)}
                    required
                  />
                </div>
              </div>
              {/* Pickup Time & Dropoff Time */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Pickup Time</Label>
                  <div className="relative">
                    <Clock className="absolute left-2.5 top-2.5 h-4 w-4 text-emerald-500" />
                    <Input 
                      type="time" 
                      className="pl-9"
                      value={formData.time}
                      onChange={(e) => {
                        handleInputChange('time', e.target.value);
                        // Auto-calc duration if both times set
                        if (formData.endTime && e.target.value) {
                          const [sh, sm] = e.target.value.split(':').map(Number);
                          const [eh, em] = formData.endTime.split(':').map(Number);
                          let diff = (eh * 60 + em) - (sh * 60 + sm);
                          if (diff < 0) diff += 24 * 60; // crosses midnight
                          handleInputChange('duration', diff);
                        }
                      }}
                      required
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Dropoff Time</Label>
                  <div className="relative">
                    <Clock className="absolute left-2.5 top-2.5 h-4 w-4 text-rose-400" />
                    <Input 
                      type="time" 
                      className="pl-9"
                      value={formData.endTime || ''}
                      onChange={(e) => {
                        handleInputChange('endTime', e.target.value);
                        // Auto-calc duration if both times set
                        if (formData.time && e.target.value) {
                          const [sh, sm] = formData.time.split(':').map(Number);
                          const [eh, em] = e.target.value.split(':').map(Number);
                          let diff = (eh * 60 + em) - (sh * 60 + sm);
                          if (diff < 0) diff += 24 * 60; // crosses midnight
                          handleInputChange('duration', diff);
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
              {/* Duration hint */}
              {formData.duration && formData.duration > 0 && (
                <p className="text-[10px] text-emerald-600 font-medium text-right -mt-2">
                  ⏱ Duration: {Math.floor(formData.duration / 60) > 0 ? `${Math.floor(formData.duration / 60)}h ` : ''}{formData.duration % 60} min
                </p>
              )}
            </div>
          )}

          {/* Vehicle & Distance Row */}
          <div className="grid grid-cols-2 gap-4">
            {/* Show Vehicle Selector ONLY if Admin, or if defaultVehicleId is not set but we want to show current status */}
            {/* Since we want to hide it for drivers as per instructions: */}
            {isAdmin ? (
               <div className="space-y-2">
                 <Label>Vehicle</Label>
                 <Select 
                   value={formData.vehicleId} 
                   onValueChange={(val) => handleInputChange('vehicleId', val)}
                 >
                   <SelectTrigger className="data-[size=default]:h-[52px] md:data-[size=default]:h-11">
                     <div className="flex items-center gap-2">
                        <Car className="h-4 w-4 text-slate-500" />
                        <SelectValue placeholder="Select Vehicle" />
                     </div>
                   </SelectTrigger>
                   <SelectContent>
                     {vehicles.length > 0 ? (
                       vehicles.map(v => (
                         <SelectItem key={v.id} value={v.id}>{v.plate}</SelectItem>
                       ))
                     ) : (
                       <SelectItem value="none" disabled>No vehicles available</SelectItem>
                     )}
                   </SelectContent>
                 </Select>
               </div>
            ) : (
               /* Hidden field for layout balance, or just span 2 cols? Let's just render the Distance input. */
               /* Actually, we need to show Distance. If Vehicle is hidden, Distance can take full width or 1/2 width. */
               /* Let's make Distance take full width if Vehicle is hidden, or 1/2 width with empty space. */
               /* Better UX: Just show Distance. */
               <></>
            )}

            {/* Distance Input - Hidden for Live Trips */}
            {!formData.isLiveRecorded && (
              <div className={isAdmin ? "space-y-2" : "space-y-2 col-span-2"}>
                <Label className="flex items-center gap-2">
                   Distance (km)
                   {isCalculatingDistance && <Loader2 className="h-3 w-3 animate-spin text-indigo-600" />}
                </Label>
                <div className="relative">
                  <Route className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
                  <Input 
                    type="number" 
                    min="0" 
                    step="0.01"
                    className="pl-9"
                    placeholder="0.00"
                    value={Number.isFinite(formData.distance) ? formData.distance : ''}
                    onChange={handleDistanceChange}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Platform & Payment Method Row */}
          <div className="grid grid-cols-2 gap-4">
            {!formData.isLiveRecorded && (
              <div className="space-y-2">
                <Label>Platform</Label>
                <Select 
                  value={formData.platform} 
                  onValueChange={(val: any) => handleInputChange('platform', val)}
                >
                  <SelectTrigger className="data-[size=default]:h-[52px] md:data-[size=default]:h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="InDrive">InDrive (Manual)</SelectItem>
                    <SelectItem value="Uber">Uber (Manual)</SelectItem>
                    <SelectItem value="Roam">Roam (Manual)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className={formData.isLiveRecorded ? "col-span-2 space-y-2" : "space-y-2"}>
              <Label>Payment Method</Label>
              <Select 
                value={formData.paymentMethod} 
                onValueChange={(val: any) => handleInputChange('paymentMethod', val)}
              >
                <SelectTrigger className="data-[size=default]:h-[52px] md:data-[size=default]:h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Cash">Cash (driver holds cash)</SelectItem>
                  <SelectItem value="Card">Card / Digital (not cash owed)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[10px] text-slate-500">
                Pick carefully — Card / Digital never counts toward Cash Owed. Only Cash trips create cash risk.
              </p>
            </div>
          </div>

          {/* InDrive Service Category Toggle — only shown when platform is InDrive */}
          {formData.platform === 'InDrive' && !formData.isLiveRecorded && (
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                Service Type
                <Package className="h-3.5 w-3.5 text-slate-400" />
              </Label>
              <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleInputChange('serviceCategory', 'ride')}
                  className={`flex-1 px-3 py-2 text-sm font-medium transition-colors ${
                    (!formData.serviceCategory || formData.serviceCategory === 'ride')
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  🚗 Ride
                </button>
                <button
                  type="button"
                  onClick={() => handleInputChange('serviceCategory', 'courier')}
                  className={`flex-1 px-3 py-2 text-sm font-medium transition-colors border-l border-slate-200 dark:border-slate-700 ${
                    formData.serviceCategory === 'courier'
                      ? 'bg-amber-500 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  📦 Courier
                </button>
              </div>
              {formData.serviceCategory === 'courier' && (
                <p className="text-[10px] text-amber-600 font-medium">
                  This trip will be tagged as an InDrive Courier delivery.
                </p>
              )}
            </div>
          )}

          {/* Trip Status */}
          <div className="space-y-2">
            <Label>Trip Status</Label>
            <Select
              value={formData.tripStatus || 'Completed'}
              onValueChange={(val: 'Completed' | 'Cancelled') => {
                handleInputChange('tripStatus', val);
                // Clear cancellation fields when switching back to Completed
                if (val === 'Completed') {
                  handleInputChange('cancelledBy', undefined);
                  handleInputChange('cancellationReason', undefined);
                  handleInputChange('cancellationFee', undefined);
                }
              }}
            >
              <SelectTrigger className="data-[size=default]:h-[52px] md:data-[size=default]:h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Completed">Completed</SelectItem>
                <SelectItem value="Cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Cancellation Details — only shown when status is Cancelled */}
          {formData.tripStatus === 'Cancelled' && (
            <div className="space-y-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20 p-3">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
                <XCircle className="h-4 w-4" />
                <span className="text-sm font-semibold">Cancellation Details</span>
              </div>

              {/* Cancelled By */}
              <div className="space-y-1.5">
                <Label className="text-xs">Cancelled By *</Label>
                <Select
                  value={formData.cancelledBy || ''}
                  onValueChange={(val: 'rider' | 'driver') => {
                    handleInputChange('cancelledBy', val);
                    handleInputChange('cancellationReason', undefined); // Reset reason when switching
                  }}
                >
                  <SelectTrigger className="data-[size=default]:h-[52px] md:data-[size=default]:h-11">
                    <SelectValue placeholder="Who cancelled?" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="rider">Rider Cancelled</SelectItem>
                    <SelectItem value="driver">Driver Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Cancellation Reason */}
              {formData.cancelledBy && (
                <div className="space-y-1.5">
                  <Label className="text-xs">Reason</Label>
                  <Select
                    value={formData.cancellationReason || ''}
                    onValueChange={(val) => handleInputChange('cancellationReason', val)}
                  >
                    <SelectTrigger className="data-[size=default]:h-[52px] md:data-[size=default]:h-11">
                      <SelectValue placeholder="Select a reason" />
                    </SelectTrigger>
                    <SelectContent>
                      {formData.cancelledBy === 'rider' ? (
                        <>
                          <SelectItem value="Rider no-show">Rider no-show</SelectItem>
                          <SelectItem value="Rider changed mind">Rider changed mind</SelectItem>
                          <SelectItem value="Rider found another ride">Rider found another ride</SelectItem>
                          <SelectItem value="Rider entered wrong pickup">Rider entered wrong pickup</SelectItem>
                          <SelectItem value="Wait time too long">Wait time too long</SelectItem>
                          <SelectItem value="Price disagreement">Price disagreement</SelectItem>
                          <SelectItem value="Other (Rider)">Other</SelectItem>
                        </>
                      ) : (
                        <>
                          <SelectItem value="Cannot find rider">Cannot find rider</SelectItem>
                          <SelectItem value="Unsafe pickup location">Unsafe pickup location</SelectItem>
                          <SelectItem value="Vehicle issue">Vehicle issue</SelectItem>
                          <SelectItem value="Too far from pickup">Too far from pickup</SelectItem>
                          <SelectItem value="Rider requested cancellation">Rider asked to cancel</SelectItem>
                          <SelectItem value="Route issue">Route/traffic issue</SelectItem>
                          <SelectItem value="Other (Driver)">Other</SelectItem>
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Cancellation Fee (optional) */}
              <div className="space-y-1.5">
                <Label className="text-xs">Cancellation Fee Collected (optional)</Label>
                <div className="relative">
                  <DollarSign className="absolute left-2.5 top-2.5 h-4 w-4 text-rose-400" />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    className="pl-9"
                    placeholder="0.00"
                    value={formData.cancellationFee || ''}
                    onChange={(e) => handleInputChange('cancellationFee', parseFloat(e.target.value) || 0)}
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  If a cancellation fee was charged to the rider that you received, enter it here. Leave at 0 if no fee was collected.
                </p>
              </div>
            </div>
          )}

          {/* Estimated Fare for cancelled trips — used for loss calculation */}
          {formData.tripStatus === 'Cancelled' && (
            <div className="space-y-1.5">
              <Label className="text-xs">Estimated Fare (optional)</Label>
              <div className="relative">
                <DollarSign className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  className="pl-9"
                  placeholder="0.00"
                  value={formData.amount || ''}
                  onChange={(e) => handleInputChange('amount', parseFloat(e.target.value) || 0)}
                />
              </div>
              <p className="text-[10px] text-slate-500">
                What the trip would have earned if completed. Used to calculate estimated revenue loss.
              </p>
            </div>
          )}

          {/* Amount Row — only for Completed trips */}
          {formData.tripStatus !== 'Cancelled' && (
          <>
          {formData.platform === 'InDrive' && !formData.isLiveRecorded ? (
            /* InDrive: Two input fields (Profit + Net Income) with auto-calculated fee breakdown */
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                {/* Profit (Fare Collected) */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Fare</Label>
                  <div className="relative">
                    <DollarSign className="absolute left-2.5 top-2.5 h-4 w-4 text-emerald-600" />
                    <Input 
                      type="number" 
                      min="0" 
                      step="0.01"
                      className="pl-9 font-medium"
                      placeholder="0.00"
                      value={formData.amount || ''}
                      onChange={(e) => {
                        const profit = parseFloat(e.target.value) || 0;
                        setFormData(prev => {
                          const net = prev.indriveNetIncome || 0;
                          const fee = profit > 0 && net > 0 ? profit - net : undefined;
                          const feePct = profit > 0 && fee !== undefined && fee > 0 ? (fee / profit) * 100 : undefined;
                          return {
                            ...prev,
                            // The fee is worked out again from fare − net, so an old bonus part no longer applies.
                            indriveBonusFee: undefined,
                            amount: profit,
                            indriveServiceFee: fee !== undefined && fee >= 0 ? parseFloat(fee.toFixed(2)) : undefined,
                            indriveServiceFeePercent: feePct !== undefined ? parseFloat(feePct.toFixed(2)) : undefined,
                          };
                        });
                      }}
                      required
                    />
                  </div>
                  <p className="text-[10px] text-slate-400">What the passenger paid</p>
                </div>
                {/* Net Income (Driver Keeps) */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Net Income</Label>
                  <div className="relative">
                    <DollarSign className="absolute left-2.5 top-2.5 h-4 w-4 text-blue-500" />
                    <Input 
                      type="number" 
                      min="0" 
                      step="0.01"
                      className="pl-9 font-medium"
                      placeholder="0.00"
                      value={formData.indriveNetIncome || ''}
                      onChange={(e) => {
                        const net = parseFloat(e.target.value) || 0;
                        setFormData(prev => {
                          const profit = prev.amount || 0;
                          const fee = profit > 0 && net > 0 ? profit - net : undefined;
                          const feePct = profit > 0 && fee !== undefined && fee > 0 ? (fee / profit) * 100 : undefined;
                          return {
                            ...prev,
                            // The fee is worked out again from fare − net, so an old bonus part no longer applies.
                            indriveBonusFee: undefined,
                            indriveNetIncome: net,
                            indriveServiceFee: fee !== undefined && fee >= 0 ? parseFloat(fee.toFixed(2)) : undefined,
                            indriveServiceFeePercent: feePct !== undefined ? parseFloat(feePct.toFixed(2)) : undefined,
                          };
                        });
                      }}
                      required
                    />
                  </div>
                  <p className="text-[10px] text-slate-400">What InDrive says you keep</p>
                </div>
              </div>
              
              {/* Auto-calculated fee breakdown */}
              {formData.amount > 0 && formData.indriveNetIncome && formData.indriveNetIncome > 0 && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Info className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">InDrive Fee Breakdown</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Service Fee</p>
                      <p className="text-sm font-bold text-amber-700 dark:text-amber-300">
                        ${(formData.indriveServiceFee ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                      <p className="text-[9px] text-slate-400 dark:text-slate-500">
                        {formData.paymentMethod === 'Cash' ? 'From InDrive Balance' : 'Kept by InDrive'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">Fee Rate</p>
                      <p className="text-sm font-bold text-amber-700 dark:text-amber-300">
                        {(formData.indriveServiceFeePercent ?? 0).toFixed(2)}%
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">You Keep</p>
                      <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        ${formData.indriveNetIncome.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                    </div>
                  </div>
                  {/* Warning if net income > profit */}
                  {formData.indriveNetIncome > formData.amount && (
                    <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium mt-1.5 text-center">
                      Net income cannot exceed the fare — please double-check your numbers.
                    </p>
                  )}
                </div>
              )}
              {formData.paymentMethod === 'Cash' && (
                <p className="text-[10px] text-emerald-600 font-medium text-right">
                  {formData.indriveServiceFee && formData.indriveServiceFee > 0
                    ? `* You collect ${jmd(formData.amount || 0)} cash from passenger. InDrive deducts ${jmd(formData.indriveServiceFee)} fee from your InDrive Balance.`
                    : `* Driver collects the full fare (${jmd(formData.amount || 0)}) as cash`
                  }
                </p>
              )}
              {formData.paymentMethod === 'Card' && (
                <p className="text-[10px] text-indigo-600 font-medium text-right">
                  {formData.indriveNetIncome && formData.indriveNetIncome > 0
                    ? `* InDrive collects ${jmd(formData.amount || 0)} from passenger and pays you ${jmd(formData.indriveNetIncome)} after deducting their fee.`
                    : `* InDrive collects payment and pays you after deducting their fee`
                  }
                </p>
              )}
            </div>
          ) : (
            /* Non-InDrive platforms: Original single Earnings Amount field */
            <div className="space-y-2">
              <Label>Earnings Amount</Label>
              <div className="relative">
                <DollarSign className="absolute left-2.5 top-2.5 h-4 w-4 text-emerald-600" />
                <Input 
                  type="number" 
                  min="0" 
                  step="0.01"
                  className="pl-9 font-medium"
                  placeholder="0.00"
                  value={formData.amount || ''}
                  onChange={(e) => handleInputChange('amount', parseFloat(e.target.value))}
                  required
                />
              </div>
              {formData.paymentMethod === 'Cash' && (
                <p className="text-[10px] text-emerald-600 font-medium text-right mt-1">
                  * Driver collects this amount as cash
                </p>
              )}
            </div>
          )}
          </>
          )}

          {/* Locations - Hidden for Live Trips */}
          {!formData.isLiveRecorded && (
            <div className="space-y-2">
              <Label>Locations (Optional)</Label>
              <div className="grid grid-cols-1 gap-2">
                {/* Pickup Location */}
                <div className="relative">
                   <MapPin className="absolute left-2.5 top-2.5 h-4 w-4 text-emerald-500 z-10" />
                   <LocationInput 
                      placeholder="Pickup Location" 
                      className="pl-9 text-sm"
                      value={formData.pickupLocation}
                      onChange={(e) => handleInputChange('pickupLocation', e.target.value)}
                      onAddressSelect={(addr, lat, lon) => {
                        handleInputChange('pickupLocation', addr);
                        if (lat && lon) {
                          setPickupCoords({ lat, lon });
                          handleInputChange('pickupCoords', { lat, lon });
                        }
                      }}
                      showLocationButton={true}
                   />
                </div>

                {/* Intermediate Stops */}
                {intermediateStops.map((stop, idx) => (
                  <div key={stop.id} className="relative flex items-center gap-1">
                    <div className="relative flex-1">
                      <MapPin className="absolute left-2.5 top-2.5 h-4 w-4 text-amber-500 z-10" />
                      <LocationInput
                        placeholder={`Stop ${idx + 1}`}
                        className="pl-9 text-sm"
                        value={stop.address}
                        onChange={(e) => updateIntermediateStop(stop.id, e.target.value)}
                        onAddressSelect={(addr, lat, lon) => {
                          updateIntermediateStop(stop.id, addr, lat && lon ? { lat, lon } : undefined);
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeIntermediateStop(stop.id)}
                      className="shrink-0 p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-md transition-colors"
                      title="Remove stop"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}

                {/* Add Stop Button */}
                <button
                  type="button"
                  onClick={addIntermediateStop}
                  className="flex items-center gap-1.5 text-xs text-indigo-600 hover:text-indigo-700 font-medium py-1 px-2 rounded-md hover:bg-indigo-50 transition-colors self-start"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Stop
                </button>

                {/* Dropoff Location */}
                <div className="relative">
                   <MapPin className="absolute left-2.5 top-2.5 h-4 w-4 text-rose-500 z-10" />
                   <LocationInput 
                      placeholder="Dropoff Location" 
                      className="pl-9 text-sm"
                      value={formData.dropoffLocation}
                      onChange={(e) => handleInputChange('dropoffLocation', e.target.value)}
                      onAddressSelect={(addr, lat, lon) => {
                        handleInputChange('dropoffLocation', addr);
                        if (lat && lon) {
                          setDropoffCoords({ lat, lon });
                          handleInputChange('dropoffCoords', { lat, lon });
                        }
                      }}
                      showNavigationButton={!!formData.dropoffLocation}
                      onNavigateClick={handleOpenNavigation}
                   />
                </div>
              </div>
            </div>
          )}

          {/* Map: fixed max height + clip so Leaflet never spills past the dialog */}
          {!formData.isLiveRecorded && ((formData.route && formData.route.length > 0) || (pickupCoords && dropoffCoords)) && (
            <div
              className="relative isolate z-0 my-2 h-[min(200px,38dvh)] max-h-[240px] min-h-[140px] w-full shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-600 dark:bg-slate-900/40"
              style={{ contain: 'layout paint' }}
            >
              <LeafletMap
                route={formData.route || []}
                startMarker={pickupCoords}
                endMarker={dropoffCoords}
                height="100%"
              />
            </div>
          )}

          {/* Stops Summary */}
          {formData.stops && formData.stops.length > 0 && (
             <div className="space-y-2">
                <div className="flex justify-between items-center px-1">
                  <Label>Trip Summary</Label>
                  {formData.totalWaitTime !== undefined && formData.totalWaitTime > 0 && (
                     <div className={`text-xs font-bold px-2 py-0.5 rounded border ${formData.totalWaitTime > 120 ? 'text-red-600 bg-red-50 border-red-100' : 'text-slate-600 bg-slate-50 border-slate-200'}`}>
                        Wait: {Math.floor(formData.totalWaitTime / 60)}m {formData.totalWaitTime % 60}s
                     </div>
                  )}
                </div>
                <div className="-mt-2">
                   <StopList stops={formData.stops} />
                </div>
             </div>
          )}

          {/* Notes */}
          <div className="space-y-2">
            <Label>Notes</Label>
            <Textarea 
              placeholder="Add details about this trip..." 
              className="h-20 resize-none"
              value={formData.notes}
              onChange={(e) => handleInputChange('notes', e.target.value)}
            />
          </div>

          </div>
          <div className="relative z-10 shrink-0 border-t border-slate-200 bg-background px-6 py-4 dark:border-slate-700 max-md:px-5 max-md:pb-[max(16px,var(--safe-b))]">
            <ResponsiveDialogFooter className="gap-2 p-0 sm:justify-end max-md:!flex-row max-md:gap-3">
              <Button
                type="button"
                variant="outline"
                className="max-md:h-[52px] max-md:flex-1 max-md:rounded-[14px] max-md:border-[1.5px] max-md:text-[15px] max-md:font-semibold"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-indigo-600 hover:bg-indigo-700 max-md:h-[52px] max-md:flex-1 max-md:rounded-[14px] max-md:bg-gradient-to-r max-md:from-[#4f46e5] max-md:to-[#0ea5e9] max-md:text-[15px] max-md:font-semibold"
                disabled={
                  loading ||
                  (isAdmin && !selectedDriverId) ||
                  (formData.tripStatus === 'Cancelled'
                    ? !formData.cancelledBy
                    : (
                        !formData.amount || formData.amount <= 0 ||
                        (formData.platform === 'InDrive' && !formData.isLiveRecorded && (!formData.indriveNetIncome || formData.indriveNetIncome > formData.amount))
                      )
                  )
                }
              >
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                <span className='md:hidden'>{editingTrip ? 'Save changes' : formData.tripStatus === 'Cancelled' ? 'Log cancelled trip' : 'Save trip'}</span><span className='hidden md:inline'>{editingTrip ? 'Save Changes' : formData.tripStatus === 'Cancelled' ? 'Log Cancelled Trip' : 'Save Trip'}</span>
              </Button>
            </ResponsiveDialogFooter>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}