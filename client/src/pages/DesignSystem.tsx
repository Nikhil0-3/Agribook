import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  IndianRupee,
  Plus,
  Receipt,
  Sprout,
  Trash2,
  TrendingUp
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../components/layout/AppShell';
import { PageHeader } from '../components/layout/PageHeader';
import {
  Avatar,
  Badge,
  BalanceChip,
  Button,
  Card,
  Checkbox,
  ChipGroup,
  Combobox,
  ConfirmDialog,
  DateField,
  EmptyState,
  FileUpload,
  IconButton,
  Input,
  LanguageToggle,
  ListCard,
  Modal,
  MoneyInput,
  NumberInput,
  Pagination,
  RadioGroup,
  SectionCard,
  SegmentedControl,
  Select,
  Sheet,
  Skeleton,
  Spinner,
  SplitPreview,
  StatCard,
  Stepper,
  Switch,
  Table,
  Tabs,
  Textarea,
  notify,
  type TableColumn
} from '../components/ui';
import { formatINR } from '../lib/money';
import { ALL_CAPABILITIES } from '../lib/permissions';

interface SampleExpenseRow {
  id: string;
  description: string;
  category: string;
  date: string;
  amountPaise: number;
}

function DesignPhotoPreviewField({
  label,
  previewUrl,
  onSelectFile,
  onClear
}: {
  label: string;
  previewUrl: string | null;
  onSelectFile: (file: File | null) => void;
  onClear: () => void;
}) {
  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  return (
    <FileUpload
      label={label}
      previewUrl={previewUrl}
      onFileSelect={onSelectFile}
      onClear={onClear}
    />
  );
}

