import React from 'react';
import { useTranslation } from 'react-i18next';
import { CycleExpensesSection } from '../components/domain/CycleExpensesSection';
import { PageHeader } from '../components/layout/PageHeader';

export default function Expenses() {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <PageHeader title={t('expensesPage.title')} subtitle={t('expensesPage.subtitle')} />
      <CycleExpensesSection />
    </div>
  );
}
