import React, { useEffect, useState } from 'react';
import { FileDown, Landmark, Printer, Save, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useUpdateCycle, type CycleDetail } from '../../api/plotsAndCycles';
import { buildPdfLabelsDict, fetchReportPrintHtml } from '../../api/reports';
import { getActiveLanguage } from '../../lib/format';
import { openAndPrintAsyncHtml } from '../../lib/printHtml';
import { Button, Card, SectionCard, notify } from '../ui';
import { ReportPreviewModal, type ReportPreviewTarget } from './ReportPreviewModal';

interface CycleDocumentsTabProps {
  cycle: CycleDetail;
  cropYear?: number | null;
  canWriteCycle?: boolean;
}

export function CycleDocumentsTab({
  cycle,
  cropYear = null,
  canWriteCycle = false
}: CycleDocumentsTabProps) {
  const { t, i18n } = useTranslation();
  const lang = getActiveLanguage(i18n.language);
  const updateCycle = useUpdateCycle(cycle.id);
  const [damageDesc, setDamageDesc] = useState(cycle.damage_description ?? '');
  const [previewTarget, setPreviewTarget] = useState<ReportPreviewTarget | null>(null);

  useEffect(() => {
    setDamageDesc(cycle.damage_description ?? '');
  }, [cycle.id, cycle.damage_description]);

  const handleSaveDamage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateCycle.mutateAsync({ damage_description: damageDesc.trim() });
      notify.success(t('cycleDetail.documentsTab.damageSavedMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleDirectPrint = async (printPath: string, extra?: Record<string, string | undefined>) => {
    try {
      await openAndPrintAsyncHtml(
        () =>
          fetchReportPrintHtml(printPath, {
            lang,
            extraParams: extra,
            labels: buildPdfLabelsDict(t)
          }),
        { loadingMessage: t('statement.printBtn') }
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  return (
    <div className="space-y-4">
      <SectionCard title={t('cycleDetail.tabs.documents')}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Bank-Ready Income Statement */}
          <Card data-testid="doc-bank-income-card" className="flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-ink-900 font-semibold">
                <Landmark className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h3>{t('reportsPage.cards.bankIncome.title')}</h3>
              </div>
              <p className="text-sm text-ink-600">{t('reportsPage.cards.bankIncome.question')}</p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                data-testid="doc-bank-income-preview-btn"
                leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
                onClick={() =>
                  setPreviewTarget({
                    type: 'bank-income',
                    entityId: cycle.id,
                    pdfPath: `/reports/bank-income/${cycle.id}/pdf`,
                    filename: `bank-income-${cycle.id}.pdf`,
                    title: t('reportsPage.cards.bankIncome.title'),
                    shareHeadline: t('reportsPage.cards.bankIncome.title'),
                    supportsLocalizedPdf: true,
                    extraParams: cropYear ? { crop_year: String(cropYear) } : undefined
                  })
                }
              >
                {t('reportsPage.previewPdfBtn')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                data-testid="doc-bank-income-print-btn"
                leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
                onClick={() =>
                  void handleDirectPrint(`/reports/bank-income/${cycle.id}/print`, {
                    crop_year: cropYear ? String(cropYear) : undefined
                  })
                }
              >
                {t('statement.printBtn')}
              </Button>
            </div>
          </Card>

          {/* Insurance Claim Report */}
          <Card
            data-testid="doc-insurance-claim-card"
            className="flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-ink-900 font-semibold">
                <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h3>{t('reportsPage.cards.insuranceClaim.title')}</h3>
              </div>
              <p className="text-sm text-ink-600">{t('reportsPage.cards.insuranceClaim.question')}</p>
              <form onSubmit={(e) => void handleSaveDamage(e)} className="space-y-2">
                <label
                  htmlFor="cycle-damage-desc"
                  className="block text-xs font-medium text-ink-700"
                >
                  {t('reportsPage.cards.insuranceClaim.damageDescLabel')}
                </label>
                <textarea
                  id="cycle-damage-desc"
                  data-testid="cycle-damage-desc-input"
                  rows={3}
                  disabled={!canWriteCycle || cycle.status === 'settled'}
                  value={damageDesc}
                  onChange={(e) => setDamageDesc(e.target.value)}
                  placeholder={t('reportsPage.cards.insuranceClaim.damageDescPlaceholder')}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60"
                />
                {canWriteCycle && cycle.status !== 'settled' ? (
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    loading={updateCycle.isPending}
                    data-testid="cycle-damage-save-btn"
                    leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                  >
                    {t('cycleDetail.documentsTab.saveDamageBtn')}
                  </Button>
                ) : null}
              </form>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                data-testid="doc-insurance-claim-preview-btn"
                leftIcon={<FileDown className="w-4 h-4" aria-hidden="true" />}
                onClick={() =>
                  setPreviewTarget({
                    type: 'insurance-claim',
                    entityId: cycle.id,
                    pdfPath: `/reports/insurance-claim/${cycle.id}/pdf`,
                    filename: `insurance-claim-${cycle.id}.pdf`,
                    title: t('reportsPage.cards.insuranceClaim.title'),
                    shareHeadline: t('reportsPage.cards.insuranceClaim.title'),
                    supportsLocalizedPdf: true,
                    extraParams: {
                      damage_description: damageDesc.trim() || undefined
                    }
                  })
                }
              >
                {t('reportsPage.previewPdfBtn')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                data-testid="doc-insurance-claim-print-btn"
                leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
                onClick={() =>
                  void handleDirectPrint(`/reports/insurance-claim/${cycle.id}/print`, {
                    damage_description: damageDesc.trim() || undefined
                  })
                }
              >
                {t('statement.printBtn')}
              </Button>
            </div>
          </Card>
        </div>
      </SectionCard>

      <ReportPreviewModal
        open={Boolean(previewTarget)}
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}
