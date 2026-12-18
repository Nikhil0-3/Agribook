import React, { useEffect, useRef, useState } from 'react';
import { Bot, Check, Loader2, MessageSquare, Send, Square } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  askAssistantQuery,
  askAssistantStream,
  type AssistantWriteProposal
} from '../../api/assistant';
import { isPartnerPendingOutcome, useCreateExpense } from '../../api/expensesAndLedger';
import { useSplitRuleTemplate } from '../../api/partnerships';
import { useCycles } from '../../api/plotsAndCycles';
import { useCreateSale } from '../../api/salesAndReceivables';
import {
  CLIENT_ASSISTANT_SUGGESTIONS,
  answerAssistantOffline,
  matchClientAssistantIntent,
  saveAssistantToolSnapshot
} from '../../lib/assistantOffline';
import { normalizeAppLanguage } from '../../lib/i18n';
import { pickLocalizedName } from '../../lib/localizedNames';
import { toPaise } from '../../lib/money';
import { useAuthStore } from '../../stores/authStore';
import { useOfflineStore } from '../../stores/offlineStore';
import {
  Button,
  DateField,
  Input,
  NumberInput,
  Select,
  Sheet,
  VoiceMicButton,
  notify
} from '../ui';

export interface AssistantSheetProps {
  open: boolean;
  onClose: () => void;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ast-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function AssistantSheet({ open, onClose }: AssistantSheetProps) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);
  const assistantLlmEnabled = useAuthStore((s) => s.assistantLlmEnabled);
  const isOnline = useOfflineStore((s) => s.isOnline);
  const { data: cycles } = useCycles('all');
  const { data: categories } = useSplitRuleTemplate();
  const createExpense = useCreateExpense();
  const createSale = useCreateSale();

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [showFallbackChips, setShowFallbackChips] = useState(false);
  const [proposal, setProposal] = useState<AssistantWriteProposal | null>(null);

  // Editable prefilled confirmation fields for proposed expense
  const [expCycleId, setExpCycleId] = useState('');
  const [expCategoryId, setExpCategoryId] = useState('');
  const [expAmountRs, setExpAmountRs] = useState('');
  const [expDate, setExpDate] = useState('');
  const [expDesc, setExpDesc] = useState('');

  // Editable prefilled confirmation fields for proposed sale
  const [saleCycleId, setSaleCycleId] = useState('');
  const [saleBuyer, setSaleBuyer] = useState('');
  const [saleQty, setSaleQty] = useState(0);
  const [saleUnit, setSaleUnit] = useState<'kg' | 'quintal' | 'tonne' | 'dozen'>('kg');
  const [saleRateRs, setSaleRateRs] = useState('');
  const [saleDate, setSaleDate] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const activeLang = normalizeAppLanguage(i18n.language);
  const suggestions = CLIENT_ASSISTANT_SUGGESTIONS[activeLang];

  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setStreaming(false);
      setActiveTool(null);
    }
  }, [open]);

  const applyProposalDraft = (next: AssistantWriteProposal) => {
    setProposal(next);
    if (next.action === 'addExpense') {
      setExpCycleId(next.draft.cycle_id);
      setExpCategoryId(next.draft.category_id);
      setExpAmountRs(String(next.draft.amount_rupees));
      setExpDate(next.draft.expense_date);
      setExpDesc(next.draft.description);
    } else {
      setSaleCycleId(next.draft.cycle_id);
      setSaleBuyer(next.draft.buyer_name);
      setSaleQty(next.draft.quantity);
      setSaleUnit(next.draft.unit);
      setSaleRateRs(String(next.draft.rate_rupees));
      setSaleDate(next.draft.sale_date);
    }
  };

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setStreaming(false);
    setActiveTool(null);
  };

  const submitQuestion = async (rawText: string) => {
    const q = rawText.trim();
    if (!q || streaming) return;

    setQuestion(q);
    setAnswer('');
    setErrorMsg('');
    setShowFallbackChips(false);
    setProposal(null);
    setActiveTool(null);

    const clientMatch = matchClientAssistantIntent(q);

    // Offline path: answer from cached data / offline store or say connection needed
    if (!isOnline) {
      const offlineResult = answerAssistantOffline({
        question: q,
        lang: activeLang,
        farmId: farm?.id ?? '',
        role: currentUser?.role ?? '',
        queryClient
      });
      setAnswer(offlineResult.answer);
      setShowFallbackChips(offlineResult.mode === 'fallback');
      return;
    }

    // Rule-matched or keyless fallback path -> synchronous DB lookup with zero loading spinner
    if (clientMatch || !assistantLlmEnabled) {
      try {
        const res = await askAssistantQuery({ question: q, lang: activeLang });
        if (res.mode !== 'forward_llm') {
          setAnswer(res.answer);
          setShowFallbackChips(res.mode === 'fallback');
          if (res.mode === 'rule' && res.tool_name && res.data && farm?.id) {
            const extraKey =
              res.tool_name === 'getRecentExpenses' && clientMatch
                ? `getRecentExpenses_${clientMatch.periodKey}`
                : res.tool_name === 'getMandiPrice' && clientMatch?.commodity
                  ? `getMandiPrice_${clientMatch.commodity.toLowerCase()}`
                  : res.tool_name;
            const snapshotPayload = {
              ...res.data,
              _renderedAnswer: res.answer,
              _hasData: res.has_data
            };
            saveAssistantToolSnapshot({
              farmId: farm.id,
              role: currentUser?.role ?? '',
              cacheKey: extraKey,
              payload: snapshotPayload
            });
            if (extraKey !== res.tool_name) {
              saveAssistantToolSnapshot({
                farmId: farm.id,
                role: currentUser?.role ?? '',
                cacheKey: res.tool_name,
                payload: snapshotPayload
              });
            }
          }
          return;
        }
      } catch (err) {
        // If request fails due to network loss, serve offline cached answer
        const status =
          err && typeof err === 'object' && 'status' in err
            ? (err as { status?: number }).status
            : undefined;
        if (!status) {
          const offlineResult = answerAssistantOffline({
            question: q,
            lang: activeLang,
            farmId: farm?.id ?? '',
            role: currentUser?.role ?? '',
            queryClient
          });
          setAnswer(offlineResult.answer);
          setShowFallbackChips(offlineResult.mode === 'fallback');
          return;
        }
        const msg =
          err && typeof err === 'object' && 'message' in err
            ? String((err as { message: unknown }).message)
            : 'Assistant request failed';
        setErrorMsg(msg);
        return;
      }
    }

    // Optional LLM streaming path when ASSISTANT_API_KEY is configured and rules did not match
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await askAssistantStream({
        question: q,
        signal: controller.signal,
        onEvent: (ev) => {
          if (ev.type === 'tool') {
            setActiveTool(ev.name);
          } else if (ev.type === 'proposal') {
            applyProposalDraft(ev.proposal);
          } else if (ev.type === 'delta') {
            setActiveTool(null);
            setAnswer((prev) => prev + ev.text);
          } else if (ev.type === 'error') {
            setActiveTool(null);
            setAnswer(
              activeLang === 'mr'
                ? 'मी या प्रश्नांची उत्तरे देऊ शकतो:'
                : activeLang === 'hi'
                  ? 'मैं इन सवालों के जवाब दे सकता हूँ:'
                  : 'I can answer these:'
            );
            setShowFallbackChips(true);
          } else if (ev.type === 'done') {
            setActiveTool(null);
            if (ev.outcome === 'fallback_suggestions') {
              setShowFallbackChips(true);
            }
          }
        }
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setAnswer(
        activeLang === 'mr'
          ? 'मी या प्रश्नांची उत्तरे देऊ शकतो:'
          : activeLang === 'hi'
            ? 'मैं इन सवालों के जवाब दे सकता हूँ:'
            : 'I can answer these:'
      );
      setShowFallbackChips(true);
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setActiveTool(null);
    }
  };

  const nonSettledCycles = (cycles ?? []).filter((c) => c.status !== 'settled');
  const ownerId = typeof farm?.owner_user_id === 'string' ? farm.owner_user_id : '';
  const farmerUserId = ownerId || currentUser?.id || '';

  const handleConfirmProposalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proposal) return;

    if (proposal.action === 'addExpense') {
      const amountPaise = toPaise(expAmountRs);
      if (!expCycleId || !expCategoryId || amountPaise <= 0) {
        notify.error(t('expensesPage.amountLabel'));
        return;
      }
      try {
        const res = await createExpense.mutateAsync({
          client_uuid: makeUuid(),
          cycle_id: expCycleId,
          category_id: expCategoryId,
          amount_paise: amountPaise,
          paid_by_user_id: currentUser?.role === 'partner' ? currentUser.id : farmerUserId,
          paid_from: 'cash',
          expense_date: expDate,
          description: expDesc.trim()
        });
        if (isPartnerPendingOutcome(res)) {
          notify.info(t('requests.submittedForApproval'));
        } else {
          notify.success(t('assistant.proposalSavedMsg'));
        }
        setProposal(null);
      } catch (err) {
        const msg =
          err && typeof err === 'object' && 'message' in err
            ? String((err as { message: unknown }).message)
            : t('plots.loadError');
        notify.error(msg);
      }
      return;
    }

    const ratePaise = toPaise(saleRateRs);
    if (!saleCycleId || saleQty <= 0 || ratePaise <= 0) {
      notify.error(t('salesPage.netSaleLabel'));
      return;
    }
    const chosenCycle = cycles?.find((c) => c.id === saleCycleId);
    try {
      const created = await createSale.mutateAsync({
        client_uuid: makeUuid(),
        cycle_id: saleCycleId,
        plot_id: chosenCycle?.plot_id ?? null,
        sale_date: saleDate,
        buyer_name: saleBuyer.trim(),
        buyer_type: 'trader',
        lot_no: '',
        grade: 'A',
        vehicle_no: '',
        quantity: saleQty,
        unit: saleUnit,
        rate_paise: ratePaise,
        deductions: [],
        received_by_user_id: farmerUserId
      });
      notify.success(t('assistant.proposalSavedMsg'));
      if (created.phi_warning) {
        notify.warning(
          t('salesPage.phiSaleWarningToast', {
            chemical: created.phi_warning.chemical_name,
            date: created.phi_warning.safe_harvest_date
          })
        );
      }
      setProposal(null);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: unknown }).message)
          : t('plots.loadError');
      notify.error(msg);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('assistant.headerTitle')}
      titleIcon={
        <span className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 inline-flex items-center justify-center shrink-0">
          <Bot className="w-5 h-5" aria-hidden="true" />
        </span>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            {t('assistant.suggestionsLabel')}
          </div>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((item, idx) => (
              <button
                key={idx}
                type="button"
                data-testid={`assistant-suggestion-${idx}`}
                disabled={streaming}
                onClick={() => void submitQuestion(item)}
                className="min-h-[44px] rounded-chip border border-sand-200 bg-sand-50 hover:bg-brand-50 hover:border-brand-500 px-3.5 py-2 text-left text-sm font-medium text-ink-900 transition-colors inline-flex items-center gap-2 disabled:opacity-50"
              >
                <MessageSquare className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
                <span>{item}</span>
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(question);
          }}
          className="space-y-3"
        >
          <div className="flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <Input
                data-testid="assistant-question-input"
                label={t('assistant.questionLabel')}
                placeholder={t('assistant.questionPlaceholder')}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                disabled={streaming}
              />
            </div>
            {streaming ? (
              <Button
                type="button"
                data-testid="assistant-stop-btn"
                variant="secondary"
                className="min-h-[44px] shrink-0"
                aria-label={t('assistant.stopBtn')}
                leftIcon={<Square className="w-4 h-4 fill-current" aria-hidden="true" />}
                onClick={handleStop}
              >
                {t('assistant.stopBtn')}
              </Button>
            ) : (
              <Button
                type="submit"
                data-testid="assistant-submit-btn"
                variant="primary"
                className="min-h-[44px] shrink-0"
                aria-label={t('assistant.submitBtn')}
                disabled={!question.trim()}
                leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
              >
                {t('assistant.submitBtn')}
              </Button>
            )}
          </div>
          <VoiceMicButton
            variant="inline"
            active={open}
            hint={t('voice.speakHintAssistant')}
            testId="assistant-voice-mic-btn"
            onTranscriptFinal={(transcript) => {
              const trimmed = transcript.trim();
              if (!trimmed) return;
              setQuestion(trimmed);
            }}
          />
        </form>

        {streaming ? (
          <div
            data-testid="assistant-spinner"
            role="status"
            className="flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2.5 text-sm text-brand-900"
          >
            <Loader2 className="w-4 h-4 animate-spin text-brand-700 shrink-0" aria-hidden="true" />
            <span>{activeTool ? t('assistant.checkingTool') : t('assistant.thinkingLabel')}</span>
          </div>
        ) : null}

        {errorMsg ? (
          <div
            data-testid="assistant-error"
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            {errorMsg}
          </div>
        ) : null}

        {answer ? (
          <div
            data-testid="assistant-answer-box"
            className="rounded-card border border-brand-200 bg-surface p-4 space-y-3"
          >
            <div className="space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-brand-700">
                {t('assistant.answerLabel')}
              </div>
              <p className="text-base text-ink-900 leading-relaxed">{answer}</p>
            </div>
            {showFallbackChips ? (
              <div
                data-testid="assistant-fallback-list"
                className="flex flex-wrap gap-2 pt-2 border-t border-sand-200"
              >
                {suggestions.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void submitQuestion(item)}
                    className="min-h-[44px] rounded-chip border border-sand-200 bg-sand-50 hover:bg-brand-50 hover:border-brand-500 px-3 py-1.5 text-left text-xs font-medium text-ink-900 transition-colors"
                  >
                    {item}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {proposal ? (
          <form
            data-testid="assistant-proposal-form"
            onSubmit={(e) => void handleConfirmProposalSubmit(e)}
            className="rounded-card border border-brand-600/40 bg-sand-50 p-4 space-y-3"
          >
            <div className="space-y-0.5">
              <div className="text-sm font-bold text-brand-900">
                {proposal.action === 'addExpense'
                  ? t('assistant.proposalExpenseTitle')
                  : t('assistant.proposalSaleTitle')}
              </div>
              <p className="text-xs text-ink-600">{t('assistant.proposalSubtitle')}</p>
            </div>

            {proposal.action === 'addExpense' ? (
              <div className="space-y-3">
                <Select
                  label={t('expensesPage.filterCycle')}
                  value={expCycleId}
                  onChange={(e) => setExpCycleId(e.target.value)}
                  options={nonSettledCycles.map((c) => ({
                    value: c.id,
                    label: `${c.crop_name}${c.plot_name ? ` • ${c.plot_name}` : ''}`
                  }))}
                />
                <Select
                  label={t('expensesPage.categoryLabel')}
                  value={expCategoryId}
                  onChange={(e) => setExpCategoryId(e.target.value)}
                  options={(categories ?? []).map((cat) => ({
                    value: cat.category_id,
                    label: pickLocalizedName(cat.names, i18n.language, cat.category_name)
                  }))}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={t('assistant.amountRupeesLabel')}
                    inputMode="numeric"
                    value={expAmountRs}
                    onChange={(e) => setExpAmountRs(e.target.value.replace(/[^0-9]/g, ''))}
                    required
                  />
                  <DateField
                    label={t('expensesPage.dateLabel')}
                    value={expDate}
                    onChange={setExpDate}
                  />
                </div>
                <Input
                  label={t('expensesPage.descriptionLabel')}
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <Select
                  label={t('salesPage.cycleLabel')}
                  value={saleCycleId}
                  onChange={(e) => setSaleCycleId(e.target.value)}
                  options={nonSettledCycles.map((c) => ({
                    value: c.id,
                    label: `${c.crop_name}${c.plot_name ? ` • ${c.plot_name}` : ''}`
                  }))}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label={t('salesPage.buyerName')}
                    value={saleBuyer}
                    onChange={(e) => setSaleBuyer(e.target.value)}
                  />
                  <DateField label={t('salesPage.saleDate')} value={saleDate} onChange={setSaleDate} />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <NumberInput
                    label={t('salesPage.quantity')}
                    min={0}
                    step="0.5"
                    value={saleQty}
                    onChange={(e) => setSaleQty(Number(e.target.value) || 0)}
                  />
                  <Select
                    label={t('salesPage.unit')}
                    value={saleUnit}
                    onChange={(e) =>
                      setSaleUnit(e.target.value as 'kg' | 'quintal' | 'tonne' | 'dozen')
                    }
                    options={[
                      { value: 'kg', label: 'kg' },
                      { value: 'quintal', label: 'quintal' },
                      { value: 'tonne', label: 'tonne' },
                      { value: 'dozen', label: 'dozen' }
                    ]}
                  />
                  <Input
                    label={t('salesPage.ratePerUnit')}
                    inputMode="numeric"
                    value={saleRateRs}
                    onChange={(e) => setSaleRateRs(e.target.value.replace(/[^0-9]/g, ''))}
                    required
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setProposal(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                data-testid="assistant-proposal-confirm-btn"
                variant="primary"
                size="sm"
                loading={createExpense.isPending || createSale.isPending}
                leftIcon={<Check className="w-4 h-4" aria-hidden="true" />}
              >
                {t('assistant.proposalConfirmBtn')}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </Sheet>
  );
}
