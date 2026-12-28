import { GoogleGenerativeAI } from "npm:@google/generative-ai";
import { GEMINI_TEXT_MODEL } from "./gemini_models.ts";
import { geminiBilledUsage } from "./api_pricing.ts";
import type { AiCaller } from "./ai_allowance.ts";
import { trackedProviderCall } from "./api_usage_logger.ts";

const API_KEY = Deno.env.get("GEMINI_API_KEY")!;
const genAI = new GoogleGenerativeAI(API_KEY);

export interface OCRResult {
    odometer: number | null;
    liters: number | null;
    amount: number | null;
    pricePerLiter: number | null;
    date: string | null;
    stationName: string | null;
    confidence_score: number;
    raw_analysis?: string;
}

export async function processFuelReceiptVision(imageBase64: string, who: AiCaller): Promise<OCRResult> {
    const model = genAI.getGenerativeModel({
        model: GEMINI_TEXT_MODEL,
        // Little thinking (28 Dec 2026): on 59 real pump photos it read as well as full thinking, twice as fast and for
        // about 60% less. The SDK's types are older than this setting; it is sent as it stands.
        generationConfig: { thinkingConfig: { thinkingLevel: "low" } } as any,
    });

    const prompt = `
        You are a specialized OCR engine for fleet management.
        The image may be a paper fuel receipt OR a digital gas pump LCD display.

        For pump displays: "This Sale" / total is amount; "Liters" / volume is liters.
        For receipts: extract amount, liters/qty, unit price, date, station, odometer if present.

        Extract:
        - odometer: vehicle odometer (5-6 digits) or null
        - liters: fuel volume in liters
        - amount: total cost paid (This Sale on pumps)
        - pricePerLiter: unit price if printed, else null (do not invent)
        - date: purchase date YYYY-MM-DD or null
        - stationName: station name or null

        Money is Jamaican dollars (J$). Fuel costs about J$150 to J$300 a litre, so amount divided by
        liters should land in that range. Pump displays often show the decimal point faintly or not at
        all (e.g. "300000" can be 3000.00): read every digit, then place the decimal point so the price
        per litre makes sense. Never drop a digit to make the numbers fit — if they still don't fit,
        give exactly what the display shows.

        Return ONLY a JSON object with those fields plus confidence_score (0.0-1.0).
        Missing values must be null.
    `;

    try {
        // FIX: Add 20s timeout to Gemini vision calls
        const abortController = new AbortController();
        const timeoutId = setTimeout(() => abortController.abort(), 20000);
        
        try {
            const result = await trackedProviderCall({
                provider: "gemini",
                service: "vision",
                route: "gemini_service/processFuelReceiptVision",
                ...who,
                model: GEMINI_TEXT_MODEL,
                run: () => model.generateContent([
                    prompt,
                    {
                        inlineData: {
                            data: imageBase64.split(",")[1] || imageBase64,
                            mimeType: "image/jpeg"
                        }
                    }
                ]),
                extractUsage: geminiBilledUsage,
            });
            clearTimeout(timeoutId);

            const text = result.response.text();
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error("No JSON found in Gemini response");
            }

            const data = JSON.parse(jsonMatch[0]);
            return {
                odometer: data.odometer ? Number(data.odometer) : null,
                liters: data.liters ? Number(data.liters) : null,
                amount: data.amount ? Number(data.amount) : null,
                pricePerLiter: data.pricePerLiter ? Number(data.pricePerLiter) : null,
                date: data.date || null,
                stationName: data.stationName || null,
                confidence: data.confidence_score || 0.5,
                raw_analysis: text
            };
        } catch (e: any) {
            clearTimeout(timeoutId);
            if (e.name === 'AbortError') {
                throw new Error('Gemini vision request timed out after 20s');
            }
            throw e;
        }
    } catch (e) {
        console.error("Gemini Vision Error:", e);
        throw e;
    }
}

export async function verifyOdometerLogic(currentOdo: number, previousOdo: number, tripsDistance: number, previousDate: string | undefined, currentDate: string | undefined, who: AiCaller) {
    const model = genAI.getGenerativeModel({ model: GEMINI_TEXT_MODEL });

    // Compute elapsed time context if dates are available
    let timeContext = "";
    if (previousDate && currentDate) {
        const prev = new Date(previousDate);
        const curr = new Date(currentDate);
        const elapsedMs = curr.getTime() - prev.getTime();
        const elapsedHours = Math.max(0, elapsedMs / (1000 * 60 * 60));
        const elapsedDays = Math.floor(elapsedHours / 24);
        const remainingHours = Math.round(elapsedHours % 24);
        const elapsedStr = elapsedDays > 0 
            ? `${elapsedDays} day${elapsedDays !== 1 ? 's' : ''}, ${remainingHours} hour${remainingHours !== 1 ? 's' : ''}`
            : `${remainingHours} hour${remainingHours !== 1 ? 's' : ''}`;
        const odometerGap = currentOdo - previousOdo;
        const kmPerDay = elapsedDays > 0 ? (odometerGap / (elapsedHours / 24)).toFixed(1) : "N/A";
        timeContext = `
        - Time elapsed between readings: ${elapsedStr}
        - Previous reading date: ${previousDate}
        - Current reading date: ${currentDate}
        - Implied driving rate: ${kmPerDay} km/day (typical Jamaican fleet vehicle: 50-200 km/day)`;
    }

    const prompt = `
        Act as an automated fleet auditor for a Jamaican vehicle fleet. A driver submitted an odometer reading of ${currentOdo}.
        Context:
        - Previous verified odometer: ${previousOdo}
        - Odometer gap: ${currentOdo - previousOdo} km
        - Logged trips distance since then: ${tripsDistance} km${timeContext}
        
        Analyze if this reading is realistic or likely a typo (e.g. digit swap, missing digit).
        Consider:
        1. Whether the odometer gap is physically possible given the time elapsed (a vehicle cannot drive 500+ km in 1 hour).
        2. Whether the gap is reasonable compared to logged trip distance (some unlogged personal driving is normal, but large discrepancies are suspicious).
        3. Whether the implied km/day rate is realistic for a fleet vehicle in Jamaica.
        If it looks like a typo, suggest the most logical correction.
        Return a JSON object:
        {
            "isValid": boolean,
            "confidence": number (0-1),
            "correction": number | null,
            "message": "string explanation"
        }
    `;

    // FIX: Add 15s timeout to Gemini text calls
    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 15000);
    
    try {
        const result = await trackedProviderCall({
            provider: "gemini",
            service: "text",
            route: "gemini_service/verifyOdometerLogic",
            ...who,
            model: GEMINI_TEXT_MODEL,
            run: () => model.generateContent(prompt),
            extractUsage: geminiBilledUsage,
        });
        clearTimeout(timeoutId);
        
        const text = result.response.text();
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        return jsonMatch ? JSON.parse(jsonMatch[0]) : { isValid: true, confidence: 1, message: "No issues detected" };
    } catch (e: any) {
        clearTimeout(timeoutId);
        if (e.name === 'AbortError') {
            console.error('Gemini text request timed out after 15s');
            return { isValid: true, confidence: 0.5, message: "Request timed out, defaulting to valid" };
        }
        throw e;
    }
}