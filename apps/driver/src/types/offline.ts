import type { TripSession } from './tripSession';

export type OfflineActionType =
  | 'SUBMIT_TRIP'
  | 'SUBMIT_FUEL_EXPENSE'
  | 'SUBMIT_GAS_CARD_ANCHOR'
  | 'SUBMIT_SPLIT_FUEL_FILL'
  | 'SUBMIT_CASH_TOLL'
  | 'SUBMIT_DRIVER_REPORT_UPDATE'
  | 'SUBMIT_SERVICE_PAPER'
  | 'SUBMIT_SERVICE_PAPER_PAGE'
  | 'SUBMIT_HANDOVER'
  | 'SUBMIT_KIT_CHECK'
  | 'SUBMIT_MANUAL_TRIP'
  | 'SUBMIT_SERVICE_REPORT'
  | 'SUBMIT_KIT_REPORT';

/** P1.4: Report a car problem, saved on the phone. Item id = record id on the server. */
export interface SubmitServiceReportPayload {
  vehicleId: string | null;
  vehiclePlate?: string;
  category: string;
  urgency: string;
  priority: string;
  description: string;
  odometer?: number | null;
  capturedAt: string;
  photoBlobKey?: string;
}

/** P1.4: Report a kit item, saved on the phone. Item id = the report's client key. */
export interface SubmitKitReportPayload {
  vehicleId: string | null;
  vehiclePlate?: string;
  itemLabel: string;
  issueType: string;
  notes?: string;
  capturedAt: string;
  photoBlobKey?: string;
}

/** P1.3: a Start Trip trip saved on the phone. `trip.id` = item id = send key (made at Start). */
export interface SubmitManualTripPayload {
  trip: Record<string, unknown>;
}

/** P1.2: the kit answer, inside a hand-over or on its own ("Check my kit"). */
export interface KitCheckResult {
  /** Its own item key (the kit check is saved once even if the hand-over is sent twice). */
  clientKey: string;
  allPresent: boolean;
  /** Kit line ids of the items that are missing or broken. */
  missingItemIds: string[];
  /** Their names, for the phone's own list only. */
  missingLabels?: string[];
  note: string | null;
}

/** P1.2: one Vehicle Handover saved on this phone (photo + kit), sent as one item. */
export interface SubmitHandoverPayload {
  /** = the item id and the check-in id on the server. */
  checkInId: string;
  driverId: string;
  vehicleId: string;
  vehiclePlate?: string;
  /** Photo time; never the time it was sent. */
  capturedAt: string;
  weekStart: string;
  odometerBlobKey: string;
  /** Read and confirmed while online; otherwise read when it is sent, or typed by Fleet. */
  odometer?: number | null;
  aiReading?: number | null;
  method?: 'ai_verified' | 'manual_override';
  reviewStatus?: 'auto_approved' | 'pending_review';
  manualReadingReason?: string;
  kit?: KitCheckResult | null;
}

/** P1.2: "Check my kit" on its own. The item id is the kit check key. */
export interface SubmitKitCheckPayload {
  vehicleId: string;
  vehiclePlate?: string;
  capturedAt: string;
  allPresent: boolean;
  missingItemIds: string[];
  missingLabels?: string[];
  note: string | null;
}

/** Scan service papers: one paper waiting for signal. Pages live in IndexedDB; the capture id makes a re-send the same paper. */
export interface SubmitServicePaperPayload {
  captureId: string;
  vehicleId: string | null;
  note: string | null;
  answer: 'fleet' | 'all' | 'part' | 'unsure';
  paidAmount: number | null;
  paidMethod: 'cash' | 'card' | 'transfer' | null;
  /** Service work orders: the shop's prices ("quote") or the final bill for this work order. */
  workOrderId?: string | null;
  paperRole?: 'quote' | 'final' | null;
  pages: Array<{ blobKey: string; fileName: string; mimeType: string; kind: 'page' | 'mileage'; pageNo: number }>;
  label?: string;
  /** P1.5: when the paper was scanned and the car on the phone then (checked at that time, never "his car now"). */
  capturedAt?: string;
  vehiclePlate?: string | null;
}

/** P1.5: "Add another page" to a paper already sent. Item id = the page's client key. */
export interface SubmitServicePaperPagePayload {
  paperId: string;
  /** The paper's capture id: the page's file is kept under it. */
  captureId: string;
  pageNo: number;
  blobKey: string;
  mimeType: string;
  capturedAt: string;
  label?: string;
}

