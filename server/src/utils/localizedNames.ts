export type SupportedLanguage = 'en' | 'mr' | 'hi';

export interface LocalizedNamesMap {
  en: string;
  mr: string;
  hi: string;
}

export function normalizeLocalizedNames(input: {
  names?: Partial<LocalizedNamesMap> | null;
  name?: string | null;
  canonical_name?: string | null;
  local_name?: string | null;
  name_local?: string | null;
}): LocalizedNamesMap {
  return {
    en: (input.names?.en ?? input.name ?? input.canonical_name ?? '').trim(),
    mr: (input.names?.mr ?? input.local_name ?? input.name_local ?? '').trim(),
    hi: (input.names?.hi ?? '').trim()
  };
}

export function pickLocalizedName(
  names: Partial<LocalizedNamesMap> | null | undefined,
  lang?: string | null,
  fallback = ''
): string {
  const normalizedLang: SupportedLanguage = lang?.startsWith('mr')
    ? 'mr'
    : lang?.startsWith('hi')
      ? 'hi'
      : 'en';

  if (normalizedLang === 'mr') {
    return (names?.mr || names?.en || fallback).trim();
  }
  if (normalizedLang === 'hi') {
    return (names?.hi || names?.en || fallback).trim();
  }
  return (names?.en || fallback).trim();
}
