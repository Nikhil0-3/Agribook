import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  RefreshCw,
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
import {
  useMarketCommodities,
  useMarketDistricts,
  useMarketPrices,
  useMarketTrend,
  useMarketYourCrops,
  useRefreshMarket,
  type MarketPriceRow
} from '../api/market';
import { useCycles } from '../api/plotsAndCycles';
import { CycleSalesSection } from '../components/domain/CycleSalesSection';
import { ReceivablesSection } from '../components/domain/ReceivablesSection';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SectionCard,
  Select,
  Table,
  Tabs,
  notify,
  type TableColumn
} from '../components/ui';
import { LazyChart } from '../components/ui/LazyChart';
import { formatINR } from '../lib/money';
import { useSeasonFilter } from '../lib/season';
import { useAuthStore } from '../stores/authStore';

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

  const { data: cycles } = useCycles(season);
  const { data: yourCrops } = useMarketYourCrops(marketEnabled);
  const { data: commoditiesData } = useMarketCommodities(marketEnabled);

  const defaultCommodity = useMemo(() => {
    const activeCycle = cycles?.find((c) => c.status === 'active') ?? cycles?.[0];
    if (activeCycle?.crop_name) return activeCycle.crop_name;
    return commoditiesData?.items?.[0]?.commodity ?? '';
  }, [cycles, commoditiesData?.items]);

  const [selectedCommodity, setSelectedCommodity] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState(farmDistrict);
  const [selectedMarket, setSelectedMarket] = useState('');

  useEffect(() => {
    if (!selectedCommodity && defaultCommodity) {
      setSelectedCommodity(defaultCommodity);
    }
  }, [selectedCommodity, defaultCommodity]);

  const { data: districtsData } = useMarketDistricts(
    selectedCommodity || undefined,
    marketEnabled
  );

  const {
    data: pricesData,
    isLoading: pricesLoading,
    isError: pricesError,
    refetch: refetchPrices
  } = useMarketPrices(
    {
      commodity: selectedCommodity || undefined,
      district: selectedDistrict || undefined
    },
    marketEnabled && tab === 'mandi'
  );

  const refreshMutation = useRefreshMarket();

  const commodityOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cycles ?? []) {
      const clean = c.crop_name.trim();
      if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    }
    for (const c of commoditiesData?.items ?? []) {
      if (c.commodity && !map.has(c.commodity_key)) {
        map.set(c.commodity_key, c.commodity);
      }
    }
    return [
      { value: '', label: t('marketPage.allCommodities') },
      ...Array.from(map.values()).map((name) => ({ value: name, label: name }))
    ];
  }, [cycles, commoditiesData?.items, t]);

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

  const priceRows = useMemo(() => pricesData?.items ?? [], [pricesData?.items]);

  useEffect(() => {
    if (priceRows.length > 0 && !priceRows.some((r) => r.market === selectedMarket)) {
      setSelectedMarket(priceRows[0]!.market);
    }
  }, [priceRows, selectedMarket]);

  const { data: trendData, isLoading: trendLoading } = useMarketTrend(
    {
      commodity: selectedCommodity || defaultCommodity,
      market: selectedMarket || undefined,
      days: 30
    },
    marketEnabled && tab === 'mandi' && Boolean(selectedCommodity || defaultCommodity)
  );

  const handleRefresh = async () => {
    try {
      const res = await refreshMutation.mutateAsync();
      if (res.cooldown_active) {
        notify.info(t('marketPage.cooldownMsg'));
      } else {
        notify.success(t('marketPage.refreshedMsg', { count: res.rows_upserted }));
      }
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  const formatShortDate = (iso: string | null) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString(i18n.language === 'mr' ? 'mr-IN' : 'en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  const columns = useMemo<TableColumn<MarketPriceRow>[]>(
    () => [
      {
        key: 'market',
        header: t('marketPage.colMarket'),
        render: (row) => (
          <button
            type="button"
            onClick={() => setSelectedMarket(row.market)}
            className={`text-left hover:underline ${
              row.market === selectedMarket ? 'font-bold text-brand-800' : 'font-medium text-ink-900'
            }`}
          >
            <div>{row.market}</div>
            <div className="text-caption text-ink-500">
              {[row.district, row.variety].filter(Boolean).join(' • ')}
            </div>
          </button>
        )
      },
      {
        key: 'modal',
        header: t('marketPage.colModal'),
        align: 'right',
        render: (row) => (
          <div className="tabular-nums font-bold text-ink-900">
            {formatINR(row.modal_paise)}
          </div>
        )
      },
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
        header: t('marketPage.colChange'),
        align: 'right',
        render: (row) => {
          if (row.prev_modal_paise === null || row.change_paise === 0) {
            return <span className="text-ink-500 tabular-nums">—</span>;
          }
          const isUp = row.change_paise > 0;
          return (
            <span
              className={`inline-flex items-center justify-end gap-1 font-semibold tabular-nums ${
                isUp ? 'text-brand-700' : 'text-red-600'
              }`}
            >
              {isUp ? (
                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {formatINR(Math.abs(row.change_paise))}
            </span>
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
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, selectedMarket, i18n.language]
  );

  const chartSeries = useMemo(() => {
    if (!trendData?.points) return [];
    return trendData.points.map((pt) => ({
      date: new Date(pt.arrival_date).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short'
      }),
      modalRs: Math.round(pt.modal_paise / 100),
      minRs: Math.round(pt.min_paise / 100),
      maxRs: Math.round(pt.max_paise / 100)
    }));
  }, [trendData?.points]);

  const farmRealisedRs =
    trendData?.farm_realised_paise_per_quintal != null
      ? Math.round(trendData.farm_realised_paise_per_quintal / 100)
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
              leftIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void handleRefresh()}
            >
              {t('marketPage.refreshBtn')}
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
                    className="p-4 flex items-center justify-between gap-3 bg-brand-50/60 border-brand-100"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-ink-900 truncate">{crop.crop_name}</div>
                      <div className="text-caption text-ink-500 truncate">
                        {crop.market
                          ? `${crop.market}${crop.district ? ` (${crop.district})` : ''}`
                          : t('marketPage.noNearbyRate')}
                      </div>
                      {crop.arrival_date ? (
                        <div className="text-[11px] text-ink-500">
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

          {/* Filters + Prominent As-Of Date */}
          <Card className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
              <Select
                label={t('marketPage.commodityLabel')}
                value={selectedCommodity}
                onChange={(e) => setSelectedCommodity(e.target.value)}
                options={commodityOptions}
              />
              <Select
                label={t('marketPage.districtLabel')}
                value={selectedDistrict}
                onChange={(e) => setSelectedDistrict(e.target.value)}
                options={districtOptions}
              />
              <div className="flex items-center justify-start lg:justify-end gap-2 min-h-[44px]">
                {pricesData?.arrival_date ? (
                  <Badge tone={pricesData.is_fallback_date ? 'warning' : 'info'}>
                    <Calendar className="w-3.5 h-3.5 mr-1 inline" aria-hidden="true" />
                    {t('marketPage.asOfDate', { date: formatShortDate(pricesData.arrival_date) })}
                  </Badge>
                ) : null}
              </div>
            </div>

            {pricesData?.is_fallback_date && pricesData.arrival_date ? (
              <div className="rounded bg-amber-50 border border-amber-600/20 px-3 py-2 text-xs font-medium text-amber-600">
                {t('marketPage.fallbackDateNotice', {
                  date: formatShortDate(pricesData.arrival_date)
                })}
              </div>
            ) : null}
          </Card>

          {/* Mandis Table */}
          {pricesLoading ? (
            <Card className="h-56 animate-pulse bg-sand-100" />
          ) : pricesError ? (
            <Card className="py-10 text-center space-y-3">
              <p className="text-sm text-red-600">{t('plots.loadError')}</p>
              <Button variant="secondary" onClick={() => void refetchPrices()}>
                {t('common.retry')}
              </Button>
            </Card>
          ) : priceRows.length === 0 ? (
            <EmptyState
              icon={<Store className="w-6 h-6" aria-hidden="true" />}
              title={t('marketPage.emptyTitle')}
              hint={t('marketPage.emptyHint')}
            />
          ) : (
            <Table columns={columns} rows={priceRows} rowKey={(r) => r.id} />
          )}

          {/* 30-Day Trend Line Chart */}
          {selectedCommodity || defaultCommodity ? (
            <SectionCard
              title={t('marketPage.trendTitle', {
                commodity: selectedCommodity || defaultCommodity,
                market: selectedMarket || t('marketPage.allMarkets')
              })}
              action={
                priceRows.length > 0 ? (
                  <div className="w-52">
                    <Select
                      label={t('marketPage.colMarket')}
                      value={selectedMarket}
                      onChange={(e) => setSelectedMarket(e.target.value)}
                      options={priceRows.map((r) => ({ value: r.market, label: r.market }))}
                    />
                  </div>
                ) : null
              }
            >
              {trendLoading ? (
                <Card className="h-64 animate-pulse bg-sand-100" />
              ) : chartSeries.length === 0 ? (
                <EmptyState
                  icon={<TrendingUp className="w-6 h-6" aria-hidden="true" />}
                  title={t('marketPage.trendEmptyTitle')}
                  hint={t('marketPage.trendEmptyHint')}
                />
              ) : (
                <div className="space-y-2">
                  {trendData?.arrival_date ? (
                    <div className="text-caption text-ink-500">
                      {t('marketPage.asOfDate', {
                        date: formatShortDate(trendData.arrival_date)
                      })}
                      {farmRealisedRs !== null
                        ? ` • ${t('marketPage.farmRealisedRef', {
                            price: formatINR(trendData.farm_realised_paise_per_quintal ?? 0)
                          })}`
                        : ''}
                    </div>
                  ) : null}

                  <LazyChart heightClass="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartSeries} margin={{ top: 12, right: 20, left: 4, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                        <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip formatter={(val: unknown) => `Rs ${Number(val).toLocaleString('en-IN')}/qtl`} />
                        <Line
                          type="monotone"
                          dataKey="modalRs"
                          name={t('marketPage.colModal')}
                          stroke="var(--color-brand)"
                          strokeWidth={2.5}
                          dot={false}
                        />
                        {farmRealisedRs !== null ? (
                          <ReferenceLine
                            y={farmRealisedRs}
                            stroke="var(--color-amber)"
                            strokeDasharray="6 3"
                            strokeWidth={2}
                            label={{
                              value: `Your Sale Rs ${farmRealisedRs.toLocaleString('en-IN')}`,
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
