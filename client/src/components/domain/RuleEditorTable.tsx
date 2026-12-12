import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SplitBearer } from '../../api/partnerships';
import { pickLocalizedName, type LocalizedNamesMap } from '../../lib/localizedNames';
import { NumberInput, Select } from '../ui';

export interface EditableRuleRow {
  category_id: string;
  category_name: string;
  names: LocalizedNamesMap | null;
  group: string;
  is_labour: boolean;
  bearer: SplitBearer;
  farmer_pct: number;
  partner_pct: number;
}

export interface RuleEditorTableProps {
  rows: readonly EditableRuleRow[];
  onChange: (nextRows: EditableRuleRow[]) => void;
  disabled?: boolean;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function deriveBearerFromPct(farmerPct: number, partnerPct: number): SplitBearer {
  if (farmerPct === 100 && partnerPct === 0) return 'farmer';
  if (partnerPct === 100 && farmerPct === 0) return 'partner';
  return 'both';
}

function getPresetValue(row: EditableRuleRow): string {
  if (row.farmer_pct === 50 && row.partner_pct === 50) return '50_50';
  if (row.farmer_pct === 0 && row.partner_pct === 100) return 'partner';
  if (row.farmer_pct === 100 && row.partner_pct === 0) return 'farmer';
  return 'custom';
}

export function RuleEditorTable({ rows, onChange, disabled = false }: RuleEditorTableProps) {
  const { t, i18n } = useTranslation();

  const updateRow = (index: number, nextFarmer: number, nextPartner: number) => {
    const f = clampPct(nextFarmer);
    const p = clampPct(nextPartner);
    const updated = rows.map((row, idx) =>
      idx === index
        ? {
            ...row,
            farmer_pct: f,
            partner_pct: p,
            bearer: deriveBearerFromPct(f, p)
          }
        : row
    );
    onChange(updated);
  };

  const handlePresetChange = (index: number, preset: string) => {
    if (preset === '50_50') updateRow(index, 50, 50);
    else if (preset === 'partner') updateRow(index, 0, 100);
    else if (preset === 'farmer') updateRow(index, 100, 0);
  };

  return (
    <div className="border border-sand-200 rounded-card overflow-hidden">
      <div className="hidden md:grid md:grid-cols-12 gap-3 px-4 py-2.5 bg-sand-100 border-b border-sand-200 text-caption font-semibold text-ink-700">
        <div className="col-span-4">{t('partnership.categoryCol')}</div>
        <div className="col-span-4">{t('partnership.bearerCol')}</div>
        <div className="col-span-2 text-right">{t('partnership.farmerPctCol')}</div>
        <div className="col-span-2 text-right">{t('partnership.partnerPctCol')}</div>
      </div>

      <div className="divide-y divide-sand-200 bg-surface">
        {rows.map((row, idx) => {
          const label = pickLocalizedName(row.names, i18n.language, row.category_name);
          const preset = getPresetValue(row);

          return (
            <div
              key={row.category_id}
              className="p-3 md:px-4 md:py-2.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
            >
              <div className="md:col-span-4 min-w-0">
                <div className="text-sm font-medium text-ink-900 truncate">{label}</div>
                {label !== row.category_name ? (
                  <div className="text-caption text-ink-500 truncate">{row.category_name}</div>
                ) : null}
              </div>

              <div className="md:col-span-4">
                <Select
                  aria-label={`${label} ${t('partnership.bearerCol')}`}
                  value={preset}
                  disabled={disabled}
                  onChange={(e) => handlePresetChange(idx, e.target.value)}
                  options={[
                    { value: '50_50', label: t('partnership.bearerBoth') },
                    { value: 'partner', label: t('partnership.bearerPartner') },
                    { value: 'farmer', label: t('partnership.bearerFarmer') },
                    ...(preset === 'custom'
                      ? [{ value: 'custom', label: t('partnership.bearerCustom') }]
                      : [])
                  ]}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 md:col-span-4">
                <NumberInput
                  aria-label={`${label} ${t('partnership.farmerPctCol')}`}
                  min={0}
                  max={100}
                  step="1"
                  suffix="%"
                  disabled={disabled}
                  value={row.farmer_pct}
                  onChange={(e) => {
                    const nextF = clampPct(Number(e.target.value));
                    updateRow(idx, nextF, 100 - nextF);
                  }}
                />
                <NumberInput
                  aria-label={`${label} ${t('partnership.partnerPctCol')}`}
                  min={0}
                  max={100}
                  step="1"
                  suffix="%"
                  disabled={disabled}
                  value={row.partner_pct}
                  onChange={(e) => {
                    const nextP = clampPct(Number(e.target.value));
                    updateRow(idx, 100 - nextP, nextP);
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
