import React, { useState } from 'react';
import { 
    Table, 
    TableBody, 
    TableCell, 
    TableHead, 
    TableHeader, 
    TableRow 
} from "../ui/table";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Badge } from "../ui/badge";
import { 
    DropdownMenu, 
    DropdownMenuContent, 
    DropdownMenuItem, 
    DropdownMenuLabel, 
    DropdownMenuSeparator, 
    DropdownMenuTrigger 
} from "../ui/dropdown-menu";
import { Search, MoreHorizontal, Pencil, Trash2, CreditCard, User, Eye, UserPlus } from "lucide-react";
import { ListSkeleton, TableSkeletonRows } from '../ui/LoadingSkeletons';
import { FuelCard } from '../../types/fuel';
import { FuelCardTransactionsSheet } from './FuelCardTransactionsSheet';
import { getCustomerFacingFuelProvider, ROAM_FUEL_PROVIDER_LABEL } from '../../utils/fuelCardDisplay';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { PhoneActionSheet, type PhoneSheetAction } from '../drivers/look/PhoneActionSheet';
import '../drivers/look/driversLook.css';
import { cardCodeKey, jmd, leftWhy, shortDate, type CardStatsByCode } from './RoamCardAccount';
import { PhoneSearch } from '../phone/PhoneFrame';
import { PhoneRows } from '../trips/analytics/phoneAnalytics';
import { Changes, useCanChange } from '../../plan/PlanContext';

interface FuelCardListProps {
    cards: FuelCard[];
    /** True while first card inventory fetch is in flight */
    loading?: boolean;
    /** Shown when card fetch failed — not the same as empty inventory */
    loadError?: string | null;
    drivers: any[];
    onEdit: (card: FuelCard) => void;
    /** Roam-managed cards only — opens assign-driver flow */
    onAssignDriver: (card: FuelCard) => void;
    onDelete: (cardId: string) => void;
    isRoamManaged: (card: FuelCard) => boolean;
    getVehicleName: (id?: string) => string;
    getDriverName: (id?: string) => string;
    /** Roam cards only: what is left on each card, its use and last use, from the server. */
    cardStats?: CardStatsByCode;
}

function cardCodeMobile(cardNumber: string): string {
    cardNumber = cardNumber || '';
    return cardNumber.length > 6 ? cardNumber.slice(-6) : cardNumber;
}

