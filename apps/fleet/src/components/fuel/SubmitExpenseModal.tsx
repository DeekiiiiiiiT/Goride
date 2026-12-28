import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import { Upload, X, Loader2, MapPin, Plus, Trash2, ListFilter, FileText, Copy, AlertTriangle, Clock, Sparkles, Wand2, Building2, Camera, CreditCard } from 'lucide-react';
import { toast } from "sonner";
import { api } from '../../services/api';
import { uploadEvidenceFile } from '../../services/uploadEvidence';
import { EvidenceRetentionNotice } from '../evidence/EvidenceRetentionNotice';
import { aiVerificationService, AiShareUsedError, AIReceiptResult } from '../../services/aiVerificationService';
import { AIExtractionReview } from './AIExtractionReview';
import { searchAddress, AddressResult, debounce } from '../../utils/locationService';
import { cn } from "../ui/utils";
import { fuelService } from '../../services/fuelService';
import { FuelCalculationService } from '../../services/fuelCalculationService';
import { StationProfile } from '../../types/station';
import { useQuery } from '@tanstack/react-query';
import type { FuelCard } from '../../types/fuel';
import { findActiveFuelCardForSession } from '../../utils/fuelCardMatch';
import { validateGasCardCreateGates } from '../../utils/gasCardCreateGates';
import {
    asGasCardAnchorSavePayload,
    buildGasCardOdometerAnchor,
} from '../../utils/buildGasCardOdometerAnchor';
import { CompanyPaidFromPicker } from './CompanyPaidFromPicker';
import { companyPaidFromOf, type CompanyPaidFrom } from '../../utils/fuelPaymentSource';

/** Every way an older claim may have stored "paid with the gas card". */
const GAS_CARD_SAVED_VALUES = new Set(['company_card', 'Gas_Card', 'Gas Card']);

interface SubmitExpenseModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (data: any, shouldRefresh?: boolean) => Promise<void>;
    drivers: any[];
    vehicles: any[];
    initialData?: any;
    /** When true on create cash path, submit becomes Save & Approve (one-step). */
    canApproveFuel?: boolean;
}

