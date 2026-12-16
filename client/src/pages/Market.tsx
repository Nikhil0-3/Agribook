import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  MapPin,
  RefreshCw,
  Search,
  Store,
  TrendingUp
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { useTranslation } from 'react-i18next';
import { pickLocalizedName } from '../lib/localizedNames';
import {
  useMarketCommodityDetail,
  useMarketDistricts,
  useMarketForecast,
  useMarketMandis,
  useMarketPrices,
  useMarketRecent,
  useMarketSearch,
  useMarketYourCrops,
  useRefreshMarket,
  type MarketPriceRow
} from '../api/market';
import { ApiClientError } from '../stores/authStore';
import { useCycles } from '../api/plotsAndCycles';
import { CycleSalesSection } from '../components/domain/CycleSalesSection';
import { ReceivablesSection } from '../components/domain/ReceivablesSection';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ChipGroup,
  DateField,
  EmptyState,
  Input,
  SectionCard,
  Select,
  Table,
  Tabs,
  notify,
  type TableColumn
} from '../components/ui';
import { LazyChart } from '../components/ui/LazyChart';
import {
  formatDate,
  formatINR,
  formatNumber,
  getCurrencyPrefix,
  getDateLocale,
  toLocaleDigits
} from '../lib/format';
import { useSeasonFilter } from '../lib/season';
import { useAuthStore } from '../stores/authStore';

function formatCompactMarketDay(iso: string | null | undefined, language: string): string {
  if (!iso) return '—';
  return formatDate(iso, { day: 'numeric', month: 'short', timeZone: 'UTC' }, language);
}

function getTodayUtcYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function isSameUtcDay(iso: string | null | undefined, targetYmd: string): boolean {
  if (!iso) return false;
  return String(iso).slice(0, 10) === targetYmd;
}

