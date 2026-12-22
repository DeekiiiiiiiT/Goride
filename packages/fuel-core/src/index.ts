export {
  FALLBACK_EFFICIENCY_KM_L,
  GAP_ANOMALY_PCT,
  SEVERE_GAP_PCT,
  TANK_OVERFLOW_MULT,
  UNACCOUNTED_DISTANCE_DEDUCTION_KM,
} from './constants.ts';

export {
  resolvePricePerLiter,
  type FuelPriceSource,
  type ResolvePricePerLiterInput,
  type ResolvePricePerLiterResult,
} from './resolvePricePerLiter.ts';

export {
  resolveFuelBrainFlags,
  FLEET_USE_FUEL_BRAIN,
  FLEET_CYCLE_HEALTH,
  FUEL_BRAIN_SHADOW_COMPARE,
  FUEL_BRAIN_FLAGS,
  type FuelBrainRuntimeFlags,
} from './fuelBrainFlags.ts';

export {
  resolveRetailEstimate,
  pickMarkupForDate,
  isPriceOutlier,
  medianPositive,
  DEFAULT_PRICE_OUTLIER_PCT,
  type FuelGrade,
  type PetrojamWholesaleRow,
  type RetailMarkupVersion,
  type RetailEstimateResult,
} from './retailPriceEstimate.ts';

export {
  enterpriseFuelSyncIdempotencyKey,
  pickLiveSettlementKey,
  reversedTransactionIds,
  fuelSettlementEntryYmd,
} from './settlementShared.ts';

export {
  assembleWeekSnapshotsFromCalcInput,
  assembleWeekSnapshotsFromRawEntries,
  companyCoveragePercentFromFuelRule,
  driverShareRatioFromFuelRule,
  pickSettlePoolEntries,
  resolveEntryDriverRatio,
  weekSnapshotMoneyDelta,
  type BuiltWeekSnapshot,
  type WeekSnapCategoryCosts,
  type WeekSnapDriverContext,
  type WeekSnapEntry,
  type WeekSnapFuelRule,
} from './weekSnapshotEngine.ts';

export {
  assembleLeftoverWeekMoney,
  capPurposeKmToOdometer,
  computeMiscellaneousCost,
  computeWindowTimingCost,
  computeWindowTimingLiters,
  computeFirstFillTimingLiters,
  computeUnattributedFillLiters,
  computeUnattributedFillCost,
  getCategoryCoverageSplit,
  getCompanyCoveragePercent,
  splitAllCategoryCosts,
  sumCategoryShare,
  assertCategoryCostsTieSpend,
  isKnownCoverageType,
  coverageRuleIsResolved,
  type CategoryCosts,
  type CategorySplit,
  type FuelCoverageCategory,
  type FuelCoverageRule,
} from './fuelCoverageSplit.ts';

export {
  deriveWindowMoneyFromEntries,
  type WindowMoneyEntry,
  type EfficiencySource,
  type DeriveWindowMoneyResult,
  type DeriveWindowMoneyOpts,
} from './deriveWindowMoneyFromEntries.ts';

export {
  deriveFuelExpenseStatus,
  fuelExpenseStatusIsFinalized,
  fuelExpenseStatusLabel,
  isFuelReconPeriodLocked,
  type FuelExpenseStatus,
  type FuelReconPeriodLockRow,
} from './fuelReconPeriodStatus.ts';

export {
  FUEL_MISC_MAX_RATIO,
  FUEL_MISC_MAX_ABS_JMD,
  FUEL_MISC_SCALED_ABS_RATIO,
  fuelMiscAbsCapJmd,
  isOverExplainedFuelWeek,
  isFuelMiscWithinGate,
  floorMiscForSplit,
  classifyFuelMiscResidual,
  isOverExplainedResidual,
  isUnderExplainedResidual,
  listOverExplainedResidualRows,
  listUnderExplainedResidualRows,
  residualFlagsFromSpendRows,
  residualSpendRowsFromSnapshots,
  isUnattributedBeyondGate,
  classifyUnattributedResidual,
  type FlooredMiscSplit,
  type FuelMiscResidualKind,
  type FuelResidualSpendRow,
  type FuelResidualBlockerRow,
} from './fuelFinalizeGate.ts';

