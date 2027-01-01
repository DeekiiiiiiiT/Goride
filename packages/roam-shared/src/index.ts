export { ErrorBoundary } from './ErrorBoundary';
export {
  isJaaStatementLedgerRow,
  STATEMENT_IMPORT_SOURCES,
  type JaaLedgerEntryLike,
} from './fuel/jaaStatementLedger';
export {
  isUnlinkedCardCharge,
  countUnlinkedCardCharges,
  computeGasCardStatementDriftByCard,
  computeGasCardStatementDriftSummary,
  gasCardStatementDriftBlocks,
  isOrphanOpsGasCardSpend,
  type UnlinkedCardChargeEntryLike,
  type GasCardStatementDrift,
  type GasCardStatementDriftSummary,
} from './fuel/jaaUnlinkedCardCharge';
export {
  buildAdoptedOpsEntry,
  planStatementPurge,
  unlinkOpsFromDeletedStatement,
  validateAdoptPreconditions,
  type StatementPurgePlan,
} from './fuel/jaaStatementAdoption';
export {
  WEEK_SEALED_MATCH_CODE,
  countSealedMatchRefusals,
  datesAndOrgForMatchPair,
} from './fuel/jaaMatchSeal';
export {
  matchJaaStatementToDriverLogs,
  isSamePumpStop,
  applyFuelMatchLinks,
  buildJaaMatchUpdates,
  collectJaaStatementReceiptNumbers,
  hydrateStatementsFromCards,
  type FuelEntryLike,
  type FuelCardLike,
  type FuelMatchPair,
  type FuelMatchStatus,
  type JaaMatchApplySummary,
} from './fuel/jaaFuelStatementMatcher';
export {
  blendedDriverShareRatio,
  blendedDriverShareRatioFromReport,
} from './fuel/blendedDriverShareRatio';
export {
  applyFuelCardAssignmentChange,
  ensureOpenAssignmentFromCurrent,
  buildFuelCardAssignmentWindows,
  driverIdAtCardTime,
  type FuelCardAssignmentHistoryEntry,
  type FuelCardWithAssignmentHistory,
  type ApplyFuelCardAssignmentOpts,
} from './fuel/fuelCardAssignmentHistory';
export { MEDIA_BASE_URL, mediaPublicUrl } from './storage/mediaUrl';
export {
  pictureStateLabel,
  vehiclePictureSrc,
  type PictureDisplayStatus,
  type PictureSlot,
} from './storage/vehiclePicture';
export {
  fitWithin,
  shrinkPhoto,
  uploadToStorage,
  type FinishedUpload,
  type StartUploadResponse,
  type UploadToStorageOptions,
} from './storage/uploadToStorage';
export { LogoTile, logoOf, namesOf, plainName, type CompanyLogo, type LogoGroup } from './logos/companyLogo';
