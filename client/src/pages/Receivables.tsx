import React from 'react';
import { Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ReceivablesSection } from '../components/domain/ReceivablesSection';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui';

export default function Receivables() {
  const { t } = useTranslation();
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
            onClick={() => window.print()}
          >
            {t('statement.printBtn')}
          </Button>
        }
      />
      <ReceivablesSection />
    </div>
  );
}