export {
  evaluateFuelWeekClosable,
  fuelWeekIsClosable,
  formatFuelWeekLabel,
  openPriorWeeksCarryMessage,
  priorWeeksOpenMessage,
  type EvaluateFuelWeekClosableInput,
  type FuelWeekClosableBlocker,
} from './evaluateFuelWeekClosable.ts';

export {
  computeFuelWeek,
  applyPersonalAllowanceAbsorb,
  diffWeekCalc,
  weekCalcMatches,
  type ComputeFuelWeekInput,
  type WeekCalc,
} from './computeFuelWeek.ts';

export {
  FUEL_RESIDUAL_DISPOSITIONS,
  isFuelResidualDisposition,
  validateDisposition,
  type FuelResidualDisposition,
  type FuelResidualDispositionRecord,
} from './fuelResidualDisposition.ts';

export {
  precomputeFuelFillDrivers,
  indexTripsByVehicleYmd,
} from './precomputeFuelFillDrivers.ts';

export {
  unwrapFuelEntriesPayload,
  type FuelEntriesListMeta,
} from './unwrapFuelEntriesPayload.ts';

export {
  metaFlagOn,
  isStationGateHeld,
  isRoamCheckingStation,
  isLedgerFuelExpenseRow,
  isFuelCategory,
  isFuelReimbursement,
  isPendingFuelQueueRow,
  isAdminManualFuelWithProvidedOdometer,
  isLogReviewEligible,
  isPendingReadyForReview,
  isPendingTabRow,
  isStationHeldQueueRow,
  fuelTxDateYmd,
  holdReasonForUnapprovedTx,
  listUnapprovedFuelTxInWindow,
  listAwaitingCashStatement,
  listStaleAwaitingCashStatement,
  countFuelReviewQueueWork,
  countSplitVarianceFromFuelEntries,
  isUnresolvedSplitVariance,
  acknowledgeSplitVarianceMeta,
  type FuelReviewQueueTx,
  type FuelClassifyFields,
  type FuelUnapprovedHoldReason,
  type FuelUnapprovedTxBlocker,
  type FuelReviewQueueCounts,
} from './fuelReviewQueue.ts';

export {
  AWAITING_CASH_STALE_DAYS,
  normalizeSplitCashResolvedMeta,
  assertSplitCashInvariant,
  cashExpenseAmount,
  resolveSplitCashAcceptDerived,
  resolveSplitCashManual,
  resolveSplitCashVoid,
  closeCardCoveredSplitCash,
  resolveSplitCashFromStatement,
  isStatementSettledSplitCash,
  stampCashRehomed,
  stampSplitVarianceSiblingAudit,
  isAwaitingCashTx,
  isCardCoveredClosedTx,
  isVoidedSplitCashTx,
  daysAwaitingCash,
  isStaleAwaitingCash,
  classifySplitCashState,
  impliedSplitPumpPerLiter,
  splitPumpPriceOutlierPatch,
  describeSplitCashRehome,
  describeSplitCashRehomeBlocked,
  classifySplitCashPeriodLanding,
  applySplitCashMatchToTx,
  splitCashAlreadySet,
  splitCashAwaitingSaveBlocked,
  awaitingStatementRowAction,
  type SplitCashState,
  type SplitCashResolveAction,
  type SplitCashResolveActor,
  type SplitCashTxPatch,
  type CashRehomeStamp,
  type SplitCashClassifyFields,
  type SplitPumpPriceOutlierPatch,
  type SplitCashRehomeBlockedReason,
  type SplitCashPeriodLandingDecision,
  type SplitCashMatchDriverMeta,
  type SplitCashMatchTxInput,
  type ApplySplitCashMatchResult,
} from './fuelSplitCashLifecycle.ts';

export { calculateFuelCycles } from './fuelCycleEngine.ts';

export {
  FuelCalculationService,
  type PersonalAllowanceReconContext,
  type VehicleDeadheadInput,
  type FuelBrainClassificationInput,
} from './fuelCalculationService.ts';

