import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, ShieldAlert, Sprout, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCreateSpray, useSprays, useVoidSpray, type SprayLogItem } from '../../api/sprays';
import { useCapability } from '../../hooks/useCapability';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  DateField,
  EmptyState,
  Input,
  Modal,
  SectionCard,
  VoiceMicButton,
  notify
} from '../ui';

export interface CycleHealthTabProps {
  cycleId: string;
  plotId?: string | null;
  isSettled?: boolean;
}

function todayYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.round(days)));
  return d.toISOString().slice(0, 10);
}

export function CycleHealthTab({ cycleId, plotId = null, isSettled = false }: CycleHealthTabProps) {
  const { t } = useTranslation();
  const canWrite = useCapability('cycle.write');

  const [showVoided, setShowVoided] = useState(false);
  const { data: sprays = [], isLoading, isError, refetch } = useSprays(cycleId, showVoided);
  const createSpray = useCreateSpray();
  const voidSpray = useVoidSpray(cycleId);

  const [createOpen, setCreateOpen] = useState(false);
  const [appliedOn, setAppliedOn] = useState(todayYmd);
  const [chemicalName, setChemicalName] = useState('');
  const [dose, setDose] = useState('2');
  const [doseUnit, setDoseUnit] = useState('ml/L');
  const [waterLitres, setWaterLitres] = useState('200');
  const [phiDays, setPhiDays] = useState('7');
  const [appliedBy, setAppliedBy] = useState('');
  const [notes, setNotes] = useState('');

  const [voidTarget, setVoidTarget] = useState<SprayLogItem | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const activePhiSpray = useMemo(
    () =>
      sprays
        .filter((s) => s.status !== 'void' && s.is_phi_active)
        .sort((a, b) => b.safe_harvest_date.localeCompare(a.safe_harvest_date))[0] ?? null,
    [sprays]
  );

  const previewSafeDate = useMemo(
    () => addDaysYmd(appliedOn, Number(phiDays) || 0),
    [appliedOn, phiDays]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chemicalName.trim()) {
      notify.error(t('cropHealth.chemicalRequired'));
      return;
    }
    try {
      await createSpray.mutateAsync({
        client_uuid: crypto.randomUUID(),
        cycle_id: cycleId,
        plot_id: plotId,
        applied_on: appliedOn,
        chemical_name: chemicalName.trim(),
        dose: Math.max(0, Number(dose) || 0),
        dose_unit: doseUnit.trim() || 'ml/L',
        water_litres: Math.max(0, Number(waterLitres) || 0),
        phi_days: Math.max(0, Math.round(Number(phiDays) || 0)),
        applied_by: appliedBy.trim(),
        notes: notes.trim()
      });
      notify.success(t('cropHealth.savedMsg'));
      setCreateOpen(false);
      setChemicalName('');
      setNotes('');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    try {
      await voidSpray.mutateAsync({ id: voidTarget.id, reason: voidReason.trim() });
      notify.success(t('cropHealth.voidedMsg'));
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  return (
    <div className="space-y-4">
      {activePhiSpray ? (
        <Card className="border-amber-600/30 bg-amber-50/70">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-sm font-semibold text-ink-900">
                {t('cropHealth.activePhiBannerTitle', {
                  chemical: activePhiSpray.chemical_name,
                  safeDate: activePhiSpray.safe_harvest_date
                })}
              </div>
              <div className="text-caption text-ink-600 mt-0.5">
                {t('cropHealth.activePhiBannerHint', {
                  days: activePhiSpray.days_remaining,
                  appliedOn: activePhiSpray.applied_on,
                  phiDays: activePhiSpray.phi_days
                })}
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      <SectionCard
        title={t('cropHealth.sectionTitle')}
        action={
          <div className="flex flex-wrap items-center gap-3">
            <Checkbox
              label={t('cropHealth.showVoided')}
              checked={showVoided}
              onChange={setShowVoided}
            />
            {canWrite && !isSettled ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                onClick={() => setCreateOpen(true)}
              >
                {t('cropHealth.logSprayBtn')}
              </Button>
            ) : null}
          </div>
        }
      >
        {isLoading ? (
          <div className="h-32 rounded-card bg-sand-100 animate-pulse" />
        ) : isError ? (
          <EmptyState
            icon={<AlertTriangle className="w-6 h-6" aria-hidden="true" />}
            title={t('plots.loadError')}
            hint={t('cropHealth.emptyHint')}
            action={
              <Button variant="secondary" onClick={() => void refetch()}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : sprays.length === 0 ? (
          <EmptyState
            icon={<Sprout className="w-6 h-6" aria-hidden="true" />}
            title={t('cropHealth.emptyTitle')}
            hint={t('cropHealth.emptyHint')}
            action={
              canWrite && !isSettled ? (
                <Button
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => setCreateOpen(true)}
                >
                  {t('cropHealth.logSprayBtn')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-3">
            {sprays.map((spray) => {
              const isVoid = spray.status === 'void';
              return (
                <Card
                  key={spray.id}
                  className={isVoid ? 'opacity-60 bg-sand-50' : ''}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink-900">{spray.chemical_name}</span>
                        {isVoid ? (
                          <Badge tone="danger">{t('cropHealth.voidedBadge')}</Badge>
                        ) : spray.is_phi_active ? (
                          <Badge tone="warning">
                            {t('cropHealth.countdownActive', { days: spray.days_remaining })}
                          </Badge>
                        ) : (
                          <Badge tone="success">
                            <CheckCircle2 className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                            {t('cropHealth.countdownSafe')}
                          </Badge>
                        )}
                      </div>
                      <div className="text-caption text-ink-600 flex flex-wrap gap-x-3 gap-y-1">
                        <span>
                          {t('cropHealth.appliedOnLabel')}: {spray.applied_on}
                        </span>
                        <span>
                          {t('cropHealth.phiLabel')}: {spray.phi_days} {t('cycleDetail.daysUnit')}
                        </span>
                        <span className="font-medium text-ink-800">
                          {t('cropHealth.safeDateLabel')}: {spray.safe_harvest_date}
                        </span>
                        {spray.dose > 0 ? (
                          <span>
                            {spray.dose} {spray.dose_unit}
                            {spray.water_litres > 0 ? ` (${spray.water_litres} L)` : ''}
                          </span>
                        ) : null}
                        {spray.applied_by ? <span>• {spray.applied_by}</span> : null}
                      </div>
                      {spray.notes ? <div className="text-xs text-ink-500">{spray.notes}</div> : null}
                    </div>

                    {canWrite && !isSettled && !isVoid ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('ui.delete')}
                        leftIcon={<Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />}
                        onClick={() => setVoidTarget(spray)}
                      >
                        {t('cropHealth.voidBtn')}
                      </Button>
                    ) : null}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </SectionCard>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('cropHealth.logSprayBtn')}>
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <DateField
              label={t('cropHealth.appliedOnLabel')}
              value={appliedOn}
              onChange={setAppliedOn}
            />
            <Input
              label={t('cropHealth.phiDaysInputLabel')}
              type="number"
              min="0"
              max="365"
              value={phiDays}
              onChange={(e) => setPhiDays(e.target.value)}
            />
          </div>
          <div className="text-xs text-brand-700 font-medium">
            {t('cropHealth.safeDatePreview', { date: previewSafeDate })}
          </div>
          <div className="space-y-1.5">
            <Input
              label={t('cropHealth.chemicalLabel')}
              placeholder={t('cropHealth.chemicalPlaceholder')}
              value={chemicalName}
              onChange={(e) => setChemicalName(e.target.value)}
              required
            />
            <VoiceMicButton
              active={createOpen}
              testId="spray-chemical-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setChemicalName(trimmed);
              }}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Input
              label={t('cropHealth.doseLabel')}
              type="number"
              min="0"
              step="0.1"
              value={dose}
              onChange={(e) => setDose(e.target.value)}
            />
            <Input
              label={t('cropHealth.unitLabel')}
              value={doseUnit}
              onChange={(e) => setDoseUnit(e.target.value)}
            />
            <Input
              label={t('cropHealth.waterLabel')}
              type="number"
              min="0"
              value={waterLitres}
              onChange={(e) => setWaterLitres(e.target.value)}
            />
          </div>
          <Input
            label={t('cropHealth.appliedByLabel')}
            value={appliedBy}
            onChange={(e) => setAppliedBy(e.target.value)}
          />
          <div className="space-y-1.5">
            <Input
              label={t('cropHealth.notesLabel')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <VoiceMicButton
              active={createOpen}
              testId="spray-notes-voice-mic-btn"
              onTranscriptFinal={(transcript) => {
                const trimmed = transcript.trim();
                if (!trimmed) return;
                setNotes(trimmed);
              }}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('ui.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={createSpray.isPending}>
              {t('settingsPage.saveBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(voidTarget)} onClose={() => setVoidTarget(null)} title={t('cropHealth.voidTitle')}>
        <div className="space-y-4">
          <p className="text-sm text-ink-600">{t('cropHealth.voidConsequence')}</p>
          <Input
            label={t('expensesPage.voidReasonLabel')}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setVoidTarget(null)}>
              {t('ui.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={voidSpray.isPending}
              disabled={!voidReason.trim()}
              onClick={() => void handleConfirmVoid()}
            >
              {t('cropHealth.voidBtn')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
