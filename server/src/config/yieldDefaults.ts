export type YieldLang = 'en' | 'mr' | 'hi';

export interface ReferenceYieldDefaultItem {
  crop_key: string;
  names: Record<YieldLang, string>;
  yield_kg_per_acre: number;
  aliases: readonly string[];
}

export const YIELD_BAND_PCT = 0.15;
export const MIN_OWN_HISTORY_CLOSED_CYCLES = 2;
export const YIELD_REFRENCES_DISCLAIMER: Record<YieldLang, string> = {
  en: 'Reference values are typical Maharashtra benchmarks (editable, not authoritative).',
  mr: 'संदर्भ उत्पादन हे सर्वसाधारण महाराष्ट्र मानक आहेत (संपादनीय, अंतिम किंवा अधिकृत नाहीत).',
  hi: 'संदर्भ उपज सामान्य महाराष्ट्र मानक हैं (संपादनीय, आधिकारिक नहीं)।'
};

export const DEFAULT_REFERENCE_YIELD_ROWS: readonly ReferenceYieldDefaultItem[] = [
  {
    crop_key: 'tomato',
    names: { en: 'Tomato', mr: 'टोमॅटो', hi: 'टमाटर' },
    yield_kg_per_acre: 10000,
    aliases: ['tomato', 'tomatoes', 'टोमॅटो', 'टमाटर']
  },
  {
    crop_key: 'onion',
    names: { en: 'Onion', mr: 'कांदा', hi: 'प्याज' },
    yield_kg_per_acre: 8000,
    aliases: ['onion', 'onions', 'कांदा', 'प्याज', 'kanda']
  },
  {
    crop_key: 'soybean',
    names: { en: 'Soybean', mr: 'सोयाबीन', hi: 'सोयाबीन' },
    yield_kg_per_acre: 800,
    aliases: ['soybean', 'soya', 'soyabean', 'सोयाबीन']
  },
  {
    crop_key: 'sugarcane',
    names: { en: 'Sugarcane', mr: 'ऊस', hi: 'गन्ना' },
    yield_kg_per_acre: 40000,
    aliases: ['sugarcane', 'cane', 'ऊस', 'गन्ना', 'oos']
  },
  {
    crop_key: 'mango',
    names: { en: 'Mango', mr: 'आंबा', hi: 'आम' },
    yield_kg_per_acre: 3500,
    aliases: ['mango', 'alphonso', 'kesar', 'आंबा', 'आम']
  },
  {
    crop_key: 'pomegranate',
    names: { en: 'Pomegranate', mr: 'डाळिंब', hi: 'अनार' },
    yield_kg_per_acre: 5000,
    aliases: ['pomegranate', 'dalimb', 'डाळिंब', 'अनार']
  }
] as const;

export function normalizeYieldCropKey(rawName: string | null | undefined): string {
  const token = (rawName ?? '').trim().toLowerCase();
  if (!token) return '';
  for (const item of DEFAULT_REFERENCE_YIELD_ROWS) {
    if (
      item.crop_key === token ||
      item.names.en.toLowerCase() === token ||
      item.names.mr.toLowerCase() === token ||
      item.names.hi.toLowerCase() === token ||
      item.aliases.some((a) => token.includes(a.toLowerCase()))
    ) {
      return item.crop_key;
    }
  }
  return token.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}