export {
  classifyAnchor,
  resolveTankCapacity,
  isStableCycleId,
  mintCycleId,
  SOFT_ANCHOR_THRESHOLD,
  CAPACITY_CLOSE_THRESHOLD,
  type AnchorClassifyInput,
  type AnchorClassifyResult,
} from './fuelAnchorLogic.ts';

export {
  evaluateCycleClose,
  resolveCycleCloseMode,
  closeOpenCycleAtWeekBoundary,
  SINGLE_FILL_FULL_THRESHOLD,
  type CycleCloseMode,
  type CloseDecision,
} from './fuelCycleClosePolicy.ts';

export {
  toEntryYmd,
  isEntryInInclusiveYmdRange,
  isEntryInHalfOpenYmdRange,
  entriesInFuelWeek,
  bucketClosesInFuelWeek,
  selectOdometerBucketsClosingInWeek,
} from './fuelWeekRange.ts';

export {
  evaluateStopToStopConservation,
  stopToStopIsReconciled,
  sumBucketLiters,
  sumBucketDistanceKm,
  chainSpanKm,
  gpsVsOdoWithinTolerance,
  stopToStopClosableFlagsFromConservation,
  evaluateStopToStopFromSnapshots,
  STOP_TO_STOP_VOLUME_TOLERANCE_PCT,
  STOP_TO_STOP_GPS_TOLERANCE_PCT,
  STOP_TO_STOP_GPS_TOLERANCE_KM,
  type StopToStopConservationResult,
} from './stopToStopConservation.ts';

export {
  classifyStopToStopBucketRemediation,
  sortBucketsForRemediation,
  summarizeStopToStopRemediation,
  inventoryStopToStopWeekBlockers,
  type StopToStopRemediationKind,
  type StopToStopBucketRemediation,
  type StopToStopWeekBlockerInventory,
} from './classifyStopToStopBucketRemediation.ts';

export {
  applyStopToStopGapAccepts,
  findStopToStopGapAccept,
  isStopToStopGapAcceptable,
  stopToStopGapAcceptMatchKey,
  bucketStopToStopGapAcceptMatchKey,
  upsertStopToStopGapAccepts,
  revokeStopToStopGapAccept,
  validateStopToStopGapAcceptRequest,
  type StopToStopGapAccept,
  type StopToStopGapAcceptDisposition,
  type StopToStopClosableFlagSet,
} from './applyStopToStopGapAccepts.ts';

export {
  calculateOdometerBuckets as calculateOdometerBucketsEngine,
  isTripInFillWindow,
  fillInstantMs,
} from './odometerBucketEngine.ts';
export {
  GAP_DEDUCTION_TX_TYPE,
  STOP_TO_STOP_ENGINE_VERSION,
  gapChargeIdempotencyKey,
  assertPeriodNotLockedForGapCharge,
  assertGapChargeDualControl,
  assertGapChargeRecommendOverwrite,
  driversInBucketWindow,
  resolveGapChargeDriver,
  buildGapDeductionTransaction,
  type GapChargeRecommendation,
} from './stopToStopGapCharge.ts';

export { getTotalTripRideshareKm, sumTripRideshareKm } from './tripRideshareKm.ts';

export { LEFTOVER_BUCKETS, type LeftoverBucket } from './leftoverSplit.ts';
export { getTripGrossRevenue } from './tripGrossRevenue.ts';

export {
  computePersonalAllowanceSplit,
  buildPersonalAllowanceMetadata,
  mergePersonalAllowanceDefaults,
  DEFAULT_PERSONAL_ALLOWANCE,
  type PersonalAllowanceSplitResult,
} from './personalAllowance.ts';

export {
  pickScenarioForDriverMembership,
  pickScenarioForDriverWeek,
  resolveDriverVersionForWeek,
} from './fuelPolicyVersion.ts';

export { resolveFuelFillDriver, stampAttributedDriverIds } from './resolveFuelFillDriver.ts';

export { selectWeekFuelFills, sumWeekFuelFills, type WeekFuelFill } from './selectWeekFuelFills.ts';

