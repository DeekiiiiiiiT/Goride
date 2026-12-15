import { roamFleetSignupUrl } from '@roam/api-client';

/** Setup step marker: About you saved, phone number next. */
export const GOOGLE_ONBOARDING_PHONE = 'g_phone';
/** Setup step marker: phone saved, "How do you drive?" next. */
export const GOOGLE_ONBOARDING_ARCHETYPE = 'g_archetype';

export function defaultRoamFleetSignupUrl(): string {
  return roamFleetSignupUrl({ from: 'roamdriver' });
}
