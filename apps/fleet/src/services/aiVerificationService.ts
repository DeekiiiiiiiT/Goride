import { getSupabaseFunctionsBaseUrl } from '../utils/supabase/info';
import { requireAuthHeaders } from '../utils/authHeaders';

export interface AIReceiptResult {
    odometer: number | null;
    liters: number | null;
    amount: number | null;
    pricePerLiter: number | null;
    date: string | null;
    stationName: string | null;
    confidence: number;
    correctionSuggested?: boolean;
    suggestedValue?: number;
    reason?: string;
}

/** The share of photo reading is used up: `message` is the server's own plain words. */
export class AiShareUsedError extends Error {}

async function refused(response: Response, otherwise: string): Promise<Error> {
    const body = await response.json().catch(() => ({})) as { error?: string; code?: string };
    if (body.code?.startsWith('AI_ALLOWANCE') && body.error) return new AiShareUsedError(body.error);
    return new Error(`${otherwise}: ${response.statusText}`);
}

export const aiVerificationService = {
    /**
     * Sends a receipt image to the AI for processing.
     */
    async processReceipt(imageBase64: string): Promise<AIReceiptResult> {
        const response = await fetch(`${getSupabaseFunctionsBaseUrl()}/fleet-core/ai/process-fuel-receipt`, {
            method: 'POST',
            headers: await requireAuthHeaders(),
            body: JSON.stringify({ imageBase64 })
        });

        if (!response.ok) {
            throw await refused(response, 'AI processing failed');
        }

        return await response.json();
    },

    /**
     * Performs a "Sense Check" on an odometer value against historical data.
     */
    async verifyOdometer(
        currentOdo: number, 
        previousOdo: number, 
        tripsDistance: number,
        previousDate?: string,
        currentDate?: string
    ): Promise<{
        isValid: boolean;
        confidence: number;
        correction?: number;
        message: string;
    }> {
        const response = await fetch(`${getSupabaseFunctionsBaseUrl()}/fleet-core/ai/verify-odometer`, {
            method: 'POST',
            headers: await requireAuthHeaders(),
            body: JSON.stringify({ currentOdo, previousOdo, tripsDistance, previousDate, currentDate })
        });

        if (!response.ok) {
            throw await refused(response, 'Odometer verification failed');
        }

        return await response.json();
    }
};