export {
  filterFuelOpsLogEntries,
  fuelOpsLiters,
  fuelTankLiters,
  fuelPriceLiters,
  fuelOpsPriceLiters,
  fuelOpsSpendAmount,
  fuelOpsCashAmount,
  isFuelOpsLogEntry,
  isGasCardFuelEntry,
  isOutOfPocketFuelEntry,
  countsInGasCardSpend,
  countsInFuelLogSpend,
  isJaaStatementLedgerRow,
} from './fuelOpsEligibility.ts';

export {
  normalizeFuelPaymentSourceEnum,
  resolveFuelPaymentSource,
  isCashStyleFuelPaymentSource,
  isCompanyCashFuelPaymentSource,
  isCompanyCashFuelEntry,
  companyPaidFromOf,
  type CompanyPaidFrom,
  fuelPaymentSourceDisplayLabel,
  fuelPaymentSourceToMeta,
  isGasCardFuelEntry as isGasCardFuelEntryFromPayment,
  isOutOfPocketFuelEntry as isOutOfPocketFuelEntryFromPayment,
  fuelPaymentPartitionKind,
  resolveEntryPaymentRaw,
  type FuelPaymentSourceEnum,
  type FuelPaymentSourceMeta,
} from './fuelPaymentSource.ts';

export {
  SPLIT_RECON_TOLERANCE_FLOOR_JMD,
  SPLIT_RECON_TOLERANCE_PCT,
  splitReconTolerance,
  deriveSplitCashAmount,
  deriveSplitCardAmount,
  validateSplitPumpAmounts,
  validateSplitCashAmounts,
  metaOfSplit,
  isSplitFillMeta,
  isSplitVolumeOwner,
  isSplitNonVolumeOwner,
  isAwaitingCashStatement,
  evaluateSplitStatementRecon,
  evaluateSplitCardRecon,
  splitReconMetadataPatch,
  buildCashSplitMetadata,
  buildCardSplitMetadata,
  type FuelSplitRole,
  type FuelSplitMetadata,
  type SplitPumpValidation,
  type SplitCashValidation,
  type SplitReconResult,
} from './fuelSplitPayment.ts';

export {
  UNASSIGNED_FUEL_DRIVER_ID,
  type FuelEntry,
  type FuelCycle,
  type FuelScenario,
  type FuelRule,
  type WeeklyFuelReport,
  type FuelCalcTrip,
  type FuelCalcVehicle,
  type PersonalAllowanceTierConfig,
  type QuotaConfig,
  type OdometerBucket,
  type OdometerBucketAnchor,
} from './fuelTypes.ts';

// Fuel engine v3 (fuel enterprise audit F-01): priced from the fuel bought.
export {
  FUEL_ENGINE_V3_VERSION,
  applyFuelV3ToReport,
  applyMultiCarPersonalAllowance,
  combineFuelV3,
  fuelV3PreviewRows,
  priceFuelWeekV3,
  type FuelV3Combined,
  type FuelV3Input,
  type FuelV3Line,
  type FuelV3PreviewRow,
  type FuelV3Purpose,
  type FuelV3Result,
} from './fuelEngineV3.ts';

// Fuel checks part (fuel enterprise audit Part J screens 4, 5).
export {
  buildFuelWeekChecks,
  type AwaitingCardFill,
  type FuelWeekChecks,
  type PossibleFillCheck,
  type WeekChecksDisposition,
  type WeekStretch,
} from './fuelWeekChecks.ts';

// Driver Settlements fuel lines (fuel enterprise audit Part J screens 13, 14).
export {
  buildDriverWeekFuel,
  type DriverWeekFuel,
  type DriverWeekFuelLine,
  type DriverWeekFuelState,
  type DriverWeekLineRow,
} from './driverWeekFuelLines.ts';
export {
  fuelFillLoggedFrom,
  fuelFillEditRight,
  fuelFillLockMessage,
  isFuelFillWeekClosed,
  type FuelFillLoggedFrom,
  type FuelFillEditRight,
  type FuelFillLike,
} from './fuelFillEditRight.ts';
