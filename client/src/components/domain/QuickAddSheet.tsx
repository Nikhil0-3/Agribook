import React, { useState } from 'react';
import { CalendarCheck, ReceiptIndianRupee, ShoppingBag } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCapability } from '../../hooks/useCapability';
import { useSeasonFilter } from '../../lib/season';
import { useAuthStore } from '../../stores/authStore';
import { Sheet } from '../ui/Sheet';
import { ExpenseEntrySheet } from './ExpenseEntrySheet';
import { SaleEntrySheet } from './SaleEntrySheet';

export interface QuickAddSheetProps {
  open: boolean;
  onClose: () => void;
}

export function QuickAddSheet({ open, onClose }: QuickAddSheetProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { withSeason } = useSeasonFilter();
  const user = useAuthStore((s) => s.user);
  const canWriteExpense = useCapability('expense.write') || user?.role === 'partner';
  const canWriteSale = useCapability('sale.write') || user?.role === 'partner';
  const canWriteAttendance = useCapability('attendance.write');

  const [expenseOpen, setExpenseOpen] = useState(false);
  const [saleOpen, setSaleOpen] = useState(false);

  const actions = [
    canWriteExpense
      ? {
          id: 'expense',
          label: t('quickAdd.expenseTitle'),
          hint: t('quickAdd.expenseHint'),
          icon: <ReceiptIndianRupee className="w-6 h-6 text-brand-700" aria-hidden="true" />,
          onSelect: () => {
            onClose();
            setExpenseOpen(true);
          }
        }
      : null,
    canWriteSale
      ? {
          id: 'sale',
          label: t('quickAdd.saleTitle'),
          hint: t('quickAdd.saleHint'),
          icon: <ShoppingBag className="w-6 h-6 text-brand-700" aria-hidden="true" />,
          onSelect: () => {
            onClose();
            setSaleOpen(true);
          }
        }
      : null,
    canWriteAttendance
      ? {
          id: 'attendance',
          label: t('quickAdd.attendanceTitle'),
          hint: t('quickAdd.attendanceHint'),
          icon: <CalendarCheck className="w-6 h-6 text-brand-700" aria-hidden="true" />,
          onSelect: () => {
            onClose();
            navigate(withSeason('/attendance'));
          }
        }
      : null
  ].filter(Boolean) as Array<{
    id: string;
    label: string;
    hint: string;
    icon: React.ReactNode;
    onSelect: () => void;
  }>;

  return (
    <>
      <Sheet open={open} onClose={onClose} title={t('nav.quickAdd')}>
        <div className="space-y-2.5">
          <p className="text-sm text-ink-500">{t('quickAdd.subtitle')}</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            {actions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onSelect}
                className="min-h-[76px] p-4 rounded-card border border-sand-200 bg-sand-50 hover:bg-brand-50/40 hover:border-brand-500 text-left flex sm:flex-col items-center sm:items-start gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <div className="w-11 h-11 rounded-full bg-brand-100/70 flex items-center justify-center shrink-0">
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <div className="text-base font-semibold text-ink-900">{item.label}</div>
                  <div className="text-caption text-ink-500">{item.hint}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </Sheet>

      <ExpenseEntrySheet open={expenseOpen} onClose={() => setExpenseOpen(false)} />
      <SaleEntrySheet open={saleOpen} onClose={() => setSaleOpen(false)} />
    </>
  );
}