export interface SubmitDriverReportUpdatePayload {
  reportId: string;
  kind: 'found_it' | 'got_replacement' | 'still_missing';
  note?: string;
  photoBlobKey?: string;
  photoFileName?: string;
  photoMimeType?: string;
  vehicleId?: string | null;
  label?: string;
  /** P1.4: when the driver saved it (older items use the item time). */
  capturedAt?: string;
}

export interface SubmitTripPayload {
  tripData: Partial<TripSession>;
  formData: {
    category: string;
    purpose: string;
    notes: string;
    projectId?: string;
    [key: string]: any;
  };
  rawRoute: any[];
  calculatedDistance: number;
}

/** Transaction fields + IndexedDB blob keys for photos (not base64 in localStorage). */
export interface SubmitFuelExpensePayload {
  transaction: Record<string, any>;
  odometerBlobKey?: string;
  receiptBlobKey?: string;
  odometerFileName?: string;
  receiptFileName?: string;
  odometerMimeType?: string;
  receiptMimeType?: string;
  label?: string;
}

/** Gas Card odometer-only anchor (no pump receipt / no reimbursement tx). */
export interface SubmitGasCardAnchorPayload {
  fuelEntry: Record<string, any>;
  odometerBlobKey?: string;
  odometerFileName?: string;
  odometerMimeType?: string;
  label?: string;
}

/** Atomic Gas Card + Cash split — both rows or neither. */
export interface SubmitCashTollPayload {
  occurredAt: string;
  amountMinor: number;
  plazaName?: string;
  lane?: string;
  collector?: string;
  vehicleClass?: string;
  receiptNumber?: string;
  notes?: string;
  merchant?: string;
  receiptBlobKey?: string;
  receiptFileName?: string;
  receiptMimeType?: string;
  label?: string;
  /** P1.1: the car at capture (never "the car now") and when the photo was taken. */
  vehicleId?: string;
  vehiclePlate?: string;
  capturedAt?: string;
}

export interface SubmitSplitFuelFillPayload {
  fillGroupId: string;
  cashTransaction: Record<string, any>;
  cardFuelEntry: Record<string, any>;
  odometerBlobKey?: string;
  receiptBlobKey?: string;
  odometerFileName?: string;
  receiptFileName?: string;
  odometerMimeType?: string;
  receiptMimeType?: string;
  label?: string;
}

/** Sending schedule shared by every waiting item (FO-06/FO-08; @roam/fuel-core/phoneOutbox). */
export interface OfflineSendTiming {
  /** Next automatic try (ms). Missing = due now. */
  nextAttemptAt?: number;
  /** Last try (ms), for "Last try 7:10 AM". */
  lastTryAt?: number;
  /** Waits for a change (e.g. a trip in a closed week); never deleted. */
  held?: boolean;
  /**
   * P0.4 (plan 4.4): the one key sent as `Idempotency-Key` on every try. Made once, before the
   * first try, and never made again. Missing on items saved before P0.4 until their first try.
   */
  sendKey?: string;
  /** Where the item is: waiting (default), needs_look, sent, review (= Sent — your fleet will check it). */
  outboxState?: 'waiting' | 'needs_look' | 'sent' | 'review';
  /** The two phone-fix cases; nothing else makes an item "Needs a look". */
  needsLook?: 'photo_missing' | 'key_reused';
  /** When the server confirmed it (ms). Sent rows stay read-only for 24 hours. */
  sentAt?: number;
  /** This item was saved again as a new item (after KEY_REUSED). */
  replacedBy?: string;
  /** Another item on this phone that must arrive first (e.g. `local:trip:<id>`); ready for P1. */
  dependsOn?: string;
}

export type OfflineAction = OfflineSendTiming & (
  | {
      id: string;
      type: 'SUBMIT_TRIP';
      payload: SubmitTripPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_FUEL_EXPENSE';
      payload: SubmitFuelExpensePayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_GAS_CARD_ANCHOR';
      payload: SubmitGasCardAnchorPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_SPLIT_FUEL_FILL';
      payload: SubmitSplitFuelFillPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_CASH_TOLL';
      payload: SubmitCashTollPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_DRIVER_REPORT_UPDATE';
      payload: SubmitDriverReportUpdatePayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_SERVICE_PAPER';
      payload: SubmitServicePaperPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_SERVICE_PAPER_PAGE';
      payload: SubmitServicePaperPagePayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_HANDOVER';
      payload: SubmitHandoverPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_SERVICE_REPORT';
      payload: SubmitServiceReportPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_KIT_REPORT';
      payload: SubmitKitReportPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_MANUAL_TRIP';
      payload: SubmitManualTripPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
  | {
      id: string;
      type: 'SUBMIT_KIT_CHECK';
      payload: SubmitKitCheckPayload;
      timestamp: number;
      retryCount: number;
      lastError?: string;
    }
);
