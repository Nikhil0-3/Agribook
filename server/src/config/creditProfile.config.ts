export type CreditProfileLang = 'en' | 'mr' | 'hi';

export const CREDIT_PROFILE_GUARD = {
  minClosedCycles: 1,
  minHistoryDays: 90
} as const;

export const CREDIT_PROFILE_WEIGHTS = {
  verified_income: 25,
  settlement_discipline: 20,
  cost_stability: 15,
  record_completeness: 15,
  receivables_health: 15,
  operating_history: 10
} as const;

export type CreditFactorKey = keyof typeof CREDIT_PROFILE_WEIGHTS;

export const CREDIT_PROFILE_THRESHOLDS = {
  /** Full 25 points at Rs 5,00,000 verified realised income across closed cycles (in integer paise). */
  verifiedIncomeFullScorePaise: 50_000_000,
  /** Settlement confirmed within 30 days of cycle harvest/close earns full settlement discipline share. */
  settlementWithinDays: 30,
  /** Cost stability evaluates coefficient of variation (sigma / mean) of cost/kg across up to 3 harvested cycles. */
  costStabilityLookbackCycles: 3,
  costStabilityZeroPointsCv: 0.6,
  /** Record completeness checks share of active entry days over the trailing 90 days; >=50% earns full 15 pts. */
  recordCompletenessWindowDays: 90,
  recordCompletenessFullScoreShare: 0.5,
  /** Receivables collected within 60 days of sale date count as healthy collections. */
  receivablesCollectedWithinDays: 60,
  /** Operating history scales linearly up to 24 months. */
  operatingHistoryCapMonths: 24,
  daysPerMonth: 30.4375
} as const;

export interface CreditBandDefinition {
  key: 'building' | 'developing' | 'strong' | 'well_documented';
  min: number;
  max: number;
  labels: Record<CreditProfileLang, string>;
}

export const CREDIT_PROFILE_BANDS: readonly CreditBandDefinition[] = [
  {
    key: 'building',
    min: 0,
    max: 40,
    labels: {
      en: 'Building',
      mr: 'बांधणी टप्प्यात',
      hi: 'निर्माण चरण में'
    }
  },
  {
    key: 'developing',
    min: 41,
    max: 65,
    labels: {
      en: 'Developing',
      mr: 'विकसनशील',
      hi: 'विकासशील'
    }
  },
  {
    key: 'strong',
    min: 66,
    max: 85,
    labels: {
      en: 'Strong',
      mr: 'भक्कम नोंदी',
      hi: 'मजबूत रिकॉर्ड'
    }
  },
  {
    key: 'well_documented',
    min: 86,
    max: 100,
    labels: {
      en: 'Well documented',
      mr: 'सुव्यवस्थित नोंदी',
      hi: 'सुव्यवस्थित रिकॉर्ड'
    }
  }
] as const;

export const CREDIT_FACTOR_LABELS: Record<CreditFactorKey, Record<CreditProfileLang, string>> = {
  verified_income: {
    en: 'Verified income',
    mr: 'पडताळलेले उत्पन्न',
    hi: 'सत्यापित आय'
  },
  settlement_discipline: {
    en: 'Settlement discipline',
    mr: 'हिशोब पूर्णत्व शिस्त',
    hi: 'निपटान अनुशासन'
  },
  cost_stability: {
    en: 'Cost stability',
    mr: 'खर्च स्थिरता',
    hi: 'लागत स्थिरता'
  },
  record_completeness: {
    en: 'Record completeness',
    mr: 'नोंद नियमितता',
    hi: 'रिकॉर्ड पूर्णता'
  },
  receivables_health: {
    en: 'Receivables health',
    mr: 'उधारी वसुली स्थिती',
    hi: 'बकाया वसूली स्थिति'
  },
  operating_history: {
    en: 'Operating history',
    mr: 'नोंद कालावधी',
    hi: 'संचालन अवधि'
  }
};

export const CREDIT_PROFILE_DISCLAIMER: Record<CreditProfileLang, string> = {
  en: 'This is an indicative profile built from your own records. It is not a credit score, not a credit decision, and has not been validated against lending outcomes.',
  mr: 'हे तुमच्या स्वतःच्या नोंदींवरून तयार केलेले सूचक विवरण आहे. हा पत गुणांक नाही, कर्ज निर्णय नाही आणि कर्ज परिणामांशी याची पडताळणी केलेली नाही.',
  hi: 'यह आपके अपने रिकॉर्ड से बना एक संकेतक विवरण है। यह कोई क्रेडिट स्कोर नहीं है, ऋण निर्णय नहीं है, और ऋण परिणामों के विरुद्ध इसकी पुष्टि नहीं की गई है।'
};
