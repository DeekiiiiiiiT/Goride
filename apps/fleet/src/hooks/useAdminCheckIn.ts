import { useState } from 'react';
import { getSupabaseFunctionsBaseUrl } from '../utils/supabase/info';
import { requireAuthHeaders } from '../utils/authHeaders';
import { WeeklyCheckIn } from '../types/check-in';

export function useAdminCheckIn() {
    const [isReviewing, setIsReviewing] = useState(false);

    /** `odometer`: typed by the fleet from the photo when the hand-over came with "number to follow". */
    const reviewCheckIn = async (checkInId: string, status: 'approved' | 'rejected', notes?: string, odometer?: number) => {
        setIsReviewing(true);
        try {
            const response = await fetch(`${getSupabaseFunctionsBaseUrl()}/fleet-core/check-ins/review`, {
                method: 'POST',
                headers: await requireAuthHeaders(),
                body: JSON.stringify({ checkInId, status, managerNotes: notes, ...(odometer != null ? { odometer } : {}) })
            });
            
            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || "Review failed");
            }
            return true;
        } catch (e) {
            console.error("Error reviewing check-in:", e);
            throw e;
        } finally {
            setIsReviewing(false);
        }
    };

    return { reviewCheckIn, isReviewing };
}
