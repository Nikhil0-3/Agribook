import React from 'react';
import { useTranslation } from 'react-i18next';
import { ReceivablesSection } from '../components/domain/ReceivablesSection';
import { PageHeader } from '../components/layout/PageHeader';

export default function Receivables() {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <PageHeader title={t('salesPage.tabReceivables')} subtitle={t('salesPage.subtitle')} />
      <ReceivablesSection />
    </div>
  );
}
