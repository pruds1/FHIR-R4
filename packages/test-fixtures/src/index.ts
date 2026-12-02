export {
  ADT_A01,
  ADT_A03,
  ADT_A04,
  ADT_A08,
  ADT_BAD_VERSION,
  ADT_MISSING_PID,
  ADT_UNSUPPORTED,
  ORU_R01,
  segment,
} from './messages';

/** Published LOINC codes used by the synthetic ORU fixture. Local codes use assigning authority 99LAB. */
export const DOCUMENTED_LOINC = ['58410-2', '718-7', '6690-2'] as const;