function computeGapDays(currIso: string | null | undefined, prevIso: string | null | undefined): number {
  if (!currIso || !prevIso) return 0;
  const currMs = Date.parse(`${String(currIso).slice(0, 10)}T00:00:00Z`);
  const prevMs = Date.parse(`${String(prevIso).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(currMs) || !Number.isFinite(prevMs) || currMs <= prevMs) return 0;
  return Math.round((currMs - prevMs) / (24 * 60 * 60 * 1000));
}

function resolveVsHeaderDate(rows: ReadonlyArray<MarketPriceRow>): string | null {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const prevIso = row.prev_arrival_date ? String(row.prev_arrival_date).slice(0, 10) : null;
    if (!prevIso) continue;
    counts.set(prevIso, (counts.get(prevIso) ?? 0) + 1);
  }
  if (counts.size === 0) return null;
  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]));
  return sorted[0]?.[0] ?? null;
}

export default function Market() {
  const { t, i18n } = useTranslation();
  const { season } = useSeasonFilter();
  const user = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);
  const marketEnabled = useAuthStore((s) => s.marketEnabled);

  const [tab, setTab] = useState<'mandi' | 'sales' | 'receivables'>(
    marketEnabled ? 'mandi' : 'sales'
  );

  const canRefresh = user?.role === 'owner' || user?.role === 'superadmin';
  const farmDistrict = typeof farm?.district === 'string' ? farm.district : '';

  const [commodityQuery, setCommodityQuery] = useState('');
  const [mandiQuery, setMandiQuery] = useState('');
  const [category, setCategory] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedCommodityKey, setSelectedCommodityKey] = useState('');
  const [selectedMandiName, setSelectedMandiName] = useState('');
  const [radiusKm, setRadiusKm] = useState<'50' | '150' | '300' | 'all'>('150');

  const { data: cycles } = useCycles(season);
  const { data: yourCrops } = useMarketYourCrops(marketEnabled);
  const { data: districtsData } = useMarketDistricts(undefined, marketEnabled);

  const {
    data: searchData,
    isLoading: searchLoading,
    isError: searchError,
    refetch: refetchSearch
  } = useMarketSearch(
    {
      q: commodityQuery.trim() || undefined,
      category: category || undefined,
      district: selectedDistrict || undefined,
      date: selectedDate || undefined
    },
    marketEnabled && tab === 'mandi'
  );

  const { data: mandisData, isLoading: mandisLoading } = useMarketMandis(
    {
      district: selectedDistrict || undefined,
      q: mandiQuery.trim() || undefined
    },
    marketEnabled && tab === 'mandi'
  );

  const searchItems = useMemo(() => searchData?.items ?? [], [searchData?.items]);
  const quotedItems = useMemo(
    () => searchItems.filter((item) => item.market_count > 0),
    [searchItems]
  );

  useEffect(() => {
    if (selectedCommodityKey && searchItems.some((i) => i.commodity_key === selectedCommodityKey)) {
      return;
    }
    const activeCrop = cycles?.find((c) => c.status === 'active')?.crop_name?.trim().toLowerCase();
    const activeMatch = activeCrop
      ? quotedItems.find(
          (i) =>
            i.commodity_key === activeCrop || i.canonical_name.toLowerCase() === activeCrop
        )
      : undefined;
    const next = activeMatch ?? quotedItems[0] ?? searchItems[0];
    if (next) {
      setSelectedCommodityKey(next.commodity_key);
    }
  }, [selectedCommodityKey, searchItems, quotedItems, cycles]);

  const {
    data: commodityDetail,
    isLoading: detailLoading,
    isError: detailError,
    refetch: refetchDetail
  } = useMarketCommodityDetail(
    {
      key: selectedCommodityKey,
      district: selectedDistrict || undefined,
      date: selectedDate || undefined,
      days: 30,
      radius_km: radiusKm
    },
    marketEnabled && tab === 'mandi' && Boolean(selectedCommodityKey) && !selectedMandiName
  );

  const {
    data: mandiPricesData,
    isLoading: mandiPricesLoading
  } = useMarketPrices(
    {
      market: selectedMandiName || undefined,
      date: selectedDate || undefined
    },
    marketEnabled && tab === 'mandi' && Boolean(selectedMandiName)
  );

  const { data: recentMarketData } = useMarketRecent(
    {
      commodity: selectedCommodityKey,
      days: 3
    },
    marketEnabled && tab === 'mandi' && Boolean(selectedCommodityKey) && !selectedMandiName
  );

  const [forecastMarketOverride, setForecastMarketOverride] = useState('');
  useEffect(() => {
    setForecastMarketOverride('');
  }, [selectedCommodityKey]);

  const { data: forecastData } = useMarketForecast(
    {
      commodity: selectedCommodityKey,
      market: forecastMarketOverride || undefined
    },
    marketEnabled && tab === 'mandi' && Boolean(selectedCommodityKey) && !selectedMandiName
  );

  const refreshMutation = useRefreshMarket();
  const mountRefreshTriggeredRef = useRef(false);
  const [statusMode, setStatusMode] = useState<'cache' | 'live' | 'no_data' | 'budget'>('cache');
  const [budgetBannerMsg, setBudgetBannerMsg] = useState<string | null>(null);
  const [lastSyncOverride, setLastSyncOverride] = useState<string | null>(null);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);

  const activeArrivalDate = selectedMandiName
    ? mandiPricesData?.arrival_date
    : commodityDetail?.arrival_date ?? searchData?.arrival_date ?? yourCrops?.arrival_date;

  const noFreshDataLine = useMemo(() => {
    const compactDate = formatCompactMarketDay(activeArrivalDate, i18n.language);
    return compactDate !== '—'
      ? t('marketPage.statusNoFreshDataWithDate', { date: compactDate })
      : t('marketPage.statusNoFreshData');
  }, [activeArrivalDate, i18n.language, t]);

  const applyRefreshOutcome = (
    res: Awaited<ReturnType<typeof refreshMutation.mutateAsync>>,
    isManual: boolean
  ) => {
    const isNoData = res.status === 'no_data_from_source' || res.rows_upserted === 0;
    setLastSyncOverride(res.last_sync_at ?? null);
    setBudgetBannerMsg(null);
    setCooldownRemaining(res.cooldown_remaining_seconds ?? 60);

    if (isNoData) {
      setStatusMode('no_data');
      if (isManual) {
        notify.info(noFreshDataLine);
      }
      return;
    }

    setStatusMode('live');
    if (res.cooldown_active) {
      notify.info(t('marketPage.updatedJustNowMsg'));
    } else if (isManual) {
      notify.success(t('marketPage.refreshedMsg', { count: res.rows_upserted }));
    }
  };

  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownRemaining]);

  useEffect(() => {
    if (!marketEnabled || !canRefresh || mountRefreshTriggeredRef.current) return;
    mountRefreshTriggeredRef.current = true;
    void refreshMutation
      .mutateAsync({ mode: 'live' })
      .then((res) => {
        applyRefreshOutcome(res, false);
      })
      .catch((err) => {
        if (err instanceof ApiClientError && err.code === 'SYNC_BUDGET_EXHAUSTED') {
          setStatusMode('budget');
          setBudgetBannerMsg(err.message);
          if (err.fields?.last_sync_at) {
            setLastSyncOverride(err.fields.last_sync_at);
          }
          notify.info(err.message);
        }
      });
    // Trigger background live refresh once when Market mounts for owner/superadmin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marketEnabled, canRefresh]);

  const categoryItems = useMemo(
    () => [
      { value: '', label: t('marketPage.catAll') },
      { value: 'vegetable', label: t('marketPage.catVegetable') },
      { value: 'fruit', label: t('marketPage.catFruit') },
      { value: 'grain', label: t('marketPage.catGrain') },
      { value: 'pulse', label: t('marketPage.catPulse') },
      { value: 'spice', label: t('marketPage.catSpice') }
    ],
    [t]
  );

  const districtOptions = useMemo(() => {
    const set = new Set<string>(districtsData?.items ?? []);
    if (farmDistrict) set.add(farmDistrict);
    return [
      { value: '', label: t('marketPage.allDistricts') },
      ...Array.from(set)
        .sort((a, b) => a.localeCompare(b))
        .map((d) => ({ value: d, label: d }))
    ];
  }, [districtsData?.items, farmDistrict, t]);

  const handleRefresh = async () => {
    if (cooldownRemaining > 0) return;
    try {
      const res = await refreshMutation.mutateAsync({ mode: 'manual' });
      applyRefreshOutcome(res, true);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'SYNC_BUDGET_EXHAUSTED') {
        setStatusMode('budget');
        setBudgetBannerMsg(err.message);
        if (err.fields?.last_sync_at) {
          setLastSyncOverride(err.fields.last_sync_at);
        }
        notify.info(err.message);
        return;
      }
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const formatShortDate = (iso: string | null | undefined) => {
    if (!iso) return '—';
    return formatDate(iso, { day: 'numeric', month: 'short', year: 'numeric' }, i18n.language);
  };

  const formatCompactDay = (iso: string | null | undefined) => formatCompactMarketDay(iso, i18n.language);

  const detailRows = useMemo(() => commodityDetail?.mandis ?? [], [commodityDetail?.mandis]);
  const mandiQuoteRows = useMemo(() => mandiPricesData?.items ?? [], [mandiPricesData?.items]);
  const activeRows = selectedMandiName ? mandiQuoteRows : detailRows;
  const recentHeaderDates = useMemo(
    () => commodityDetail?.recent_dates ?? [],
    [commodityDetail?.recent_dates]
  );

  const vsHeaderDate = useMemo(() => resolveVsHeaderDate(activeRows), [activeRows]);

  const columns = useMemo<TableColumn<MarketPriceRow>[]>(() => {
    const baseCols: TableColumn<MarketPriceRow>[] = [
      {
        key: 'market',
        header: selectedMandiName ? t('marketPage.commodityLabel') : t('marketPage.colMarket'),
        render: (row) => (
          <div className={row.is_best_price ? 'border-l-4 border-brand-700 pl-2' : ''}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={row.is_best_price ? 'font-bold text-brand-800' : 'font-medium text-ink-900'}>
                {selectedMandiName ? row.commodity : row.market}
              </span>
              {row.is_best_price ? (
                <Badge tone="success">{t('marketPage.bestPriceBadge')}</Badge>
              ) : null}
            </div>
            <div className="text-caption text-ink-500">
              {[
                row.district,
                (row.road_distance_km ?? row.distance_km) != null
                  ? t('marketPage.roadDistanceEstKm', { km: row.road_distance_km ?? row.distance_km })
                  : '',
                !selectedMandiName && row.commodity ? row.commodity : '',
                row.variety
              ]
                .filter(Boolean)
                .join(' • ')}
            </div>
          </div>
        )
      },
      {
        key: 'modal',
        header: t('marketPage.colModal'),
        align: 'right',
        render: (row) => (
          <div className="space-y-0.5 text-right">
            <div className={`tabular-nums font-bold ${row.is_best_price ? 'text-brand-800' : 'text-ink-900'}`}>
              {formatINR(row.modal_paise)}{' '}
              {typeof row.net_paise === 'number' && row.transport_paise != null ? (
                <span className="text-xs font-medium text-ink-700">
                  {t('marketPage.netAfterTransport', { net: formatINR(row.net_paise) })}
                </span>
              ) : null}
            </div>
            {row.transport_paise != null ? (
              <div className="text-[11px] text-ink-500 tabular-nums">
                {t('marketPage.transportDeducted', { amount: formatINR(row.transport_paise) })}
              </div>
            ) : null}
          </div>
        )
      }
    ];

    if (!selectedMandiName && recentHeaderDates.length > 0) {
      recentHeaderDates.forEach((dateIso, dayIdx) => {
        baseCols.push({
          key: `recent_${dayIdx}`,
          header: formatCompactDay(dateIso),
          align: 'right',
          render: (row) => {
            const cell = row.recent_days?.[dayIdx];
            if (!cell || !cell.present || cell.modal_paise === null) {
              const didNotReport =
                cell?.missing_reason === 'no_arrivals_reported' ||
                (cell?.missing_reason !== 'no_data' &&
                  (Boolean(row.recent_days?.some((d) => d.present)) || Boolean(row.prev_arrival_date)));
              if (didNotReport) {
                return (
                  <span
                    className="text-sm text-ink-400 cursor-help tabular-nums"
                    title={t('marketPage.noArrivalsReported')}
                    aria-label={t('marketPage.noArrivalsReported')}
                  >
                    —
                  </span>
                );
              }
              return (
                <span className="text-xs text-ink-400 italic">{t('marketPage.noData')}</span>
              );
            }
            const delta = cell.delta_paise;
            const isUp = delta !== null && delta > 0;
            const isDown = delta !== null && delta < 0;
            return (
              <div className="space-y-0.5 text-right tabular-nums">
                <div className="text-sm font-medium text-ink-900">
                  {formatINR(cell.modal_paise)}
                </div>
                {delta !== null && delta !== 0 ? (
                  <div
                    className={`inline-flex items-center justify-end gap-0.5 text-[11px] font-medium ${
                      isUp ? 'text-brand-700' : isDown ? 'text-red-600' : 'text-ink-500'
                    }`}
                  >
                    {isUp ? (
                      <ArrowUp className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      <ArrowDown className="w-3 h-3" aria-hidden="true" />
                    )}
                    {formatINR(Math.abs(delta))}
                  </div>
                ) : null}
              </div>
            );
          }
        });
      });
    }

    baseCols.push(
      {
        key: 'min',
        header: t('marketPage.colMin'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums text-ink-700">{formatINR(row.min_paise)}</span>
        )
      },
      {
        key: 'max',
        header: t('marketPage.colMax'),
        align: 'right',
        render: (row) => (
          <span className="tabular-nums text-ink-700">{formatINR(row.max_paise)}</span>
        )
      },
      {
        key: 'change',
        header: vsHeaderDate
          ? t('marketPage.vsDate', { date: formatCompactDay(vsHeaderDate) })
          : t('marketPage.colChange'),
        align: 'right',
        render: (row) => {
          if (row.prev_modal_paise === null) {
            return <span className="text-ink-500 tabular-nums">—</span>;
          }
          const isUp = row.change_paise > 0;
          const isDown = row.change_paise < 0;
          const rowPrevIso = row.prev_arrival_date
            ? String(row.prev_arrival_date).slice(0, 10)
            : null;
          const gapDays = computeGapDays(row.arrival_date, rowPrevIso);
          const showRowPrevLabel = Boolean(
            rowPrevIso && (rowPrevIso !== vsHeaderDate || gapDays > 3)
          );
          return (
            <div className="space-y-0.5 text-right tabular-nums">
              {row.change_paise === 0 ? (
                <span className="text-ink-500">—</span>
              ) : (
                <span
                  className={`inline-flex items-center justify-end gap-1 font-semibold ${
                    isUp ? 'text-brand-700' : isDown ? 'text-red-600' : 'text-ink-500'
                  }`}
                >
                  {isUp ? (
                    <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {formatINR(Math.abs(row.change_paise))}
                </span>
              )}
              {showRowPrevLabel && rowPrevIso ? (
                <div className="text-[11px] text-ink-500 font-normal">
                  {t('marketPage.vsDate', { date: formatCompactDay(rowPrevIso) })}
                </div>
              ) : null}
            </div>
          );
        }
      },
      {
        key: 'date',
        header: t('marketPage.colDate'),
        align: 'right',
        render: (row) => (
          <span className="text-caption text-ink-500 tabular-nums">
            {formatShortDate(row.arrival_date)}
          </span>
        )
      }
    );

    return baseCols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, selectedMandiName, i18n.language, recentHeaderDates, vsHeaderDate]);

  const chartSeries = useMemo(() => {
    if (!commodityDetail?.trend) return [];
    return commodityDetail.trend.map((pt) => ({
      date: formatDate(pt.arrival_date, {
        day: '2-digit',
        month: 'short'
      }, i18n.language),
      modalRs: Math.round(pt.modal_paise / 100),
      minRs: Math.round(pt.min_paise / 100),
      maxRs: Math.round(pt.max_paise / 100)
    }));
  }, [commodityDetail?.trend, i18n.language]);

  const farmRealisedRs =
    commodityDetail?.farm_realised_paise_per_quintal != null
      ? Math.round(commodityDetail.farm_realised_paise_per_quintal / 100)
      : null;

  const pageTabs = useMemo(() => {
    const list = [];
    if (marketEnabled) {
      list.push({ value: 'mandi', label: t('marketPage.tabMandi') });
    }
    list.push(
      { value: 'sales', label: t('salesPage.tabSales') },
      { value: 'receivables', label: t('salesPage.tabReceivables') }
    );
    return list;
  }, [marketEnabled, t]);

  const todayUtcYmd = getTodayUtcYmd();

  const hasTodayOnScreen = useMemo(() => {
    if (selectedMandiName) {
      return activeRows.some((r) => isSameUtcDay(r.arrival_date, todayUtcYmd));
    }
    if (
      activeRows.some(
        (r) =>
          isSameUtcDay(r.arrival_date, todayUtcYmd) ||
          Boolean(r.recent_days?.some((d) => isSameUtcDay(d.arrival_date, todayUtcYmd) && d.present))
      )
    ) {
      return true;
    }
    return Boolean(
      recentMarketData?.entries?.some((e) => isSameUtcDay(e.arrival_date, todayUtcYmd) && e.present)
    );
  }, [selectedMandiName, activeRows, recentMarketData?.entries, todayUtcYmd]);

  const displayedFallbackDate = selectedMandiName
    ? mandiPricesData?.arrival_date ?? activeRows[0]?.arrival_date ?? null
    : commodityDetail?.arrival_date ?? activeRows[0]?.arrival_date ?? null;

  const showStaleBanner = Boolean(
    !selectedDate &&
      (selectedMandiName ? !mandiPricesLoading : !detailLoading) &&
      activeRows.length > 0 &&
      !hasTodayOnScreen &&
      displayedFallbackDate
  );

  const activeFallbackFlag = showStaleBanner;

  const displayCommodityName = commodityDetail
    ? (() => {
        const localized = pickLocalizedName(
          commodityDetail.commodity.names,
          i18n.language,
          commodityDetail.commodity.canonical_name
        );
        return localized !== commodityDetail.commodity.canonical_name
          ? `${localized} (${commodityDetail.commodity.canonical_name})`
          : localized;
      })()
    : selectedCommodityKey;

  const resolvedLastSyncAt =
    lastSyncOverride ??
    commodityDetail?.last_sync_at ??
    recentMarketData?.last_sync_at ??
    searchData?.last_sync_at ??
    mandiPricesData?.last_sync_at ??
    null;

  const syncStatusLine = useMemo(() => {
    const syncDate = resolvedLastSyncAt ? new Date(resolvedLastSyncAt) : null;
    const validSync = syncDate && !Number.isNaN(syncDate.getTime()) ? syncDate : null;
    const locale = getDateLocale(i18n.language);
    const timeStr = validSync
      ? toLocaleDigits(
          validSync.toLocaleTimeString(locale, {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
            timeZone: 'Asia/Kolkata'
          }),
          i18n.language
        )
      : '';
    const isTodayIst = validSync
      ? new Date(validSync.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10) ===
        new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10)
      : false;
    const dateTimeStr = validSync
      ? `${toLocaleDigits(
          validSync.toLocaleDateString(locale, {
            day: 'numeric',
            month: 'short',
            timeZone: 'Asia/Kolkata'
          }),
          i18n.language
        )} ${timeStr}`
      : '';

    if (statusMode === 'no_data') {
      return noFreshDataLine;
    }
    if (statusMode === 'live') {
      return timeStr
        ? `${t('marketPage.statusLive')} (${t('marketPage.statusLastSyncedTime', { time: timeStr })})`
        : t('marketPage.statusLive');
    }
    if (statusMode === 'budget') {
      return timeStr
        ? `${t('marketPage.statusBudgetReached')} (${t('marketPage.statusLastSyncedTime', { time: timeStr })})`
        : t('marketPage.statusBudgetReached');
    }
    if (!validSync) {
      return t('marketPage.statusNoSync');
    }
    if (isTodayIst) {
      return t('marketPage.statusSavedToday', { time: timeStr });
    }
    return t('marketPage.statusSavedDate', { date: dateTimeStr });
  }, [resolvedLastSyncAt, statusMode, noFreshDataLine, i18n.language, t]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={marketEnabled ? t('marketPage.title') : t('salesPage.title')}
        subtitle={marketEnabled ? t('marketPage.subtitle') : t('salesPage.subtitle')}
        action={
          marketEnabled && tab === 'mandi' && canRefresh ? (
            <Button
              variant="secondary"
              size="sm"
              loading={refreshMutation.isPending}
              disabled={cooldownRemaining > 0 || refreshMutation.isPending}
              leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleRefresh()}
            >
              {cooldownRemaining > 0
                ? t('marketPage.refreshCooldownBtn', { seconds: cooldownRemaining })
                : t('marketPage.refreshBtn')}
            </Button>
          ) : null
        }
      />

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as 'mandi' | 'sales' | 'receivables')}
        items={pageTabs}
      />

      {tab === 'mandi' && marketEnabled ? (
        <div className="space-y-6">
          {/* Pinned Strip: Your Crops Today */}
          {yourCrops && yourCrops.items.length > 0 ? (
            <SectionCard title={t('marketPage.yourCropsToday')}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {yourCrops.items.map((crop) => (
                  <Card
                    key={crop.commodity_key}
                    className="p-4 flex items-center justify-between gap-3 bg-brand-50/60 border-brand-100 cursor-pointer hover:border-brand-600"
                    onClick={() => {
                      setSelectedDate('');
                      setSelectedMandiName('');
                      setSelectedCommodityKey(crop.commodity_key);
                    }}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-ink-900 truncate">{crop.crop_name}</div>
                      <div className="text-caption text-ink-500 truncate">
                        {crop.market
                          ? `${crop.market}${crop.district ? ` (${crop.district})` : ''}`
                          : t('marketPage.noNearbyRate')}
                      </div>
                      {crop.arrival_date ? (
                        <div
                          data-testid={`your-crop-date-${crop.commodity_key}`}
                          className={`text-[11px] tabular-nums ${
                            isSameUtcDay(crop.arrival_date, todayUtcYmd)
                              ? 'text-ink-500'
                              : 'text-amber-600 font-medium'
                          }`}
                        >
                          {t('marketPage.asOfDate', { date: formatShortDate(crop.arrival_date) })}
                        </div>
                      ) : null}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-bold text-brand-800 tabular-nums">
                        {crop.modal_paise !== null ? formatINR(crop.modal_paise) : '—'}
                      </div>
                      <div className="text-[11px] text-ink-500">/qtl</div>
                    </div>
                  </Card>
                ))}
              </div>
            </SectionCard>
          ) : null}

          {/* Search Boxes + Category Pills + District + Date Picker */}
          <Card className="p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
              <Input
                label={t('marketPage.searchCommodityLabel')}
                value={commodityQuery}
                onChange={(e) => {
                  setSelectedMandiName('');
                  setCommodityQuery(e.target.value);
                }}
                placeholder={t('marketPage.searchCommodityPlaceholder')}
              />
              <Input
                label={t('marketPage.searchMandiLabel')}
                value={mandiQuery}
                onChange={(e) => setMandiQuery(e.target.value)}
                placeholder={t('marketPage.searchMandiPlaceholder')}
              />
              <Select
                label={t('marketPage.districtLabel')}
                value={selectedDistrict}
                onChange={(e) => setSelectedDistrict(e.target.value)}
                options={districtOptions}
              />
              <DateField
                label={t('marketPage.dateLabel')}
                value={selectedDate}
                onChange={(v) => setSelectedDate(v)}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <ChipGroup
                label={t('marketPage.categoryFilterLabel')}
                items={categoryItems}
                value={category}
                onChange={(v) => {
                  setSelectedMandiName('');
                  setCategory(v);
                }}
              />
              {activeArrivalDate ? (
                <Badge tone={activeFallbackFlag ? 'warning' : 'info'}>
                  <Calendar className="w-3.5 h-3.5 mr-1 inline" aria-hidden="true" />
                  {t('marketPage.asOfDate', { date: formatShortDate(activeArrivalDate) })}
                </Badge>
              ) : null}
            </div>

            {showStaleBanner && displayedFallbackDate ? (
              <div
                data-testid="market-stale-banner"
                className="rounded bg-amber-50 border border-amber-600/20 px-3 py-2 text-xs font-medium text-amber-600"
              >
                {t('marketPage.fallbackDateNotice', {
                  date: formatShortDate(displayedFallbackDate)
                })}
              </div>
            ) : null}
          </Card>

          {/* Searchable Mandis Panel (when user types in Mandi search or picks a mandi) */}
          {mandiQuery.trim() || selectedMandiName ? (
            <SectionCard
              title={t('marketPage.mandiListTitle', { count: mandisData?.items.length ?? 0 })}
              action={
                selectedMandiName ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setSelectedMandiName('')}
                  >
                    {t('marketPage.clearMandiFilter')}
                  </Button>
                ) : null
              }
            >
              {mandisLoading ? (
                <Card className="h-24 animate-pulse bg-sand-100" />
              ) : !mandisData?.items.length ? (
                <EmptyState
                  icon={<Store className="w-6 h-6" aria-hidden="true" />}
                  title={t('marketPage.noSearchMatchTitle')}
                  hint={t('marketPage.emptyMandiSearchHint')}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto">
                  {mandisData.items.slice(0, 24).map((m) => {
                    const isSelected = m.market === selectedMandiName;
                    return (
                      <button
                        key={m.market}
                        type="button"
                        onClick={() => setSelectedMandiName(isSelected ? '' : m.market)}
                        className={`text-left rounded-lg border p-3 min-h-[44px] transition-colors ${
                          isSelected
                            ? 'border-brand-700 bg-brand-50'
                            : 'border-sand-200 bg-surface hover:bg-sand-50'
                        }`}
                      >
                        <div className="font-semibold text-ink-900 truncate">{m.market}</div>
                        <div className="text-xs text-ink-500 flex items-center justify-between gap-2 mt-1">
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                            {m.district || m.state}
                            {(m.road_distance_km ?? m.distance_km) != null
                              ? ` • ${t('marketPage.roadDistanceEstKm', {
                                  km: m.road_distance_km ?? m.distance_km
                                })}`
                              : ''}
                          </span>
                          <span className="tabular-nums font-medium shrink-0">
                            {t('marketPage.mandiCommoditiesCount', { count: m.commodity_count })}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </SectionCard>
          ) : null}

          {/* Commodity Search Results Strip */}
          {!selectedMandiName ? (
            <SectionCard
              title={t('marketPage.matchingCommodities', { count: searchItems.length })}
            >
              {searchLoading ? (
                <Card className="h-24 animate-pulse bg-sand-100" />
              ) : searchError ? (
                <Card className="py-8 text-center space-y-3">
                  <p className="text-sm text-red-600">{t('plots.loadError')}</p>
                  <Button variant="secondary" onClick={() => void refetchSearch()}>
                    {t('common.retry')}
                  </Button>
                </Card>
              ) : searchItems.length === 0 ? (
                <EmptyState
                  icon={<Search className="w-6 h-6" aria-hidden="true" />}
                  title={t('marketPage.noSearchMatchTitle')}
                  hint={t('marketPage.noSearchMatchHint')}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto">
                  {searchItems.slice(0, 60).map((item) => {
                    const isSelected = item.commodity_key === selectedCommodityKey;
                    const label = pickLocalizedName(
                      item.names,
                      i18n.language,
                      item.canonical_name
                    );
                    const secondaryLabel =
                      label !== item.canonical_name
                        ? item.canonical_name
                        : pickLocalizedName(item.names, 'mr', '');
                    return (
                      <button
                        key={item.commodity_key}
                        type="button"
                        onClick={() => {
                          setSelectedDate('');
                          setSelectedCommodityKey(item.commodity_key);
                        }}
                        className={`text-left rounded-lg border p-3 min-h-[44px] flex items-center justify-between gap-2 transition-colors ${
                          isSelected
                            ? 'border-brand-700 bg-brand-50'
                            : 'border-sand-200 bg-surface hover:bg-sand-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-ink-900 truncate">{label}</div>
                          <div className="text-xs text-ink-500 truncate">
                            {[
                              secondaryLabel,
                              item.market_count > 0
                                ? t('marketPage.marketCount', { count: item.market_count })
                                : t('marketPage.noNearbyRate')
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-bold tabular-nums text-brand-800">
                            {item.best_modal_paise !== null
                              ? formatINR(item.best_modal_paise)
                              : '—'}
                          </div>
                          {item.arrival_date ? (
                            <div className="text-[11px] text-ink-500 tabular-nums">
                              {formatShortDate(item.arrival_date)}
                            </div>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </SectionCard>
          ) : null}

          {/* Status Line above quotes */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
            <div
              className="inline-flex items-center gap-2 rounded-chip bg-surface border border-sand-200 px-3 py-1.5 text-xs font-medium text-ink-700 self-start"
              data-testid="market-status-line"
            >
              <span
                className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                  statusMode === 'live'
                    ? 'bg-brand-600'
                    : statusMode === 'budget' || statusMode === 'no_data'
                      ? 'bg-amber-600'
                      : 'bg-ink-400'
                }`}
                aria-hidden="true"
              />
              <span>{syncStatusLine}</span>
            </div>
            {budgetBannerMsg ? (
              <div className="text-xs font-medium text-amber-600 bg-amber-50 border border-amber-600/20 rounded-[10px] px-3 py-1.5">
                {budgetBannerMsg}
              </div>
            ) : null}
          </div>

          {/* Selected Commodity (or Selected Mandi) Quotes Table */}
          {selectedMandiName ? (
            <SectionCard title={t('marketPage.mandiQuotesTitle', { market: selectedMandiName })}>
              {mandiPricesLoading ? (
                <Card className="h-56 animate-pulse bg-sand-100" />
              ) : activeRows.length === 0 ? (
                <EmptyState
                  icon={<Store className="w-6 h-6" aria-hidden="true" />}
                  title={t('marketPage.noSearchMatchTitle')}
                  hint={t('marketPage.emptyMandiSearchHint')}
                />
              ) : (
                <div className="space-y-2">
                  <Table columns={columns} rows={activeRows} rowKey={(r) => r.id} />
                  <p
                    className="text-xs text-ink-500 px-1"
                    data-testid="mandi-table-schedule-note"
                  >
                    {t('marketPage.tableScheduleNote')}
                  </p>
                </div>
              )}

              {/* Next 7 days forecast strip (hidden when confidence is insufficient) */}
              {forecastData &&
              forecastData.status === 'ok' &&
              forecastData.confidence !== 'insufficient_data' &&
              forecastData.forecast.length > 0 ? (
                <SectionCard
                  title={`${displayCommodityName} • ${t('marketPage.next7DaysTitle')}`}
                  action={
                    <Badge tone={forecastData.confidence === 'medium' ? 'success' : 'warning'}>
                      {forecastData.confidence === 'medium'
                        ? t('marketPage.forecastConfidenceMedium')
                        : t('marketPage.forecastConfidenceLow')}
                    </Badge>
                  }
                >
                  <div className="space-y-3" data-testid="next-7-days-strip">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      {forecastData.market ? (
                        <div className="text-xs font-medium text-ink-700">
                          {t('marketPage.forecastForMarket', { market: forecastData.market })}
                        </div>
                      ) : null}
                      {detailRows.length > 1 ? (
                        <div className="w-full sm:w-56">
                          <Select
                            aria-label={t('marketPage.forecastMarketSelectLabel')}
                            value={forecastMarketOverride || forecastData.market || ''}
                            onChange={(e) => setForecastMarketOverride(e.target.value)}
                            options={Array.from(new Set(detailRows.map((r) => r.market))).map(
                              (m) => ({
                                value: m,
                                label: m
                              })
                            )}
                          />
                        </div>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                      {forecastData.forecast.map((day) => {
                        const span = Math.max(1, day.upper_paise - day.lower_paise);
                        const ratio = Math.min(
                          1,
                          Math.max(0, (day.predicted_modal_paise - day.lower_paise) / span)
                        );
                        const markerLeftPct = Math.round(ratio * 100);
                        return (
                          <Card
                            key={day.target_date}
                            variant="sand"
                            className="p-3 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="text-xs font-medium text-ink-600">
                              {formatCompactDay(day.target_date)}
                            </div>
                            <div className="text-base font-bold text-ink-900 tabular-nums">
                              {formatINR(day.predicted_modal_paise)}
                            </div>
                            <div className="space-y-1">
                              <div className="relative h-2 w-full rounded-full bg-brand-100 overflow-hidden">
                                <span
                                  className="absolute top-0 bottom-0 w-2 -ml-1 rounded-full bg-brand-700"
                                  style={{ left: `${markerLeftPct}%` }}
                                  aria-hidden="true"
                                />
                              </div>
                              <div className="text-[11px] leading-tight text-ink-500 tabular-nums">
                                {t('marketPage.forecastRangeBand', {
                                  low: formatINR(day.lower_paise),
                                  high: formatINR(day.upper_paise)
                                })}
                              </div>
                            </div>
                          </Card>
                        );
                      })}
                    </div>

                    <p
                      data-testid="forecast-disclaimer"
                      className="pt-2 border-t border-sand-200 text-xs text-ink-600 font-medium"
                    >
                      {t('marketPage.forecastDisclaimer', {
                        days: formatNumber(forecastData.days_of_history)
                      })}
                    </p>
                  </div>
                </SectionCard>
              ) : null}
            </SectionCard>
          ) : selectedCommodityKey ? (
            <>
              {/* Last 3 days strip under commodity header */}
              <SectionCard
                title={`${displayCommodityName} • ${t('marketPage.last3DaysTitle')}`}
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(recentMarketData?.entries ?? []).map((entry) => {
                    const delta = entry.delta_paise;
                    const isUp = delta !== null && delta > 0;
                    const isDown = delta !== null && delta < 0;
                    return (
                      <Card
                        key={entry.arrival_date}
                        variant="sand"
                        className="p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-ink-500">
                          <span className="font-medium text-ink-700">
                            {formatCompactDay(entry.arrival_date)}
                          </span>
                          {entry.present && entry.market ? (
                            <span className="truncate">{entry.market}</span>
                          ) : null}
                        </div>
                        {entry.present && entry.modal_paise !== null ? (
                          <div className="flex items-baseline justify-between gap-2 pt-0.5">
                            <span className="text-lg font-bold text-ink-900 tabular-nums">
                              {formatINR(entry.modal_paise)}
                            </span>
                            {delta !== null && delta !== 0 ? (
                              <span
                                className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${
                                  isUp ? 'text-brand-700' : isDown ? 'text-red-600' : 'text-ink-500'
                                }`}
                              >
                                {isUp ? (
                                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                {formatINR(Math.abs(delta))}
                                {entry.delta_pct !== null
                                  ? ` (${entry.delta_pct > 0 ? '+' : ''}${entry.delta_pct}%)`
                                  : ''}
                              </span>
                            ) : (
                              <span className="text-xs text-ink-400 tabular-nums">—</span>
                            )}
                          </div>
                        ) : entry.missing_reason === 'no_arrivals_reported' ? (
                          <div
                            className="text-sm text-ink-400 cursor-help pt-1"
                            title={t('marketPage.noArrivalsReported')}
                            aria-label={t('marketPage.noArrivalsReported')}
                          >
                            —
                          </div>
                        ) : (
                          <div className="text-sm text-ink-400 italic pt-1">
                            {t('marketPage.noData')}
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              </SectionCard>

              <Card variant="sand" className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-ink-600">
                    {t('marketPage.radiusLabel')}
                  </div>
                  <ChipGroup
                    value={radiusKm}
                    onChange={(v) => setRadiusKm(v as '50' | '150' | '300' | 'all')}
                    items={[
                      { value: '50', label: t('marketPage.radiusKmOption', { km: 50 }) },
                      { value: '150', label: t('marketPage.radiusKmOption', { km: 150 }) },
                      { value: '300', label: t('marketPage.radiusKmOption', { km: 300 }) },
                      { value: 'all', label: t('marketPage.radiusAllOption') }
                    ]}
                  />
                </div>
                {commodityDetail ? (
                  <div className="text-xs text-ink-500 tabular-nums">
                    {t('marketPage.radiusSummary', {
                      rate: formatNumber((commodityDetail.transport_rate_paise_per_qtl_km ?? 300) / 100),
                      factor: commodityDetail.road_distance_factor ?? 1.3,
                      shown: activeRows.length,
                      total: commodityDetail.total_mandis_all_radii ?? activeRows.length
                    })}
                  </div>
                ) : null}
              </Card>

              {detailLoading ? (
                <Card className="h-56 animate-pulse bg-sand-100" />
              ) : detailError ? (
                <Card className="py-10 text-center space-y-3">
                  <p className="text-sm text-red-600">{t('plots.loadError')}</p>
                  <Button variant="secondary" onClick={() => void refetchDetail()}>
                    {t('common.retry')}
                  </Button>
                </Card>
              ) : activeRows.length === 0 ? (
                radiusKm !== 'all' && (commodityDetail?.total_mandis_all_radii ?? 0) > 0 ? (
                  <EmptyState
                    icon={<Store className="w-6 h-6" aria-hidden="true" />}
                    title={t('marketPage.noSearchMatchTitle')}
                    hint={t('marketPage.noMandisInRadiusHint', { km: radiusKm })}
                    action={
                      <Button variant="secondary" onClick={() => setRadiusKm('all')}>
                        {t('marketPage.widenRadiusBtn')}
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={<Store className="w-6 h-6" aria-hidden="true" />}
                    title={t('marketPage.noSearchMatchTitle')}
                    hint={t('marketPage.noSearchMatchHint')}
                  />
                )
              ) : (
                <div className="space-y-2">
                  <Table columns={columns} rows={activeRows} rowKey={(r) => r.id} />
                  <p
                    className="text-xs text-ink-500 px-1"
                    data-testid="mandi-table-schedule-note"
                  >
                    {t('marketPage.tableScheduleNote')}
                  </p>
                </div>
              )}

              {/* Next 7 days forecast strip (hidden when confidence is insufficient) */}
              {forecastData &&
              forecastData.status === 'ok' &&
              forecastData.confidence !== 'insufficient_data' &&
              forecastData.forecast.length > 0 ? (
                <SectionCard
                  title={`${displayCommodityName} • ${t('marketPage.next7DaysTitle')}`}
                  action={
                    <Badge tone={forecastData.confidence === 'medium' ? 'success' : 'warning'}>
                      {forecastData.confidence === 'medium'
                        ? t('marketPage.forecastConfidenceMedium')
                        : t('marketPage.forecastConfidenceLow')}
                    </Badge>
                  }
                >
                  <div className="space-y-3" data-testid="next-7-days-strip">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      {forecastData.market ? (
                        <div className="text-xs font-medium text-ink-700">
                          {t('marketPage.forecastForMarket', { market: forecastData.market })}
                        </div>
                      ) : null}
                      {detailRows.length > 1 ? (
                        <div className="w-full sm:w-56">
                          <Select
                            aria-label={t('marketPage.forecastMarketSelectLabel')}
                            value={forecastMarketOverride || forecastData.market || ''}
                            onChange={(e) => setForecastMarketOverride(e.target.value)}
                            options={Array.from(new Set(detailRows.map((r) => r.market))).map(
                              (m) => ({
                                value: m,
                                label: m
                              })
                            )}
                          />
                        </div>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                      {forecastData.forecast.map((day) => {
                        const span = Math.max(1, day.upper_paise - day.lower_paise);
                        const ratio = Math.min(
                          1,
                          Math.max(0, (day.predicted_modal_paise - day.lower_paise) / span)
                        );
                        const markerLeftPct = Math.round(ratio * 100);
                        return (
                          <Card
                            key={day.target_date}
                            variant="sand"
                            className="p-3 space-y-1.5 flex flex-col justify-between"
                          >
                            <div className="text-xs font-medium text-ink-600">
                              {formatCompactDay(day.target_date)}
                            </div>
                            <div className="text-base font-bold text-ink-900 tabular-nums">
                              {formatINR(day.predicted_modal_paise)}
                            </div>
                            <div className="space-y-1">
                              <div className="relative h-2 w-full rounded-full bg-brand-100 overflow-hidden">
                                <span
                                  className="absolute top-0 bottom-0 w-2 -ml-1 rounded-full bg-brand-700"
                                  style={{ left: `${markerLeftPct}%` }}
                                  aria-hidden="true"
                                />
                              </div>
                              <div className="text-[11px] leading-tight text-ink-500 tabular-nums">
                                {t('marketPage.forecastRangeBand', {
                                  low: formatINR(day.lower_paise),
                                  high: formatINR(day.upper_paise)
                                })}
                              </div>
                            </div>
                          </Card>
                        );
                      })}
                    </div>

                    <p
                      data-testid="forecast-disclaimer"
                      className="pt-2 border-t border-sand-200 text-xs text-ink-600 font-medium"
                    >
                      {t('marketPage.forecastDisclaimer', {
                        days: formatNumber(forecastData.days_of_history)
                      })}
                    </p>
                  </div>
                </SectionCard>
              ) : null}

              {/* 30-Day State Average Modal Trend */}
              <SectionCard
                title={t('marketPage.stateTrendTitle', {
                  commodity: displayCommodityName
                })}
              >
                {detailLoading ? (
                  <Card className="h-64 animate-pulse bg-sand-100" />
                ) : chartSeries.length === 0 ? (
                  <EmptyState
                    icon={<TrendingUp className="w-6 h-6" aria-hidden="true" />}
                    title={t('marketPage.trendEmptyTitle')}
                    hint={t('marketPage.trendEmptyHint')}
                  />
                ) : (
                  <div className="space-y-2">
                    <div className="text-caption text-ink-500">
                      {t('marketPage.stateTrendNote')}
                    </div>
                    {commodityDetail?.arrival_date ? (
                      <div className="text-caption text-ink-500">
                        {t('marketPage.asOfDate', {
                          date: formatShortDate(commodityDetail.arrival_date)
                        })}
                        {farmRealisedRs !== null
                          ? ` • ${t('marketPage.farmRealisedRef', {
                              price: formatINR(commodityDetail.farm_realised_paise_per_quintal ?? 0)
                            })}`
                          : ''}
                      </div>
                    ) : null}

                    <LazyChart heightClass="h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={chartSeries}
                          margin={{ top: 12, right: 20, left: 4, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                          <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                          <YAxis tick={{ fontSize: 12 }} />
                          <Tooltip
                            formatter={(val: unknown) =>
                              `${getCurrencyPrefix(i18n.language)} ${formatNumber(Number(val))}/qtl`
                            }
                          />
                          <Line
                            type="monotone"
                            dataKey="modalRs"
                            name={t('marketPage.colModal')}
                            stroke="var(--color-brand)"
                            strokeWidth={2.5}
                            dot={{ r: 3 }}
                          />
                          {farmRealisedRs !== null ? (
                            <ReferenceLine
                              y={farmRealisedRs}
                              stroke="var(--color-amber)"
                              strokeDasharray="6 3"
                              strokeWidth={2}
                              label={{
                                value: `${t('marketPage.yourSaleLabel', 'Your Sale')} ${getCurrencyPrefix(i18n.language)} ${formatNumber(farmRealisedRs)}`,
                                position: 'insideTopRight',
                                fill: 'var(--color-amber)',
                                fontSize: 12
                              }}
                            />
                          ) : null}
                        </LineChart>
                      </ResponsiveContainer>
                    </LazyChart>
                  </div>
                )}
              </SectionCard>
            </>
          ) : null}
        </div>
      ) : tab === 'sales' ? (
        <CycleSalesSection />
      ) : (
        <ReceivablesSection />
      )}
    </div>
  );
}
