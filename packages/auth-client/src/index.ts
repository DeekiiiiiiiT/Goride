export {
  createRoamAuthClient,
  supabase,
  supabaseDriverApp,
  supabaseDriverAdmin,
  supabaseHaulApp,
  supabaseHaulAdmin,
  supabaseCourierApp,
  supabaseCourierAdmin,
  supabaseRidesAdmin,
  supabaseDashAdmin,
  supabaseDashPartner,
  supabaseDashCommand,
  supabaseDashCustomer,
  supabaseFleetAdmin,
  supabaseEnterpriseApp,
  supabaseEnterpriseAdmin,
  supabasePlugApp,
} from './supabase';
export { supabaseRecovery, inviteLinkSession, recoveryLinkSession, openRecoveryLink, isPasswordRecoveryUrl } from './supabaseRecovery';
export { PasswordRecoveryPage } from './components/PasswordRecoveryPage';
export type { PasswordRecoveryPageProps, PasswordRecoveryView } from './components/PasswordRecoveryPage';
export { AuthRecoveryGate } from './components/AuthRecoveryGate';
export type { AuthRecoveryGateProps } from './components/AuthRecoveryGate';
export { TestCopyBar, isLocalSupabaseUrl } from './components/TestCopyBar';
export {
  AUTH_RECOVERY_REDIRECTS,
  recoveryRedirectForSurface,
  recoveryRedirectForCurrentOrigin,
  recoveryRedirectForProduct,
} from './authRecoveryRedirects';
export type { AuthRecoverySurface, RecoveryProductKey } from './authRecoveryRedirects';
export { requestPasswordReset } from './requestPasswordReset';
export { useForgotPassword } from './hooks/useForgotPassword';
export type { UseForgotPasswordOptions } from './hooks/useForgotPassword';
export {
  rememberRecoverySignInHref,
  consumeRecoverySignInHref,
} from './recoverySignInStorage';
export { shouldMainClientDetectSessionInUrl } from './detectSessionInUrl';
export * from './permissions';
export * from './enterpriseCustomerPermissions';
export * from './platformPermissions';
export * from './roleHierarchy';
export * from './hooks/usePermissions';
export * from './oauthRoleGuard';
export * from './oauthProfile';
export * from './jwtRole';
export * from './productAdminRoles';
export * from './dominionPermissions';
export {
  ADMIN_INCORRECT_CREDENTIALS,
  DOMINION_ACCESS_DENIED_MESSAGE,
  adminPasswordFailureMessage,
  dominionAccessDeniedMessage,
  recordDominionAccessDenied,
  clearDominionAccessDenied,
  flashAdminLoginError,
  consumeAdminLoginErrorFlash,
} from './adminLoginErrors';
