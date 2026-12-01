import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

export const SEASON_VALUES = ['all', 'kharif2026', 'rabi2026', 'annual'] as const;
export type SeasonValue = (typeof SEASON_VALUES)[number];

export function useSeasonFilter() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawSeason = searchParams.get('season');
  const season = rawSeason && rawSeason.trim() ? rawSeason.trim() : 'all';

  const setSeason = useCallback(
    (nextSeason: string) => {
      const next = new URLSearchParams(searchParams);
      if (!nextSeason || nextSeason === 'all') {
        next.delete('season');
      } else {
        next.set('season', nextSeason);
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const seasonQuery = season !== 'all' ? `?season=${encodeURIComponent(season)}` : '';

  const withSeason = useCallback(
    (path: string) => {
      if (season === 'all') return path;
      const separator = path.includes('?') ? '&' : '?';
      return `${path}${separator}season=${encodeURIComponent(season)}`;
    },
    [season]
  );

  return { season, setSeason, seasonQuery, withSeason };
}