export default function DesignSystem() {
  const { t } = useTranslation();

  const [plotName, setPlotName] = useState('');
  const [amountPaise, setAmountPaise] = useState<number | null>(150000);
  const [area, setArea] = useState('40');
  const [ownership, setOwnership] = useState('owned');
  const [selectedCombo, setSelectedCombo] = useState('crop-1');
  const [expenseDate, setExpenseDate] = useState('2026-11-27');
  const [notes, setNotes] = useState('');
  const [partnershipOn, setPartnershipOn] = useState(true);
  const [includeLabour, setIncludeLabour] = useState(true);
  const [payMode, setPayMode] = useState('upi');
  const [segment, setSegment] = useState('active');
  const [categoryChip, setCategoryChip] = useState('protection');
  const [tab, setTab] = useState('all');
  const [step, setStep] = useState(1);
  const [page, setPage] = useState(1);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const sampleRows: SampleExpenseRow[] = [
    {
      id: '1',
      description: t('design.sampleExpense1'),
      category: t('design.badgeSuccess'),
      date: '2026-11-26',
      amountPaise: 425000
    },
    {
      id: '2',
      description: t('design.sampleExpense2'),
      category: t('design.badgeWarning'),
      date: '2026-11-25',
      amountPaise: 15900000
    }
  ];

  const columns: TableColumn<SampleExpenseRow>[] = [
    { key: 'description', header: t('design.colItem'), render: (r) => r.description },
    {
      key: 'category',
      header: t('design.colCategory'),
      render: (r) => <Badge tone="success">{r.category}</Badge>
    },
    { key: 'date', header: t('design.colDate'), render: (r) => r.date },
    {
      key: 'amount',
      header: t('design.colAmount'),
      align: 'right',
      render: (r) => formatINR(r.amountPaise)
    }
  ];

  const swatches = [
    { name: 'brand-900', bgClass: 'bg-brand-900', textClass: 'text-surface' },
    { name: 'brand-700', bgClass: 'bg-brand-700', textClass: 'text-surface' },
    { name: 'brand-500', bgClass: 'bg-brand-500', textClass: 'text-surface' },
    { name: 'brand-100', bgClass: 'bg-brand-100', textClass: 'text-ink-900' },
    { name: 'sand-50', bgClass: 'bg-sand-50', textClass: 'text-ink-900' },
    { name: 'sand-100', bgClass: 'bg-sand-100', textClass: 'text-ink-900' },
    { name: 'ink-900', bgClass: 'bg-ink-900', textClass: 'text-surface' },
    { name: 'amber-50 / 600', bgClass: 'bg-amber-50', textClass: 'text-amber-600' },
    { name: 'red-50 / 600', bgClass: 'bg-red-50', textClass: 'text-red-600' },
    { name: 'blue-50 / 600', bgClass: 'bg-blue-50', textClass: 'text-blue-600' }
  ];

  return (
    <AppShell
      previewCapabilities={ALL_CAPABILITIES}
      onQuickAdd={() => notify.info(t('design.toastSavedMsg'))}
    >
      <PageHeader
        title={t('design.title')}
        subtitle={t('design.subtitle')}
        breadcrumbs={[
          { label: t('design.breadcrumbHome'), to: '/' },
          { label: t('design.breadcrumbDesign') }
        ]}
        action={
          <Button leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />} onClick={() => setModalOpen(true)}>
            {t('design.newAction')}
          </Button>
        }
      />

      {/* 1. Tokens, Typography & Money Formatting */}
      <section className="space-y-4">
        <h2 className="text-display-md text-ink-900">{t('design.sections.tokens')}</h2>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard title={t('design.moneyBlockTitle')}>
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-sand-200 pb-2">
                <span className="text-sm text-ink-500">{t('design.moneyZero')}</span>
                <span className="text-base font-semibold tabular-nums text-ink-900">{formatINR(0)}</span>
              </div>
              <div className="flex items-center justify-between border-b border-sand-200 pb-2">
                <span className="text-sm text-ink-500">{t('design.moneySmall')}</span>
                <span className="text-base font-semibold tabular-nums text-ink-900">{formatINR(50000)}</span>
              </div>
              <div className="flex items-center justify-between border-b border-sand-200 pb-2">
                <span className="text-sm text-ink-500">{t('design.moneyLakhs')}</span>
                <span className="text-display-sm font-bold tabular-nums text-brand-800">
                  {formatINR(15900000)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-sm text-ink-500">{t('design.moneyNegative')}</span>
                <div className="flex items-center gap-2">
                  <Badge tone="danger" icon={<AlertTriangle className="w-3 h-3" />}>
                    {t('ui.overdueTag')}
                  </Badge>
                  <span className="text-base font-bold tabular-nums text-red-600">
                    {formatINR(-1245000)}
                  </span>
                </div>
              </div>
            </div>
          </SectionCard>

          <SectionCard title={t('design.typographyTitle')}>
            <div className="space-y-2">
              <div className="text-display-lg text-ink-900">{t('design.displayLg')}</div>
              <div className="text-display-md text-ink-900">{t('design.displayMd')}</div>
              <div className="text-display-sm text-ink-900">{t('design.displaySm')}</div>
              <p className="text-base md:text-sm text-ink-700">{t('design.bodyCopy')}</p>
              <p className="text-caption text-ink-500">{t('design.captionCopy')}</p>
            </div>
          </SectionCard>
        </div>

        <SectionCard title={t('design.paletteTitle')}>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {swatches.map((s) => (
              <div
                key={s.name}
                className={`${s.bgClass} ${s.textClass} rounded border border-sand-200 px-3 py-3 text-xs font-semibold`}
              >
                {s.name}
              </div>
            ))}
          </div>
        </SectionCard>
      </section>

      {/* 2. Buttons & Controls */}
      <section className="space-y-4">
        <h2 className="text-display-md text-ink-900">{t('design.sections.buttons')}</h2>
        <SectionCard title={t('design.sections.buttons')} action={<LanguageToggle />}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              <Button variant="primary">{t('design.btnPrimary')}</Button>
              <Button variant="secondary">{t('design.btnSecondary')}</Button>
              <Button variant="ghost">{t('design.btnGhost')}</Button>
              <Button variant="danger">{t('design.btnDanger')}</Button>
              <Button variant="primary" loading>
                {t('design.btnLoading')}
              </Button>
              <Button variant="secondary" disabled>
                {t('design.btnDisabled')}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button size="sm">{t('design.btnPrimary')} SM</Button>
              <Button size="md">{t('design.btnPrimary')} MD</Button>
              <Button size="lg">{t('design.btnPrimary')} LG</Button>
              <IconButton
                aria-label={t('design.newAction')}
                variant="secondary"
                icon={<Plus className="w-5 h-5" aria-hidden="true" />}
              />
              <IconButton
                aria-label={t('design.openConfirm')}
                variant="danger"
                onClick={() => setConfirmOpen(true)}
                icon={<Trash2 className="w-5 h-5" aria-hidden="true" />}
              />
            </div>

            <Button fullWidth variant="primary">
              {t('design.btnFullWidth')}
            </Button>
          </div>
        </SectionCard>
      </section>

      {/* 3. Form Inputs & Selection */}
      <section className="space-y-4">
        <h2 className="text-display-md text-ink-900">{t('design.sections.forms')}</h2>
        <SectionCard title={t('design.sections.forms')}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label={t('design.inputNameLabel')}
              placeholder={t('design.inputNamePlaceholder')}
              hint={t('design.inputNameHint')}
              value={plotName}
              onChange={(e) => setPlotName(e.target.value)}
            />
            <Input
              label={t('design.inputErrorLabel')}
              defaultValue={t('design.inputErrorValue')}
              error={t('design.inputErrorMsg')}
            />
            <MoneyInput
              label={t('design.moneyInputLabel')}
              hint={t('design.moneyInputHint')}
              valuePaise={amountPaise}
              onChangePaise={setAmountPaise}
            />
            <NumberInput
              label={t('design.numberInputLabel')}
              value={area}
              onChange={(e) => setArea(e.target.value)}
              suffix="G"
            />
            <Select
              label={t('design.selectLabel')}
              value={ownership}
              onChange={(e) => setOwnership(e.target.value)}
              options={[
                { value: 'owned', label: 'Owned' },
                { value: 'leased', label: 'Leased' },
                { value: 'sharecrop', label: 'Sharecrop' }
              ]}
            />
            <Combobox
              label={t('design.comboboxLabel')}
              value={selectedCombo}
              onChange={setSelectedCombo}
              options={[
                { value: 'crop-1', label: t('design.sampleCrop1') },
                { value: 'crop-2', label: t('design.sampleCrop2') },
                { value: 'worker-1', label: t('design.sampleWorker1') },
                { value: 'worker-2', label: t('design.sampleWorker2') }
              ]}
            />
            <DateField
              label={t('design.dateLabel')}
              value={expenseDate}
              onChange={setExpenseDate}
            />
            <DesignPhotoPreviewField
              label={t('design.uploadLabel')}
              previewUrl={previewUrl}
              onSelectFile={(file) => {
                setPreviewUrl((prev) => {
                  if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
                  return file ? URL.createObjectURL(file) : null;
                });
              }}
              onClear={() => {
                setPreviewUrl((prev) => {
                  if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
                  return null;
                });
              }}
            />
            <div className="md:col-span-2">
              <Textarea
                label={t('design.textareaLabel')}
                placeholder={t('design.textareaPlaceholder')}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="space-y-3">
              <Switch
                checked={partnershipOn}
                onChange={setPartnershipOn}
                label={t('design.switchLabel')}
                description={t('design.switchDesc')}
              />
              <Checkbox
                checked={includeLabour}
                onChange={setIncludeLabour}
                label={t('design.checkboxLabel')}
                description={t('design.checkboxDesc')}
              />
            </div>

            <div className="space-y-3">
              <RadioGroup
                name="payMode"
                label={t('design.radioLabel')}
                value={payMode}
                onChange={setPayMode}
                options={[
                  { value: 'cash', label: 'Cash' },
                  { value: 'upi', label: 'UPI' },
                  { value: 'bank', label: 'Bank' }
                ]}
              />
              <div>
                <div className="text-sm font-medium text-ink-900 mb-1.5">
                  {t('design.segmentedLabel')}
                </div>
                <SegmentedControl
                  ariaLabel={t('design.segmentedLabel')}
                  value={segment}
                  onChange={setSegment}
                  options={[
                    { value: 'active', label: t('design.tabAll') },
                    { value: 'shared', label: t('design.tabShared') }
                  ]}
                />
              </div>
            </div>
          </div>
        </SectionCard>
      </section>

      {/* 4. Navigation, Tabs & Steppers */}
      <section className="space-y-4">
        <h2 className="text-display-md text-ink-900">{t('design.sections.navigation')}</h2>
        <SectionCard title={t('design.sections.navigation')}>
          <div className="space-y-5">
            <Tabs
              ariaLabel={t('design.sections.navigation')}
              value={tab}
              onChange={setTab}
              items={[
                { value: 'all', label: t('design.tabAll'), count: 14 },
                { value: 'shared', label: t('design.tabShared'), count: 8 },
                { value: 'void', label: t('design.tabVoid'), count: 1 }
              ]}
            />
            <Stepper
              currentStep={step}
              onStepClick={setStep}
              steps={[
                { id: '1', label: t('design.step1') },
                { id: '2', label: t('design.step2') },
                { id: '3', label: t('design.step3') }
              ]}
            />
            <Pagination page={page} limit={20} total={75} onPageChange={setPage} />
          </div>
        </SectionCard>
      </section>

      {/* 5. Cards, Badges, Tables & Domain Splits */}
      <section className="space-y-4">
        <h2 className="text-display-md text-ink-900">{t('design.sections.data')}</h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <StatCard
            label={t('design.statRevenueLabel')}
            value={formatINR(15900000)}
            delta={t('design.statRevenueDelta')}
            tone="success"
            icon={<TrendingUp className="w-4 h-4" />}
          />
          <StatCard
            label={t('design.statOverdueLabel')}
            value={formatINR(-1245000)}
            delta={t('design.statOverdueDelta')}
            tone="danger"
            icon={<IndianRupee className="w-4 h-4" />}
          />
          <Card padding="md" className="space-y-3">
            <div className="text-sm font-semibold text-ink-900">{t('design.splitCardTitle')}</div>
            <SplitPreview amountPaise={amountPaise ?? 0} farmerPct={50} partnerPct={50} />
          </Card>
        </div>

        <SectionCard title={t('design.chipCategoryLabel')}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 items-center">
              <Badge tone="neutral">{t('design.badgeNeutral')}</Badge>
              <Badge tone="success">{t('design.badgeSuccess')}</Badge>
              <Badge tone="warning">{t('design.badgeWarning')}</Badge>
              <Badge tone="danger">{t('design.badgeDanger')}</Badge>
              <Badge tone="info">{t('design.badgeInfo')}</Badge>
              <Avatar name="Nikhil More" size="sm" />
              <Avatar name="Ram Partner" size="md" />
            </div>

            <div className="flex flex-wrap gap-2">
              <BalanceChip amountPaise={4700000} />
              <BalanceChip amountPaise={-1245000} />
              <BalanceChip amountPaise={0} />
            </div>

            <ChipGroup
              label={t('design.chipCategoryLabel')}
              value={categoryChip}
              onChange={setCategoryChip}
              items={[
                { value: 'seeds', label: 'Seeds', icon: <Sprout className="w-4 h-4" /> },
                { value: 'protection', label: 'Protection' },
                { value: 'labour', label: 'Labour' }
              ]}
            />
          </div>
        </SectionCard>

        <SectionCard title={t('design.tableTitle')}>
          <div className="space-y-4">
            <div className="hidden md:block">
              <Table columns={columns} rows={sampleRows} rowKey={(r) => r.id} />
            </div>
            <div className="md:hidden space-y-2.5">
              {sampleRows.map((r) => (
                <ListCard
                  key={r.id}
                  title={r.description}
                  subtitle={r.date}
                  value={formatINR(r.amountPaise)}
                  badge={<Badge tone="success">{r.category}</Badge>}
                />
              ))}
            </div>
          </div>
        </SectionCard>
      </section>

      {/* 6. Feedback, Overlays & Empty States */}
      <section className="space-y-4">
        <h2 className="text-display-md text-ink-900">{t('design.sections.feedback')}</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard title={t('design.sections.feedback')}>
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setModalOpen(true)}>
                  {t('design.openModal')}
                </Button>
                <Button variant="secondary" onClick={() => setSheetOpen(true)}>
                  {t('design.openSheet')}
                </Button>
                <Button variant="danger" onClick={() => setConfirmOpen(true)}>
                  {t('design.openConfirm')}
                </Button>
                <Button variant="ghost" onClick={() => notify.success(t('design.toastSavedMsg'))}>
                  {t('design.toastSuccess')}
                </Button>
                <Button variant="ghost" onClick={() => notify.error(t('design.toastErrorMsg'))}>
                  {t('design.toastError')}
                </Button>
              </div>
              <Spinner label={t('ui.loading')} />
              <Skeleton variant="row" count={2} />
            </div>
          </SectionCard>

          <SectionCard title={t('design.emptyTableTitle')}>
            <EmptyState
              icon={<Receipt className="w-6 h-6" />}
              title={t('design.emptyTitle')}
              hint={t('design.emptyHint')}
              action={<Button onClick={() => setModalOpen(true)}>{t('design.emptyAction')}</Button>}
            />
          </SectionCard>
        </div>
      </section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('design.modalTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('ui.cancel')}
            </Button>
            <Button onClick={() => setModalOpen(false)}>{t('ui.confirm')}</Button>
          </>
        }
      >
        <p className="text-sm text-ink-700">{t('design.modalBody')}</p>
      </Modal>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t('design.sheetTitle')}
        footer={
          <Button variant="secondary" onClick={() => setSheetOpen(false)}>
            {t('ui.close')}
          </Button>
        }
      >
        <p className="text-sm text-ink-700">{t('design.sheetBody')}</p>
      </Sheet>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          notify.success(t('design.toastSavedMsg'));
        }}
        title={t('design.confirmTitle')}
        consequence={t('design.confirmConsequence')}
        destructive
        requireTypedText={t('design.confirmWord')}
      />
    </AppShell>
  );
}