function CardRowActions({
    card,
    roamManaged,
    showStandaloneView,
    onView,
    onEdit,
    onAssignDriver,
    onDelete,
}: {
    card: FuelCard;
    roamManaged: boolean;
    showStandaloneView: boolean;
    onView: () => void;
    onEdit: (card: FuelCard) => void;
    onAssignDriver: (card: FuelCard) => void;
    onDelete: (cardId: string) => void;
}) {
    return (
        <div className="flex items-center justify-end gap-1">
            {showStandaloneView && (
                <Button
                    variant="ghost"
                    className="h-8 w-8 p-0"
                    title="View transactions"
                    onClick={onView}
                >
                    <Eye className="h-4 w-4 text-slate-600" />
                    <span className="sr-only">View transactions</span>
                </Button>
            )}
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        className={cn(
                            'p-0',
                            showStandaloneView ? 'h-8 w-8' : 'min-h-11 min-w-11',
                        )}
                    >
                        <span className="sr-only">Open menu</span>
                        <MoreHorizontal className="h-4 w-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuLabel>Actions</DropdownMenuLabel>
                    <DropdownMenuItem onClick={onView}>
                        <Eye className="mr-2 h-4 w-4" /> View transactions
                    </DropdownMenuItem>
                    <Changes>{roamManaged ? (
                        <DropdownMenuItem onClick={() => onAssignDriver(card)}>
                            <UserPlus className="mr-2 h-4 w-4" /> Assign Driver
                        </DropdownMenuItem>
                    ) : (
                        <>
                            <DropdownMenuItem onClick={() => onEdit(card)}>
                                <Pencil className="mr-2 h-4 w-4" /> Edit Details
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-rose-600" onClick={() => onDelete(card.id)}>
                                <Trash2 className="mr-2 h-4 w-4" /> Delete Card
                            </DropdownMenuItem>
                        </>
                    )}</Changes>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}

export function FuelCardList({
    cards,
    loading = false,
    loadError = null,
    drivers,
    onEdit,
    onAssignDriver,
    onDelete,
    isRoamManaged,
    getVehicleName,
    getDriverName,
    cardStats,
}: FuelCardListProps) {
    const statOf = (card: FuelCard) => cardStats?.[cardCodeKey(card.cardNumber)];
    const showStats = !!cardStats;
    const isMobile = useIsMobile();
    const [searchTerm, setSearchTerm] = useState('');
    const [viewCard, setViewCard] = useState<FuelCard | null>(null);
    const [phoneMenu, setPhoneMenu] = useState<FuelCard | null>(null);
    const canChange = useCanChange();
    const needsDeactivation = (card: FuelCard) => {
        const d = drivers.find((x) => x.id === card.assignedDriverId || x.driverId === card.assignedDriverId);
        return d?.status === 'Inactive' && card.status === 'Active';
    };
    const menuActions = (card: FuelCard): PhoneSheetAction[] => {
        const acts: PhoneSheetAction[] = [
            { key: 'view', label: 'View transactions', icon: <Eye className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => setViewCard(card) },
        ];
        if (!canChange) return acts;
        if (isRoamManaged(card)) {
            acts.push({ key: 'assign', label: 'Assign driver', icon: <UserPlus className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-600', onSelect: () => onAssignDriver(card) });
        } else {
            acts.push({ key: 'edit', label: 'Edit details', icon: <Pencil className="h-5 w-5" />, tint: 'bg-sky-100 text-sky-600', onSelect: () => onEdit(card) });
            acts.push({ key: 'delete', label: 'Delete card', icon: <Trash2 className="h-5 w-5" />, danger: true, groupStart: true, onSelect: () => onDelete(card.id) });
        }
        return acts;
    };

    const q = searchTerm.toLowerCase();
    const filteredCards = cards.filter((card) => {
        const roamManaged = isRoamManaged(card);
        const displayProvider = getCustomerFacingFuelProvider(card, roamManaged).toLowerCase();
        const typeLabel =
            card.jaaCardType === 'rental' ? 'rental' : card.jaaCardType === 'driver_tied' ? 'driver' : '';
        return (
            (card.cardNumber || '').toLowerCase().includes(q) ||
            displayProvider.includes(q) ||
            (roamManaged && ROAM_FUEL_PROVIDER_LABEL.toLowerCase().includes(q)) ||
            typeLabel.includes(q) ||
            getVehicleName(card.assignedVehicleId).toLowerCase().includes(q) ||
            getDriverName(card.assignedDriverId).toLowerCase().includes(q)
        );
    });

    const emptyMessage = loadError
            ? <span className="text-rose-600">Couldn’t load cards: {loadError}. Click Refresh Data and try again.</span>
            : <span className="text-slate-500">No cards found.</span>;

    return (
        <div className="space-y-4 max-md:space-y-0">
            <PhoneSearch value={searchTerm} onChange={setSearchTerm} label="Search cards">
            <div className="flex items-center justify-between">
                <div className="relative w-full md:w-80">
                    <Search className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                    <Input 
                        placeholder="Search cards..." 
                        className="h-12 rounded-[14px] border-slate-200 bg-white pl-11 text-base md:text-sm" 
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
            </div>
            </PhoneSearch>

            {isMobile ? (
                <div className="flex flex-col gap-3">
                    {loading ? (
                        <ListSkeleton rows={4} itemClassName="h-24 rounded-[20px]" />
                    ) : loadError || filteredCards.length === 0 ? (
                        <div className="rounded-[20px] border border-[#e9ecf5] bg-white px-4 py-10 text-center text-sm">{emptyMessage}</div>
                    ) : (
                        <PhoneRows
                            label="Fuel cards"
                            empty=""
                            rows={filteredCards.map((card) => {
                                const code = cardCodeMobile(card.cardNumber);
                                const st = statOf(card);
                                return {
                                    id: card.id,
                                    title: `•••• ${code}`,
                                    sub: `${getCustomerFacingFuelProvider(card, isRoamManaged(card))} · ${card.assignedDriverId ? getDriverName(card.assignedDriverId) : 'No driver'}`,
                                    value: st ? jmd(st.left ? st.left.amount : st.week) : undefined,
                                    valueSub: st ? (st.left ? 'left on card' : 'this week') : undefined,
                                    chip: needsDeactivation(card)
                                        ? { text: 'Driver inactive: switch card off', tone: 'bad' as const }
                                        : card.status !== 'Active' ? { text: card.status, tone: card.status === 'Lost' ? ('bad' as const) : ('flat' as const) } : undefined,
                                    onOpen: () => setViewCard(card),
                                    aside: (
                                        <button type="button" aria-label={`More actions for card ${code}`} onClick={() => setPhoneMenu(card)} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-600">
                                            <MoreHorizontal className="h-5 w-5" aria-hidden />
                                        </button>
                                    ),
                                };
                            })}
                        />
                    )}
                    <PhoneActionSheet
                        open={!!phoneMenu}
                        onOpenChange={(o) => { if (!o) setPhoneMenu(null); }}
                        title={phoneMenu ? `Card •••• ${cardCodeMobile(phoneMenu.cardNumber)}` : ''}
                        actions={phoneMenu ? menuActions(phoneMenu).map((x) => ({ ...x, onSelect: () => { setPhoneMenu(null); x.onSelect(); } })) : []}
                    />
                </div>
            ) : (
                <div className="overflow-hidden rounded-[24px] border border-[#e9ecf5] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)]">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="max-lg:hidden">Provider</TableHead>
                                <TableHead>Card Code</TableHead>
                                <TableHead>Assigned To</TableHead>
                                {showStats && <TableHead className="text-right">Left on card</TableHead>}
                                {showStats && <TableHead className="text-right">Spent this week</TableHead>}
                                {showStats && <TableHead className="max-lg:hidden">Last used</TableHead>}
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                <TableSkeletonRows rows={5} colSpan={showStats ? 8 : 5} />
                            ) : loadError || filteredCards.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={showStats ? 8 : 5} className="h-24 text-center">
                                        {emptyMessage}
                                    </TableCell>
                                </TableRow>
                            ) : (
                                filteredCards.map((card) => {
                                    const roamManaged = isRoamManaged(card);
                                    return (
                                        <TableRow key={card.id}>
                                            <TableCell className="font-medium max-lg:hidden">
                                                <div className="flex items-center gap-2">
                                                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-100 to-sky-100 text-indigo-600">
                                                        <CreditCard className="h-4 w-4" />
                                                    </div>
                                                    {getCustomerFacingFuelProvider(card, roamManaged)}
                                                </div>
                                            </TableCell>
                                            <TableCell className="tabular-nums text-slate-700">
                                                •••• {cardCodeMobile(card.cardNumber)}
                                                <span className="block max-w-[130px] truncate text-xs text-slate-500 lg:hidden">{getCustomerFacingFuelProvider(card, roamManaged)}</span>
                                            </TableCell>
                                            <TableCell>
                                                {card.assignedDriverId ? (
                                                    <div className="flex items-center gap-1.5 text-sm">
                                                        <User className="h-3.5 w-3.5 text-slate-400" />
                                                        <span>{getDriverName(card.assignedDriverId)}</span>
                                                    </div>
                                                ) : (
                                                    <span className="text-xs italic text-slate-400">Unassigned</span>
                                                )}
                                            </TableCell>
                                            {showStats && (
                                                <TableCell className="text-right">
                                                    {statOf(card)?.left ? (
                                                        <>
                                                            <span className="font-medium tabular-nums">{jmd(statOf(card)!.left!.amount)}</span>
                                                            <span className="block whitespace-normal text-xs text-slate-500">{leftWhy(statOf(card)!.left!)}</span>
                                                        </>
                                                    ) : (
                                                        <span className="text-xs text-slate-400">—</span>
                                                    )}
                                                </TableCell>
                                            )}
                                            {showStats && (
                                                <TableCell className="text-right">
                                                    {statOf(card) ? (
                                                        <>
                                                            <span className="font-medium tabular-nums">{jmd(statOf(card)!.week)}</span>
                                                            <span className="block whitespace-nowrap text-xs text-slate-500">
                                                                {jmd(statOf(card)!.thisMonth.fuel)} this month
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <span className="text-xs text-slate-400">—</span>
                                                    )}
                                                </TableCell>
                                            )}
                                            {showStats && (
                                                <TableCell className="max-lg:hidden">
                                                    {statOf(card)?.lastUsed ? (
                                                        <>
                                                            <span className="text-sm">{shortDate(statOf(card)!.lastUsed!.date)}</span>
                                                            <span className="block max-w-[180px] truncate text-xs text-slate-500" title={statOf(card)!.lastUsed!.station}>
                                                                {statOf(card)!.lastUsed!.station || '—'}
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <span className="text-xs text-slate-400">Not used lately</span>
                                                    )}
                                                </TableCell>
                                            )}
                                            <TableCell>
                                                <div className="flex flex-col gap-1">
                                                    <Badge variant="outline" className={
                                                        card.status === 'Active' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                                                        card.status === 'Lost' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                                                        'bg-slate-50 text-slate-700'
                                                    }>
                                                        {card.status}
                                                    </Badge>
                                                    {(() => {
                                                        const assignedDriver = drivers.find(d => d.id === card.assignedDriverId || d.driverId === card.assignedDriverId);
                                                        if (assignedDriver?.status === 'Inactive' && card.status === 'Active') {
                                                            return (
                                                                <Badge className="animate-pulse border-none bg-rose-600 text-[8px] font-black uppercase tracking-tighter text-white">
                                                                    DEACTIVATION REQUIRED
                                                                </Badge>
                                                            );
                                                        }
                                                        return null;
                                                    })()}
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <CardRowActions
                                                    card={card}
                                                    roamManaged={roamManaged}
                                                    showStandaloneView
                                                    onView={() => setViewCard(card)}
                                                    onEdit={onEdit}
                                                    onAssignDriver={onAssignDriver}
                                                    onDelete={onDelete}
                                                />
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>
                </div>
            )}

            <FuelCardTransactionsSheet
                card={viewCard}
                open={!!viewCard}
                onOpenChange={(open) => { if (!open) setViewCard(null); }}
                getDriverName={getDriverName}
                getVehicleName={getVehicleName}
                isRoamManaged={viewCard ? isRoamManaged(viewCard) : false}
                stat={viewCard ? statOf(viewCard) : undefined}
            />
        </div>
    );
}