export function SubmitExpenseModal({ isOpen, onClose, onSave, drivers, vehicles, initialData, canApproveFuel = false }: SubmitExpenseModalProps) {
    // Phase 5: Use React Query for parent companies caching
    const { data: parentCompaniesData = [] } = useQuery({
        queryKey: ['parentCompanies'],
        queryFn: () => fuelService.getParentCompanies(),
        staleTime: 5 * 60 * 1000, // 5 minutes
        gcTime: 10 * 60 * 1000, // 10 minutes
        refetchOnWindowFocus: false,
        refetchOnMount: false,
        enabled: isOpen,
    });

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [activeTab, setActiveTab] = useState("single");
    const [isUploading, setIsUploading] = useState(false);
    const [isUploadingOdoPhoto, setIsUploadingOdoPhoto] = useState(false);
    /** Inventory cards — resolve Active gas card like live driver fueling */
    const [fuelCards, setFuelCards] = useState<FuelCard[]>([]);
    const [assignedGasCard, setAssignedGasCard] = useState<FuelCard | null>(null);
    const [gasCardLookupDone, setGasCardLookupDone] = useState(false);
    
    // AI Review Workflow (Phase 2 Step 2.3)
    const [aiReviewData, setAiReviewData] = useState<{ index: number, result: AIReceiptResult, image: string } | null>(null);

    // --- Verified Station Data for Brand → Station cascade ---
    const [verifiedStations, setVerifiedStations] = useState<StationProfile[]>([]);
    const [stationsLoading, setStationsLoading] = useState(false);
    const [parentCompanies, setParentCompanies] = useState<string[]>([]);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        setStationsLoading(true);
        // Phase 5: Only fetch stations, parent companies come from React Query cache
        Promise.all([
            fuelService.getStations(),
            fuelService.getFuelCards().catch(() => [] as FuelCard[]),
        ])
            .then(([allStations, cards]) => {
                if (cancelled) return;
                const verified = (allStations as StationProfile[]).filter((s) => s.status === 'verified');
                setVerifiedStations(verified);
                setFuelCards(cards || []);
                
                // Phase 5: Use cached parent companies from React Query
                const companyNames = (parentCompaniesData || [])
                    .map((c: any) => c.name)
                    .filter(Boolean)
                    .sort() as string[];
                setParentCompanies(companyNames);
            })
            .catch((err) => {
                console.error('Failed to fetch stations/parent companies:', err);
                if (!cancelled) {
                    setVerifiedStations([]);
                    setParentCompanies([]);
                    setFuelCards([]);
                }
            })
            .finally(() => {
                if (!cancelled) setStationsLoading(false);
            });
        return () => { cancelled = true; };
    }, [isOpen, parentCompaniesData]);

    // Use parent companies as the single source of truth for brand list
    const uniqueBrands = useMemo(() => {
        return parentCompanies;
    }, [parentCompanies]);

    // Get verified stations filtered by a specific brand
    const getStationsForBrand = useCallback((brand: string): StationProfile[] => {
        if (!brand) return [];
        return verifiedStations
            .filter(s => s.brand === brand)
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [verifiedStations]);

    const getLocalDateString = () => {
        const d = new Date();
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };


    const [commonData, setCommonData] = useState<{
        driverId: string;
        vehicleId: string;
        date: string;
        paymentSource: string;
        /** Only used when paymentSource is petty_cash (Company paid). */
        companyPaidFrom?: CompanyPaidFrom;
    }>({
        driverId: '',
        vehicleId: '',
        date: '',
        paymentSource: 'driver_cash',
    });

    const isGasCard = commonData.paymentSource === 'company_card';
    const isRideShareCash = commonData.paymentSource === 'rideshare_cash';

    // Resolve Active inventory card (vehicle first, then driver) — matches live Gas Card path
    useEffect(() => {
        if (!isOpen || !isGasCard) {
            setAssignedGasCard(null);
            setGasCardLookupDone(!isGasCard);
            return;
        }
        const card =
            findActiveFuelCardForSession(fuelCards, {
                vehicleId: commonData.vehicleId,
                driverId: commonData.driverId,
            }) || null;
        setAssignedGasCard(card);
        setGasCardLookupDone(true);
    }, [isOpen, isGasCard, fuelCards, commonData.vehicleId, commonData.driverId]);

    const [entries, setEntries] = useState<any[]>([{
        id: crypto.randomUUID(),
        date: '',
        time: '',
        amount: '',
        pricePerLiter: '',
        odometer: '',
        liters: '',
        notes: '',
        receiptUrl: '',
        odometerImageUrl: '',
        stationName: '',
        stationLocation: '',
        matchedStationId: '',
        paymentSource: '',
        isFlagged: false,
        flagReason: undefined, 
    }]);

    const addEntry = () => {
        setEntries(prev => [...prev, {
            id: crypto.randomUUID(),
            date: commonData.date,
            time: '',
            amount: '',
            pricePerLiter: entries[entries.length - 1]?.pricePerLiter || '',
            odometer: '',
            liters: '',
            notes: '',
            receiptUrl: '',
            odometerImageUrl: '',
            stationName: entries[entries.length - 1]?.stationName || '',
            stationLocation: '',
            matchedStationId: '',
            paymentSource: '',
            isFlagged: false,
        }]);
    };

    const removeEntry = (index: number) => {
        if (entries.length <= 1) return;
        setEntries(prev => prev.filter((_, i) => i !== index));
    };

    const duplicateEntry = (index: number) => {
        const entry = entries[index];
        const newEntry = {
            ...entry,
            id: crypto.randomUUID(),
            receiptUrl: '',
            amount: '',
            notes: '',
            isFlagged: false,
            flagReason: undefined
        };
        const newEntries = [...entries];
        newEntries.splice(index + 1, 0, newEntry);
        setEntries(newEntries);
    };

    useEffect(() => {
        if (isOpen && initialData) {
            setActiveTab("single");
            const formattedDate = initialData.date ? initialData.date.split('T')[0] : '';
            setCommonData({
                driverId: initialData.driverId || '',
                vehicleId: initialData.vehicleId || '',
                date: formattedDate,
                // Older claims may say Gas_Card / Gas Card; show them as the one Gas Card choice.
                paymentSource: GAS_CARD_SAVED_VALUES.has(String(initialData.metadata?.paymentSource || ''))
                    ? 'company_card'
                    : initialData.metadata?.paymentSource || 'driver_cash',
                companyPaidFrom: companyPaidFromOf(initialData),
            });
            setEntries([{
                id: initialData.id || crypto.randomUUID(),
                date: formattedDate,
                time: initialData.time || '',
                amount: initialData.amount ? Math.abs(initialData.metadata?.totalCost || initialData.amount).toString() : '',
                pricePerLiter: initialData.metadata?.pricePerLiter ? initialData.metadata.pricePerLiter.toString() : '',
                odometer: initialData.odometer ? initialData.odometer.toString() : '',
                liters: initialData.quantity ? initialData.quantity.toString() : '',
                notes: initialData.description || '',
                receiptUrl: initialData.receiptUrl || '',
                odometerImageUrl: initialData.odometerImageUrl || '',
                stationName: initialData.vendor || '',
                stationLocation: initialData.metadata?.stationLocation || '',
                matchedStationId: initialData.matchedStationId || initialData.metadata?.matchedStationId || '',
                paymentSource: initialData.metadata?.paymentSource || '',
                isFlagged: initialData.metadata?.isFlagged || false,
                flagReason: initialData.metadata?.flagReason,
            }]);
        } else if (isOpen && !initialData) {
            setCommonData({
                driverId: '',
                vehicleId: '',
                date: '',
                paymentSource: 'driver_cash',
            });
            setEntries([{
                id: crypto.randomUUID(),
                date: '',
                time: '',
                amount: '',
                pricePerLiter: '',
                odometer: '',
                liters: '',
                notes: '',
                receiptUrl: '',
                odometerImageUrl: '',
                stationName: '',
                stationLocation: '',
                matchedStationId: '',
                isFlagged: false,
            }]);
        }
    }, [isOpen, initialData]);

    const [suggestions, setSuggestions] = useState<AddressResult[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const wrapperRef = useRef<HTMLDivElement>(null);
    const [activeLocationIndex, setActiveLocationIndex] = useState<number | null>(null);

    const handleSearchAddress = useCallback(
        debounce(async (query: string) => {
            if (!query || query.length < 3) {
                setSuggestions([]);
                return;
            }
            const results = await searchAddress(query);
            setSuggestions(results);
            setShowSuggestions(true);
        }, 500),
        []
    );

    const updateEntry = (index: number, updates: any) => {
        setEntries(prev => prev.map((e, i) => i === index ? { ...e, ...updates } : e));
    };

    const handleLocationChange = (index: number, val: string) => {
        setActiveLocationIndex(index);
        updateEntry(index, { stationLocation: val, matchedStationId: '' });
        handleSearchAddress(val);
    };

    const handleSelectAddress = (index: number, address: AddressResult) => {
        updateEntry(index, { stationLocation: address.display_name });
        setShowSuggestions(false);
        setActiveLocationIndex(null);
    };

    // Handler: when a verified station is picked from the Location dropdown
    const handleVerifiedStationSelect = (index: number, stationId: string) => {
        const station = verifiedStations.find(s => s.id === stationId);
        if (station) {
            updateEntry(index, {
                stationLocation: station.address || '',
                matchedStationId: station.id,
            });
        }
    };

    // Handler: when brand changes, clear the station selection for that entry
    const handleBrandChange = (index: number, brand: string) => {
        updateEntry(index, { stationName: brand, stationLocation: '', matchedStationId: '' });
    };

    const handleAmountChange = (index: number, val: string) => {
        const updates: any = { amount: val };
        if (isRideShareCash) {
            const price = FuelCalculationService.calculatePricePerLiter(val, entries[index].liters);
            updates.pricePerLiter = price != null ? String(price) : '';
        } else {
            const price = entries[index].pricePerLiter;
            if (price && val) {
                updates.liters = (parseFloat(val) / parseFloat(price)).toFixed(2);
            }
        }
        updateEntry(index, updates);
    };

    const handleLitersChange = (index: number, val: string) => {
        const updates: any = { liters: val };
        if (isRideShareCash) {
            const price = FuelCalculationService.calculatePricePerLiter(entries[index].amount, val);
            updates.pricePerLiter = price != null ? String(price) : '';
        }
        updateEntry(index, updates);
    };

    const handlePriceChange = (index: number, val: string) => {
        const updates: any = { pricePerLiter: val };
        const amount = entries[index].amount;
        if (amount && val) {
            updates.liters = (parseFloat(amount) / parseFloat(val)).toFixed(2);
        }
        updateEntry(index, updates);
    };

    const handleFileUpload = async (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setIsUploading(true);
        try {
            const previewUrl = URL.createObjectURL(file);
            updateEntry(index, { receiptUrl: previewUrl, pendingReceiptFile: file });
            toast.success("Receipt ready — will upload on submit");

            const reader = new FileReader();
            reader.onloadend = async () => {
                const base64 = reader.result as string;
                try {
                    toast.info("Gemini Vision is scanning receipt...");
                    const aiResult = await aiVerificationService.processReceipt(base64);
                    if (aiResult) {
                        setAiReviewData({ index, result: aiResult, image: base64 });
                    }
                } catch (err) {
                    console.error("AI Scan failed", err);
                    toast.error(err instanceof AiShareUsedError ? err.message : "AI scan failed. Please enter details manually.");
                }
            };
            reader.readAsDataURL(file);
        } catch (error) {
            toast.error("Failed to process receipt");
        } finally {
            setIsUploading(false);
        }
    };

    // Odometer photo — deferred upload until submit (no orphan files from abandoned scans)
    const handleOdometerPhotoUpload = async (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setIsUploadingOdoPhoto(true);
        try {
            const previewUrl = URL.createObjectURL(file);
            updateEntry(index, { odometerImageUrl: previewUrl, pendingOdometerFile: file });
            toast.success("Odometer photo ready — will upload on submit");
        } catch (error) {
            toast.error("Failed to process odometer photo");
        } finally {
            setIsUploadingOdoPhoto(false);
        }
    };

    const handleConfirmAI = (data: Partial<AIReceiptResult>) => {
        if (!aiReviewData) return;
        const index = aiReviewData.index;
        const updates: any = {};
        if (data.odometer) updates.odometer = data.odometer.toString();
        if (data.amount) updates.amount = data.amount.toString();
        if (data.liters) updates.liters = data.liters.toString();
        const amt = data.amount ?? parseFloat(entries[index].amount);
        const lts = data.liters ?? parseFloat(entries[index].liters);
        if (isRideShareCash) {
            const price = FuelCalculationService.calculatePricePerLiter(amt, lts);
            if (price != null) updates.pricePerLiter = String(price);
        } else if (data.amount) {
            const currentPrice = entries[index].pricePerLiter;
            if (currentPrice) updates.liters = (data.amount / parseFloat(currentPrice)).toFixed(2);
        }
        if (data.stationName) updates.stationName = data.stationName;
        if (data.date) updates.date = data.date;

        if ((data.confidence || 0) < 0.7) {
            updates.isFlagged = true;
            updates.flagReason = "Low confidence AI extraction verified by user";
        }

        updateEntry(index, updates);
        setAiReviewData(null);
        toast.success("AI data applied");
    };

    const [isVerifying, setIsVerifying] = useState<string | null>(null);
    const verifyOdometerWithAI = async (index: number) => {
        const entry = entries[index];
        if (!entry.odometer || !commonData.vehicleId) {
            toast.error("Need odometer and vehicle to verify");
            return;
        }

        setIsVerifying(entry.id);
        try {
            const history = await api.getOdometerHistory(commonData.vehicleId);
            const sortedHistory = history.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
            const lastReading = sortedHistory[0];

            if (!lastReading) {
                 toast.info("No history found. Setting baseline.");
                 return;
            }

            const currentOdo = parseFloat(entry.odometer);
            const prevOdo = lastReading.value;
            
            if (currentOdo <= prevOdo) {
                 toast.warning("Odometer lower than previous reading");
                 updateEntry(index, { isFlagged: true, flagReason: `Lower than previous (${prevOdo})` });
                 return;
            }

            const { data: trips } = await api.getTripsFiltered({
                vehicleId: commonData.vehicleId,
                startDate: lastReading.date,
                endDate: entry.date || commonData.date || undefined 
            });

            const tripsDist = trips.reduce((sum, t) => sum + (t.distance || 0), 0);
            const entryDate = entry.date || commonData.date || new Date().toISOString().split('T')[0];
            const entryTime = entry.time || '12:00';
            const currentDateStr = `${entryDate}T${entryTime}`;
            const result = await aiVerificationService.verifyOdometer(currentOdo, prevOdo, tripsDist, lastReading.date, currentDateStr);
            
            if (result.correction && result.correction !== currentOdo) {
                toast("AI suggests correction", {
                    description: `${result.message}. Correct to ${result.correction}?`,
                    action: { label: "Correct", onClick: () => updateEntry(index, { odometer: result.correction?.toString(), isFlagged: false }) }
                });
                updateEntry(index, { isFlagged: true, flagReason: result.message });
            } else if (!result.isValid) {
                toast.warning("AI flagged reading", { description: result.message });
                updateEntry(index, { isFlagged: true, flagReason: result.message });
            } else {
                toast.success("Odometer verified");
                updateEntry(index, { isFlagged: false });
            }
        } catch (err) {
            toast.error(err instanceof AiShareUsedError ? "Checks are used up for now. Look at the reading yourself." : "Verification failed");
        } finally {
            setIsVerifying(null);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent, rowIndex: number, colIndex: number) => {
        const rows = entries.length;
        const cols = 6;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            const nextRow = Math.min(rowIndex + 1, rows - 1);
            (document.querySelector(`[data-row="${nextRow}"][data-col="${colIndex}"]`) as HTMLElement)?.focus();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            const prevRow = Math.max(rowIndex - 1, 0);
            (document.querySelector(`[data-row="${prevRow}"][data-col="${colIndex}"]`) as HTMLElement)?.focus();
        }
    };

    const handleSubmit = async () => {
        if (!commonData.driverId || !commonData.vehicleId || !commonData.date || !commonData.paymentSource) {
            toast.error("Please fill all common details");
            return;
        }

        // Gas card fills come only from Roam's card statement (21 Dec): the server refuses them.
        if (commonData.paymentSource === 'company_card') {
            toast.error("Gas card fills come from Roam's card statement, so they can't be typed in. Pick how the cash was paid instead.");
            return;
        }

        // ——— Gas Card: match live driver flow (odometer + station + card; CSV supplies money) ———
        if (commonData.paymentSource === 'company_card') {
            const gasEntries = entries.filter((e) => e.odometer && parseFloat(e.odometer) > 0);
            if (gasEntries.length === 0) {
                toast.error("Odometer reading is required");
                return;
            }

            for (const entry of gasEntries) {
                const gate = validateGasCardCreateGates({
                    assignedGasCard,
                    gasCardLookupDone,
                    matchedStationId: entry.matchedStationId,
                    odometer: entry.odometer,
                    hasOdometerPhoto: !!(entry.odometerImageUrl || entry.pendingOdometerFile),
                });
                if (!gate.ok) {
                    toast.error(gate.error);
                    return;
                }
            }

            const card = assignedGasCard;
            if (!card) {
                toast.error('No Active gas card assigned to this vehicle/driver in Card Inventory');
                return;
            }

            setIsSubmitting(true);
            try {
                const driver = drivers.find((d) => d.id === commonData.driverId);
                for (let i = 0; i < gasEntries.length; i++) {
                    const entry = gasEntries[i];
                    const isLast = i === gasEntries.length - 1;
                    let odometerImageUrl = entry.odometerImageUrl || '';
                    if (entry.pendingOdometerFile) {
                        const { url } = await uploadEvidenceFile(entry.pendingOdometerFile, {
                            evidenceType: 'odometer_proof',
                            sourceType: 'fuel_entry',
                            sourceId: entry.id,
                            retentionClass: 'ephemeral',
                            parentStatus: 'Pending',
                        });
                        odometerImageUrl = url;
                    }

                    const stationLabel =
                        verifiedStations.find((s) => s.id === entry.matchedStationId)?.name ||
                        entry.stationLocation ||
                        entry.stationName ||
                        undefined;

                    const fuelEntry = buildGasCardOdometerAnchor({
                        id: entry.id,
                        date: commonData.date || getLocalDateString(),
                        time: entry.time
                            ? (entry.time.length === 5 ? `${entry.time}:00` : entry.time)
                            : undefined,
                        cardId: card.id,
                        vehicleId: commonData.vehicleId,
                        driverId: commonData.driverId,
                        odometer: parseFloat(entry.odometer),
                        odometerImageUrl: odometerImageUrl || undefined,
                        location: stationLabel,
                        matchedStationId: entry.matchedStationId,
                        stationAddress: entry.stationLocation,
                        entrySource: 'admin-manual',
                        driverName: driver?.name,
                    });

                    await onSave(asGasCardAnchorSavePayload(fuelEntry), isLast);
                }
                toast.success("Gas Card odometer logged — waiting for Roam Fuels statement");
                onClose();
            } catch (error) {
                toast.error("Submission failed");
            } finally {
                setIsSubmitting(false);
            }
            return;
        }

        const validEntries = entries.filter(e => e.amount && parseFloat(e.amount) > 0);
        if (validEntries.length === 0) {
            toast.error("Enter at least one valid amount");
            return;
        }
        if (isRideShareCash && validEntries.some(e => !e.liters || parseFloat(e.liters) <= 0)) {
            toast.error("Enter liters for RideShare Cash");
            return;
        }

        setIsSubmitting(true);
        try {
            const driver = drivers.find(d => d.id === commonData.driverId);
            const vehicle = vehicles.find(v => v.id === commonData.vehicleId);

            for (let i = 0; i < validEntries.length; i++) {
                const entry = validEntries[i];
                const pSource = entry.paymentSource || commonData.paymentSource;
                const amountVal = parseFloat(entry.amount);
                const isLast = i === validEntries.length - 1;

                let receiptUrl = entry.receiptUrl || '';
                if (entry.pendingReceiptFile) {
                    const { url } = await uploadEvidenceFile(entry.pendingReceiptFile, {
                        evidenceType: 'fuel_receipt',
                        sourceType: 'transaction',
                        sourceId: entry.id,
                        retentionClass: 'ephemeral',
                        parentStatus: initialData?.status || 'Pending',
                    });
                    receiptUrl = url;
                }

                let odometerImageUrl = entry.odometerImageUrl || '';
                if (entry.pendingOdometerFile) {
                    const { url } = await uploadEvidenceFile(entry.pendingOdometerFile, {
                        evidenceType: 'odometer_proof',
                        sourceType: 'transaction',
                        sourceId: entry.id,
                        retentionClass: 'ephemeral',
                        parentStatus: initialData?.status || 'Pending',
                    });
                    odometerImageUrl = url;
                }

                // Cash-style admin manual = Expense debit (driver portal parity). Gas card uses anchor path above.
                const transactionData = {
                    id: entry.id,
                    date: commonData.date || entry.date || getLocalDateString(),
                    time: entry.time || '',
                    driverId: commonData.driverId,
                    driverName: driver?.name || 'Unknown Driver',
                    vehicleId: commonData.vehicleId,
                    vehiclePlate: vehicle?.licensePlate,
                    type: 'Expense',
                    // Tag source: new entry = admin-manual/bulk-import; editing a portal entry = admin-edit; editing an admin entry stays admin-manual
                    entrySource: initialData
                        ? (initialData.entrySource === 'admin-manual' || initialData.metadata?.entrySource === 'admin-manual'
                            ? 'admin-manual'
                            : 'admin-edit')
                        : (entries.length > 1 ? 'bulk-import' : 'admin-manual'),
                    category: 'Fuel',
                    description: entry.notes || 'Fuel Expense Log',
                    amount: -Math.abs(amountVal),
                    paymentMethod: pSource === 'company_card' ? 'Gas Card' : (pSource === 'petty_cash' ? 'Other' : (pSource === 'rideshare_cash' ? 'RideShare Cash' : 'Cash')),
                    status: initialData?.status || 'Pending',
                    receiptUrl,
                    odometer: entry.odometer ? parseFloat(entry.odometer) : 0,
                    odometerImageUrl: odometerImageUrl || undefined,
                    quantity: entry.liters ? parseFloat(entry.liters) : undefined,
                    vendor: entry.stationName,
                    matchedStationId: entry.matchedStationId || undefined,
                    metadata: {
                        // Preserve all existing metadata (GPS coords, AI scores, etc.) on edit
                        ...(initialData?.metadata || {}),
                        stationLocation: entry.stationLocation,
                        pricePerLiter: isRideShareCash
                            ? (FuelCalculationService.calculatePricePerLiter(amountVal, entry.liters) ?? undefined)
                            : (entry.pricePerLiter ? parseFloat(entry.pricePerLiter) : undefined),
                        source: entries.length > 1 ? 'Bulk Manual' : 'Manual',
                        entrySource: initialData
                            ? (initialData.entrySource === 'admin-manual' || initialData.metadata?.entrySource === 'admin-manual'
                                ? 'admin-manual'
                                : 'admin-edit')
                            : (entries.length > 1 ? 'bulk-import' : 'admin-manual'),
                        portal_type: 'Manual_Entry',
                        isManual: initialData ? (initialData.metadata?.isManual ?? true) : true,
                        paymentSource: pSource,
                        companyPaidFrom: pSource === 'petty_cash'
                            ? (commonData.companyPaidFrom || 'petty_cash')
                            : undefined,
                        totalCost: amountVal,
                        isFlagged: entry.isFlagged,
                        flagReason: entry.flagReason,
                        matchedStationId: entry.matchedStationId || undefined,
                        // Odometer photo stored as odometerProofUrl for evidence modal
                        odometerProofUrl: odometerImageUrl || undefined,
                        odometerMethod: entry.odometerImageUrl ? 'Admin Photo Upload' : 'Direct Entry',
                        // Preserve previous payment source so the parent can detect changes
                        previousPaymentSource: initialData?.metadata?.paymentSource || undefined,
                    },
                    isReconciled: initialData ? (initialData.isReconciled ?? false) : false,
                    // One-step approve for admin create when actor has fuel.approve
                    _saveAndApprove: Boolean(canApproveFuel && !initialData),
                };
                await (onSave as any)(transactionData, isLast);
            }
            toast.success(canApproveFuel && !initialData ? "Saved and posted to Transaction Logs" : "Submitted successfully");
            onClose();
        } catch (error) {
            toast.error("Submission failed");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className={"max-h-[92vh] overflow-y-auto rfu fuel-form rounded-[24px] border-[#e9ecf5] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-full max-md:max-w-full max-md:overflow-y-auto max-md:rounded-none max-md:border-0 " + (aiReviewData ? "sm:max-w-[800px]" : (activeTab === 'bulk' ? "sm:max-w-[1100px]" : "sm:max-w-[650px]"))}>
                <DialogHeader>
                    <div className="mr-10 flex flex-col gap-3 sm:mr-8 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <DialogTitle>
                              {aiReviewData
                                ? 'Confirm AI Extraction'
                                : initialData
                                  ? 'Edit driver claim'
                                  : 'Driver claim'}
                            </DialogTitle>
                            <DialogDescription>
                              {aiReviewData
                                ? 'Verify extracted values from Gemini Vision.'
                                : initialData
                                  ? 'Update this driver claim.'
                                  : 'Record a refuel the driver says they did. Cash claims may need approval before they appear as posted fills.'}
                            </DialogDescription>
                        </div>
                        {!initialData && !aiReviewData && (
                            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-auto">
                                <TabsList className="grid w-full grid-cols-2 sm:w-[200px]">
                                    <TabsTrigger value="single" className="flex items-center gap-1.5"><FileText className="h-3.5 w-3.5" />Single</TabsTrigger>
                                    <TabsTrigger value="bulk" className="flex items-center gap-1.5"><ListFilter className="h-3.5 w-3.5" />Bulk</TabsTrigger>
                                </TabsList>
                            </Tabs>
                        )}
                    </div>
                </DialogHeader>
                <div className="fuel-body">
                {!initialData && !aiReviewData && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 max-md:hidden">
                    Driver claim — use this when the driver says they fueled (cash / out-of-pocket).
                  </div>
                )}
                {!initialData && !aiReviewData && !isGasCard && <EvidenceRetentionNotice className="mt-2" />}

                {aiReviewData ? (
                    <AIExtractionReview 
                        image={aiReviewData.image} 
                        result={aiReviewData.result} 
                        onConfirm={handleConfirmAI} 
                        onCancel={() => setAiReviewData(null)} 
                    />
                ) : (
                    <div className="grid gap-6 py-4" ref={wrapperRef}>
                        <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 space-y-4 fuel-bare">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <div className="space-y-2">
                                    <Label className="text-xs">Driver *</Label>
                                    <Select value={commonData.driverId} onValueChange={(val) => setCommonData(prev => ({ ...prev, driverId: val }))}>
                                        <SelectTrigger className="bg-white h-9"><SelectValue placeholder="Driver" /></SelectTrigger>
                                        <SelectContent>{drivers.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label className="text-xs">Vehicle *</Label>
                                    <Select value={commonData.vehicleId} onValueChange={(val) => setCommonData(prev => ({ ...prev, vehicleId: val }))}>
                                        <SelectTrigger className="bg-white h-9"><SelectValue placeholder="Vehicle" /></SelectTrigger>
                                        <SelectContent>{vehicles.map(v => <SelectItem key={v.id} value={v.id}>{v.licensePlate}</SelectItem>)}</SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label className="text-xs">Date *</Label>
                                    <Input type="date" className="bg-white h-9" value={commonData.date} onChange={(e) => setCommonData(prev => ({ ...prev, date: e.target.value }))} />
                                </div>
                            </div>
                            <div className="pt-3 border-t border-slate-200">
                                <Label className="text-[10px] font-bold uppercase text-slate-400">Paid By *</Label>
                                <Select value={commonData.paymentSource} onValueChange={(val) => {
                                    setCommonData(prev => ({ ...prev, paymentSource: val }));
                                    // Sync payment source to all entries so it doesn't get overridden on save
                                    setEntries(prev => prev.map(e => ({ ...e, paymentSource: val })));
                                }}>
                                    <SelectTrigger className="bg-white h-9"><SelectValue /></SelectTrigger>
                                    <SelectContent className="w-72">
                                        <SelectItem value="driver_cash">
                                            <div>
                                                <span className="font-medium">Driver Cash</span>
                                                <p className="text-[10px] text-slate-400 leading-tight">Driver paid out of pocket — needs reimbursement</p>
                                            </div>
                                        </SelectItem>
                                        <SelectItem value="rideshare_cash">
                                            <div>
                                                <span className="font-medium">RideShare Cash</span>
                                                <p className="text-[10px] text-slate-400 leading-tight">Paid with cash collected from customers / fares</p>
                                            </div>
                                        </SelectItem>
                                        {/* Gas card fills come only from Roam's card statement (21 Dec);
                                            shown only for an older claim saved as one. */}
                                        {commonData.paymentSource === 'company_card' && (
                                            <SelectItem value="company_card">
                                                <div>
                                                    <span className="font-medium">Gas Card</span>
                                                    <p className="text-[10px] text-slate-400 leading-tight">Saved before gas card fills came only from Roam</p>
                                                </div>
                                            </SelectItem>
                                        )}
                                        <SelectItem value="petty_cash">
                                            <div>
                                                <span className="font-medium">Company paid</span>
                                                <p className="text-[10px] text-slate-400 leading-tight">Petty cash or the owner's own money — driver is not paid back</p>
                                            </div>
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                                {commonData.paymentSource === 'petty_cash' && (
                                    <CompanyPaidFromPicker
                                        className="mt-2"
                                        value={commonData.companyPaidFrom || 'petty_cash'}
                                        onChange={(v) => setCommonData(prev => ({ ...prev, companyPaidFrom: v }))}
                                    />
                                )}
                                {isRideShareCash && (
                                    <p className="mt-1.5 text-[10px] text-slate-500">
                                        Enter cash amount and liters from the pump — price per liter is calculated.
                                    </p>
                                )}
                                {isGasCard && (
                                    <div className={cn(
                                        "mt-2 rounded-md border px-3 py-2 text-xs flex items-start gap-2",
                                        gasCardLookupDone && !assignedGasCard
                                            ? "border-rose-200 bg-rose-50 text-rose-800"
                                            : "border-blue-200 bg-blue-50 text-blue-900"
                                    )}>
                                        <CreditCard className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                                        <div>
                                            {!gasCardLookupDone ? (
                                                <span>Looking up Card Inventory…</span>
                                            ) : assignedGasCard ? (
                                                <>
                                                    <span className="font-medium">Assigned card: </span>
                                                    <span className="font-mono">{assignedGasCard.cardNumber}</span>
                                                    <p className="text-[10px] mt-0.5 opacity-80">
                                                        No amount/receipt — CSV match fills money later.
                                                    </p>
                                                </>
                                            ) : (
                                                <span>No Active card on this vehicle/driver. Assign one in Card Inventory first.</span>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="max-h-[400px] overflow-y-auto pr-2 space-y-6 max-md:max-h-none max-md:overflow-visible max-md:pr-0">
                            {activeTab === 'single' ? (
                                <SingleForm 
                                    entry={entries[0]} 
                                    isGasCard={isGasCard}
                                    isRideShareCash={isRideShareCash}
                                    brands={uniqueBrands}
                                    getStationsForBrand={getStationsForBrand}
                                    stationsLoading={stationsLoading}
                                    onUpdate={(u: any) => updateEntry(0, u)}
                                    onBrandChange={(brand: string) => handleBrandChange(0, brand)}
                                    onVerifiedStationSelect={(stationId: string) => handleVerifiedStationSelect(0, stationId)}
                                    onAmountChange={(v: string) => handleAmountChange(0, v)}
                                    onLitersChange={(v: string) => handleLitersChange(0, v)}
                                    onPriceChange={(v: string) => handlePriceChange(0, v)}
                                    onLocationChange={(v: string) => handleLocationChange(0, v)}
                                    onSelectAddress={(a: any) => handleSelectAddress(0, a)}
                                    onFileUpload={(e: any) => handleFileUpload(0, e)}
                                    onOdometerPhotoUpload={(e: any) => handleOdometerPhotoUpload(0, e)}
                                    onAIVerify={() => verifyOdometerWithAI(0)}
                                    isUploading={isUploading}
                                    isUploadingOdoPhoto={isUploadingOdoPhoto}
                                    isVerifying={isVerifying === entries[0].id}
                                    suggestions={suggestions}
                                    showSuggestions={showSuggestions}
                                />
                            ) : (
                                <BulkTable 
                                    entries={entries} 
                                    isGasCard={isGasCard}
                                    isRideShareCash={isRideShareCash}
                                    brands={uniqueBrands}
                                    getStationsForBrand={getStationsForBrand}
                                    stationsLoading={stationsLoading}
                                    onUpdate={updateEntry}
                                    onBrandChange={handleBrandChange}
                                    onVerifiedStationSelect={handleVerifiedStationSelect}
                                    onAdd={addEntry}
                                    onRemove={removeEntry}
                                    onDuplicate={duplicateEntry}
                                    onAmountChange={handleAmountChange}
                                    onLitersChange={handleLitersChange}
                                    onPriceChange={handlePriceChange}
                                    onLocationChange={handleLocationChange}
                                    onSelectAddress={handleSelectAddress}
                                    onFileUpload={handleFileUpload}
                                    onOdometerPhotoUpload={handleOdometerPhotoUpload}
                                    onAIVerify={verifyOdometerWithAI}
                                    onKeyDown={handleKeyDown}
                                    isUploading={isUploading}
                                    isVerifying={isVerifying}
                                    suggestions={suggestions}
                                    showSuggestions={showSuggestions}
                                    activeLocationIndex={activeLocationIndex}
                                />
                            )}
                        </div>
                    </div>
                )}

                </div>
                {!aiReviewData && (
                    <DialogFooter className="mt-2 md:-mx-6 md:-mb-6 md:rounded-b-lg md:border-t md:bg-slate-50 md:p-6">
                        <Button variant="ghost" onClick={onClose}>Cancel</Button>
                        <Button className="bg-indigo-600 hover:bg-indigo-700" onClick={handleSubmit} disabled={isSubmitting || (isGasCard && (!gasCardLookupDone || !assignedGasCard))}>
                            {isSubmitting ? <Loader2 className="animate-spin h-4 w-4 mr-2" /> : null}
                            {initialData
                                ? 'Update'
                                : isGasCard
                                  ? 'Submit Odometer Log'
                                  : canApproveFuel
                                    ? 'Save & Approve'
                                    : 'Submit'}
                        </Button>
                    </DialogFooter>
                )}
            </DialogContent>
        </Dialog>
    );
}

function SingleForm({ entry, isGasCard, isRideShareCash, brands, getStationsForBrand, stationsLoading, onUpdate, onBrandChange, onVerifiedStationSelect, onAmountChange, onLitersChange, onPriceChange, onLocationChange, onSelectAddress, onFileUpload, onOdometerPhotoUpload, onAIVerify, isUploading, isUploadingOdoPhoto, isVerifying, suggestions, showSuggestions }: any) {
    // Get verified stations for the currently selected brand
    const matchingStations: StationProfile[] = entry.stationName ? getStationsForBrand(entry.stationName) : [];
    const hasVerifiedStations = matchingStations.length > 0;

    return (
        <div className="space-y-4">
            {!isGasCard && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                    <Label>{isRideShareCash ? 'Cash Amount (J$) *' : 'Amount (J$) *'}</Label>
                    <Input type="number" step="0.01" value={entry.amount} onChange={(e) => onAmountChange(e.target.value)} />
                </div>
                {isRideShareCash ? (
                    <>
                        <div className="space-y-2">
                            <Label>Volume (L) *</Label>
                            <Input type="number" step="0.001" value={entry.liters} onChange={(e) => onLitersChange(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label>Price (J$/L)</Label>
                            <Input value={entry.pricePerLiter ? `$${entry.pricePerLiter}` : '—'} readOnly className="bg-slate-50" />
                        </div>
                    </>
                ) : (
                    <>
                        <div className="space-y-2">
                            <Label>Price (J$/L) *</Label>
                            <Input type="number" step="0.01" value={entry.pricePerLiter} onChange={(e) => onPriceChange(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label>Volume (L)</Label>
                            <Input value={entry.liters} readOnly className="bg-slate-50" />
                        </div>
                    </>
                )}
            </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                    <Label>Time</Label>
                    <Input type="time" value={entry.time} onChange={(e) => onUpdate({ time: e.target.value })} />
                </div>
                <div className="space-y-2">
                    <div className="flex justify-between items-center"><Label>Odometer {isGasCard ? '*' : ''}</Label><Button variant="link" size="sm" className="h-auto p-0 text-[10px] max-md:rounded-xl max-md:bg-indigo-50 max-md:px-4 max-md:text-[14px] max-md:text-indigo-700" onClick={onAIVerify} disabled={isVerifying}>AI Verify</Button></div>
                    <div className="relative">
                        <Input type="number" value={entry.odometer} onChange={(e) => onUpdate({ odometer: e.target.value })} className={entry.isFlagged ? "border-amber-300 bg-amber-50" : ""} />
                        {entry.isFlagged && <AlertTriangle className="absolute right-2 top-2.5 h-4 w-4 text-amber-500" />}
                    </div>
                </div>
            </div>

            {/* Station Brand + Verified Location Cascade */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                    <Label>Station{isGasCard ? ' *' : ''}</Label>
                    <Select value={entry.stationName} onValueChange={(val) => onBrandChange(val)}>
                        <SelectTrigger><SelectValue placeholder="Select Brand" /></SelectTrigger>
                        <SelectContent>
                            {brands.map((b: string) => (
                                <SelectItem key={b} value={b}>
                                    <span className="flex items-center gap-2">
                                        {b}
                                        {(getStationsForBrand(b) as StationProfile[]).length > 0 && (
                                            <span className="text-[9px] text-emerald-600 bg-emerald-50 border border-emerald-200 px-1 py-0 rounded-full">
                                                {(getStationsForBrand(b) as StationProfile[]).length} verified
                                            </span>
                                        )}
                                    </span>
                                </SelectItem>
                            ))}
                            {!isGasCard && (
                            <SelectItem value="__other_brand__">
                                <span className="text-slate-500 italic">Other / Unlisted</span>
                            </SelectItem>
                            )}
                        </SelectContent>
                    </Select>
                </div>
                <div className="space-y-2">
                    <div className="flex items-center gap-2">
                        <Label>Location{isGasCard ? ' *' : ''}</Label>
                        {entry.matchedStationId && (
                            <span className="text-[9px] font-medium text-emerald-600 bg-emerald-50 border border-emerald-200 px-1.5 py-0 rounded-full flex items-center gap-0.5">
                                <MapPin className="w-2.5 h-2.5" /> Verified
                            </span>
                        )}
                        {stationsLoading && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
                    </div>
                    {hasVerifiedStations ? (
                        /* Show dropdown of verified stations for this brand */
                        <Select 
                            value={entry.matchedStationId || ''} 
                            onValueChange={(val) => {
                                if (val === '__custom__') {
                                    onUpdate({ matchedStationId: '', stationLocation: '' });
                                } else {
                                    onVerifiedStationSelect(val);
                                }
                            }}
                        >
                            <SelectTrigger>
                                <SelectValue placeholder="Select verified station" />
                            </SelectTrigger>
                            <SelectContent>
                                {matchingStations.map((s: StationProfile) => (
                                    <SelectItem key={s.id} value={s.id}>
                                        <span className="flex flex-col">
                                            <span className="font-medium text-sm">{s.name}</span>
                                            {s.address && <span className="text-[10px] text-slate-400 truncate max-w-[220px]">{s.address}</span>}
                                        </span>
                                    </SelectItem>
                                ))}
                                {!isGasCard && (
                                <SelectItem value="__custom__">
                                    <span className="text-slate-500 italic text-xs">Type address manually...</span>
                                </SelectItem>
                                )}
                            </SelectContent>
                        </Select>
                    ) : (
                        /* Fallback: free-text location input with address search */
                        <div className="relative">
                            <Input 
                                value={entry.stationLocation} 
                                onChange={(e) => onLocationChange(e.target.value)} 
                                placeholder={entry.stationName ? "Type address or location" : "Select a station first"}
                                disabled={isGasCard}
                            />
                            {showSuggestions && suggestions.length > 0 && !isGasCard && (
                                <div className="absolute z-50 w-full mt-1 bg-white border rounded shadow-lg max-h-40 overflow-auto">
                                    {suggestions.map((s: any, i: number) => <button key={i} className="w-full text-left p-2 text-xs hover:bg-slate-100 truncate" onClick={() => onSelectAddress(s)}>{s.display_name}</button>)}
                                </div>
                            )}
                            {isGasCard && !hasVerifiedStations && entry.stationName && (
                                <p className="text-[10px] text-amber-700 mt-1">No verified stations for this brand in Dominion.</p>
                            )}
                        </div>
                    )}

                    {/* If user picked a verified station, show the address as read-only confirmation */}
                    {hasVerifiedStations && entry.matchedStationId && entry.stationLocation && (
                        <div className="flex items-center gap-1.5 px-2 py-1 bg-emerald-50/50 border border-emerald-100 rounded text-[10px] text-slate-600">
                            <MapPin className="w-3 h-3 text-emerald-500 shrink-0" />
                            <span className="truncate">{entry.stationLocation}</span>
                        </div>
                    )}

                    {/* If user chose "Type address manually" after seeing verified stations */}
                    {hasVerifiedStations && !entry.matchedStationId && !isGasCard && (
                        <div className="relative mt-1">
                            <Input 
                                value={entry.stationLocation} 
                                onChange={(e) => onLocationChange(e.target.value)} 
                                placeholder="Type address manually"
                                className="h-8 text-sm"
                            />
                            {showSuggestions && suggestions.length > 0 && (
                                <div className="absolute z-50 w-full mt-1 bg-white border rounded shadow-lg max-h-40 overflow-auto">
                                    {suggestions.map((s: any, i: number) => <button key={i} className="w-full text-left p-2 text-xs hover:bg-slate-100 truncate" onClick={() => onSelectAddress(s)}>{s.display_name}</button>)}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Receipt (cash only) & Odometer Photo */}
            <div className={cn("grid gap-4", isGasCard ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2")}>
                {!isGasCard && (
                <div className="space-y-2">
                    <Label className="flex items-center gap-1.5"><Upload className="h-3 w-3 text-slate-400" /> Receipt</Label>
                    <div className="flex items-center gap-4">
                        {entry.receiptUrl ? (
                            <div className="relative h-20 w-full border rounded group"><img src={entry.receiptUrl} className="h-full w-full object-contain" /><Button size="icon" variant="destructive" className="absolute top-1 right-1 h-6 w-6 opacity-0 group-hover:opacity-100 max-md:opacity-100" onClick={() => onUpdate({ receiptUrl: '' })}><X className="h-3 w-3" /></Button></div>
                        ) : (
                            <label className="flex flex-col items-center justify-center w-full h-20 border-2 border-dashed rounded cursor-pointer hover:bg-slate-50">
                                {isUploading ? <Loader2 className="animate-spin" /> : <><Upload className="h-5 w-5 text-slate-400" /><span className="text-[10px] text-slate-500">Upload Receipt</span></>}
                                <input type="file" className="hidden" accept="image/*" onChange={onFileUpload} disabled={isUploading} />
                            </label>
                        )}
                    </div>
                </div>
                )}
                <div className="space-y-2">
                    <Label className="flex items-center gap-1.5"><Camera className="h-3 w-3 text-slate-400" /> Odometer Photo{isGasCard ? ' *' : ''}</Label>
                    <div className="flex items-center gap-4">
                        {entry.odometerImageUrl ? (
                            <div className="relative h-20 w-full border rounded group"><img src={entry.odometerImageUrl} className="h-full w-full object-contain" /><Button size="icon" variant="destructive" className="absolute top-1 right-1 h-6 w-6 opacity-0 group-hover:opacity-100 max-md:opacity-100" onClick={() => onUpdate({ odometerImageUrl: '', pendingOdometerFile: undefined })}><X className="h-3 w-3" /></Button></div>
                        ) : (
                            <label className="flex flex-col items-center justify-center w-full h-20 border-2 border-dashed rounded cursor-pointer hover:bg-blue-50 border-blue-200">
                                {isUploadingOdoPhoto ? <Loader2 className="animate-spin" /> : <><Camera className="h-5 w-5 text-blue-400" /><span className="text-[10px] text-blue-500">Upload Odometer</span></>}
                                <input type="file" className="hidden" accept="image/*" onChange={onOdometerPhotoUpload} disabled={isUploadingOdoPhoto} />
                            </label>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

function BulkTable({ entries, isGasCard, isRideShareCash, brands, getStationsForBrand, stationsLoading, onUpdate, onBrandChange, onVerifiedStationSelect, onAdd, onRemove, onDuplicate, onAmountChange, onLitersChange, onPriceChange, onLocationChange, onSelectAddress, onFileUpload, onOdometerPhotoUpload, onAIVerify, onKeyDown, isUploading, isVerifying, suggestions, showSuggestions, activeLocationIndex }: any) {
    return (
        <div className="fuel-bulk border rounded-lg bg-white overflow-hidden">
            <div className="bg-slate-50 p-2 flex justify-between items-center"><span className="text-xs font-bold uppercase text-slate-500">Items</span><Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={onAdd}><Plus className="h-3 w-3 mr-1" />Add</Button></div>
            <div className="overflow-x-auto">
                <table className="phone-cards w-full text-[11px] max-md:text-[14px]">
                    <thead className="bg-slate-50 border-b">
                        <tr>
                            <th className="p-2 text-left">Time</th>
                            {!isGasCard && <th className="p-2 text-left">{isRideShareCash ? 'Cash $' : 'Amount'}</th>}
                            {!isGasCard && <th className="p-2 text-left">{isRideShareCash ? 'Vol' : 'Price'}</th>}
                            {!isGasCard && <th className="p-2 text-left">{isRideShareCash ? 'Price' : 'Vol'}</th>}
                            <th className="p-2 text-left">Station</th>
                            <th className="p-2 text-left">Odo</th>
                            <th className="p-2"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {entries.map((e: any, i: number) => {
                            const matchingStations: StationProfile[] = e.stationName ? getStationsForBrand(e.stationName) : [];
                            const hasVerified = matchingStations.length > 0;
                            return (
                                <tr key={e.id} className="hover:bg-slate-50">
                                    <td className="p-1" data-label="Time"><Input className="h-7 text-[10px] px-1 w-16" type="time" value={e.time} onChange={(evt) => onUpdate(i, { time: evt.target.value })} /></td>
                                    {!isGasCard && <td className="p-1" data-label="Amount (J$)"><Input className="h-7 text-[10px] px-1 w-16" type="number" value={e.amount} onChange={(evt) => onAmountChange(i, evt.target.value)} /></td>}
                                    {!isGasCard && (isRideShareCash
                                        ? <td className="p-1" data-label="Litres"><Input className="h-7 text-[10px] px-1 w-16" type="number" step="0.001" value={e.liters} onChange={(evt) => onLitersChange(i, evt.target.value)} /></td>
                                        : <td className="p-1" data-label="Price a litre (J$)"><Input className="h-7 text-[10px] px-1 w-16" type="number" value={e.pricePerLiter} onChange={(evt) => onPriceChange(i, evt.target.value)} /></td>
                                    )}
                                    {!isGasCard && (isRideShareCash
                                        ? <td className="p-1 text-slate-400" data-label="Price a litre (J$)">{e.pricePerLiter ? `$${e.pricePerLiter}` : '--'}</td>
                                        : <td className="p-1 text-slate-400" data-label="Litres">{e.liters || '--'}</td>
                                    )}
                                    <td className="p-1" data-label="Station">
                                        <div className="space-y-1">
                                            <Select value={e.stationName} onValueChange={(v) => onBrandChange(i, v)}>
                                                <SelectTrigger className="h-7 text-[10px]"><SelectValue placeholder="Station" /></SelectTrigger>
                                                <SelectContent>{brands.map((s: string) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                                            </Select>
                                            {hasVerified ? (
                                                <Select value={e.matchedStationId || ''} onValueChange={(val) => {
                                                    if (val === '__custom__') {
                                                        onUpdate(i, { matchedStationId: '', stationLocation: '' });
                                                    } else {
                                                        onVerifiedStationSelect(i, val);
                                                    }
                                                }}>
                                                    <SelectTrigger className="h-7 text-[10px]"><SelectValue placeholder="Select location" /></SelectTrigger>
                                                    <SelectContent>
                                                        {matchingStations.map((s: StationProfile) => <SelectItem key={s.id} value={s.id}>{s.name}{s.city ? ` — ${s.city}` : ''}</SelectItem>)}
                                                        {!isGasCard && <SelectItem value="__custom__"><span className="italic text-slate-400">Manual...</span></SelectItem>}
                                                    </SelectContent>
                                                </Select>
                                            ) : (
                                                <div className="relative">
                                                    <Input className="h-7 text-[10px]" placeholder="Address" value={e.stationLocation} onChange={(evt) => onLocationChange(i, evt.target.value)} disabled={isGasCard} />
                                                    {showSuggestions && activeLocationIndex === i && suggestions.length > 0 && !isGasCard && (
                                                        <div className="absolute z-50 w-48 mt-1 bg-white border rounded shadow-lg max-h-32 overflow-auto">
                                                            {suggestions.map((s: any, idx: number) => <button key={idx} className="w-full text-left p-1 text-[10px] hover:bg-slate-100 truncate" onClick={() => onSelectAddress(i, s)}>{s.display_name}</button>)}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </td>
                                    <td className="p-1" data-label="Odometer">
                                        <div className="relative">
                                            <Input className={cn("h-7 text-[10px] w-16", e.isFlagged && "bg-amber-50 border-amber-200")} value={e.odometer} onChange={(evt) => onUpdate(i, { odometer: evt.target.value })} />
                                            <button className="absolute -top-3 right-0 text-[8px] text-blue-600 hover:underline max-md:static max-md:mt-2 max-md:w-full max-md:rounded-xl max-md:bg-indigo-50 max-md:text-[14px] max-md:font-semibold max-md:text-indigo-700" onClick={() => onAIVerify(i)}>Verify</button>
                                        </div>
                                    </td>
                                    <td className="p-1"><div className="flex gap-1">
                                        {!isGasCard && <label className="cursor-pointer p-1 text-slate-400 hover:text-indigo-600" title="Upload Receipt" aria-label="Upload receipt"><input type="file" className="hidden" accept="image/*" onChange={(evt) => onFileUpload(i, evt)} /><Upload className="h-3 w-3" /></label>}
                                        <label className="cursor-pointer p-1 text-blue-400 hover:text-blue-600" title="Upload Odometer Photo" aria-label="Upload odometer photo"><input type="file" className="hidden" accept="image/*" onChange={(evt) => onOdometerPhotoUpload(i, evt)} /><Camera className="h-3 w-3" /></label>
                                        <Button variant="ghost" size="icon" className="h-6 w-6 text-slate-400 hover:text-red-500" aria-label="Remove this fill" onClick={() => onRemove(i)}><Trash2 className="h-3 w-3" /></Button>
                                    </div></td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}