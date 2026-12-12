import React from 'react';
import { Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { buildPdfLabelsDict, fetchReportPrintHtml } from '../api/reports';
import { ReceivablesSection } from '../components/domain/ReceivablesSection';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui';
import { getActiveLanguage } from '../lib/format';
import { openAndPrintAsyncHtml } from '../lib/printHtml';

export default function Receivables() {
  const { t, i18n } = useTranslation();
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('salesPage.tabReceivables')}
        subtitle={t('salesPage.subtitle')}
        action={
          <Button
            variant="secondary"
            size="sm"
            className="print:hidden"
            leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
            onClick={() => {
              const activeLang = getActiveLanguage(i18n.language);
              if (activeLang === 'mr' || activeLang === 'hi') {
                void openAndPrintAsyncHtml(
                  () =>
                    fetchReportPrintHtml('/reports/receivables/print', {
                      lang: activeLang,
                      labels: buildPdfLabelsDict(t)
                    }),
                  { loadingMessage: t('reportsPage.generatingPreview') }
                ).catch(() => window.print());
                return;
              }
              window.print();
            }}
          >
            {t('statement.printBtn')}
          </Button>
        }
      />
      <ReceivablesSection />
    </div>
  );
}
