export interface LocalizedNamesMap {
  en?: string;
  mr?: string;
  hi?: string;
}

export function pickLocalizedName(
  names: LocalizedNamesMap | null | undefined,
  lang?: string | null,
  fallback = ''
): string {
  const safeLang = (lang ?? 'en').trim();
  if (safeLang.startsWith('mr')) {
    return (names?.mr || names?.en || fallback).trim();
  }
  if (safeLang.startsWith('hi')) {
    return (names?.hi || names?.en || fallback).trim();
  }
  return (names?.en || fallback).trim();
}
