import React, { useEffect, useRef, useState } from 'react';
import { Copy, Download, ExternalLink, FileText, Printer, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  buildPdfLabelsDict,
  buildWhatsappShareHref,
  fetchReportPdfBlob,
  fetchReportPrintHtml,
  requestReportShareLink,
  toPrintHtmlPath
} from '../../api/reports';
import { getActiveLanguage, type AppLocale } from '../../lib/format';
import { openAndPrintAsyncHtml, openAsyncUrl, printHtmlInIframe } from '../../lib/printHtml';
import { Button, Modal, notify } from '../ui';

export interface ReportPreviewTarget {
  type:
    | 'cycle'
    | 'partner'
    | 'worker'
    | 'receivables'
    | 'bank-income'
    | 'insurance-claim'
    | 'season-comparison'
    | 'bulk-cycles';
  entityId?: string;
  pdfPath: string;
  filename: string;
  title: string;
  shareHeadline: string;
  from?: string;
  to?: string;
  supportsLocalizedPdf?: boolean;
  extraParams?: Record<string, string | undefined>;
}

export interface ReportPreviewModalProps {
  open: boolean;
  target: ReportPreviewTarget | null;
  onClose: () => void;
}

export function ReportPreviewModal({ open, target, onClose }: ReportPreviewModalProps) {
  const { t, i18n } = useTranslation();
  const lang: AppLocale = getActiveLanguage(i18n.language);
  const isPrintOnly = (lang === 'mr' || lang === 'hi') && !target?.supportsLocalizedPdf;

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [printHtml, setPrintHtml] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [shareUrl, setShareUrl] = useState<string>('');
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (!open || !target) {
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPdfBlob(null);
      setPrintHtml('');
      setShareUrl('');
      setErrorMsg('');
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    const load = async () => {
      setLoading(true);
      setErrorMsg('');
      setPdfBlob(null);
      setPrintHtml('');
      try {
        if (isPrintOnly) {
          const html = await fetchReportPrintHtml(toPrintHtmlPath(target.pdfPath), {
            lang,
            from: target.from,
            to: target.to,
            extraParams: target.extraParams,
            labels: buildPdfLabelsDict(t)
          });
          if (cancelled) return;
          const htmlBlob = new Blob([html], { type: 'text/html;charset=utf-8' });
          createdUrl = URL.createObjectURL(htmlBlob);
          setPrintHtml(html);
          setBlobUrl(createdUrl);
        } else {
          const blob = await fetchReportPdfBlob(target.pdfPath, {
            lang,
            from: target.from,
            to: target.to,
            extraParams: target.extraParams,
            labels: buildPdfLabelsDict(t)
          });
          if (cancelled) return;
          createdUrl = URL.createObjectURL(blob);
          setPdfBlob(blob);
          setBlobUrl(createdUrl);
        }

        if (
          target.type === 'cycle' ||
          target.type === 'partner' ||
          target.type === 'worker' ||
          target.type === 'receivables'
        ) {
          try {
            const link = await requestReportShareLink({
              type: target.type,
              entity_id: target.entityId,
              lang,
              from: target.from,
              to: target.to
            });
            if (!cancelled) setShareUrl(link);
          } catch {
            // Share link is optional; user can still preview and download
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : t('plots.loadError'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [open, target, lang, isPrintOnly, t]);

  const handleDownload = () => {
    if (!pdfBlob || !target) return;
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = target.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify.success(t('reportsPage.downloadedMsg'));
  };

  const handlePrintHtml = () => {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
      return;
    }
    if (printHtml) {
      void printHtmlInIframe(printHtml);
      return;
    }
    if (target) {
      void openAndPrintAsyncHtml(
        () =>
          fetchReportPrintHtml(toPrintHtmlPath(target.pdfPath), {
            lang: 'mr',
            from: target.from,
            to: target.to,
            extraParams: target.extraParams,
            labels: buildPdfLabelsDict(t)
          }),
        { loadingMessage: t('reportsPage.generatingPreview') }
      );
    }
  };

  const supportsSignedShare =
    target?.type === 'cycle' ||
    target?.type === 'partner' ||
    target?.type === 'worker' ||
    target?.type === 'receivables';

  const ensureShareMessage = async (): Promise<string> => {
    if (!target) return '';
    let link = shareUrl;
    if (!link && supportsSignedShare) {
      setSharing(true);
      try {
        link = await requestReportShareLink({
          type: target.type as 'cycle' | 'partner' | 'worker' | 'receivables',
          entity_id: target.entityId,
          lang,
          from: target.from,
          to: target.to
        });
        setShareUrl(link);
      } finally {
        setSharing(false);
      }
    }
    if (!link) {
      link = typeof window !== 'undefined' ? window.location.href : '';
    }
    return t('reportsPage.whatsappMessageTemplate', {
      title: target.shareHeadline,
      link
    });
  };

  const handleWhatsappShare = async () => {
    try {
      await openAsyncUrl(async () => {
        const msg = await ensureShareMessage();
        return buildWhatsappShareHref(msg);
      });
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const handleCopyMessage = async () => {
    try {
      const msg = await ensureShareMessage();
      await navigator.clipboard.writeText(msg);
      notify.success(t('reportsPage.copiedMsg'));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={target?.title ?? t('reportsPage.previewModalTitle')}
      size="lg"
    >
      <div className="space-y-4">
        {isPrintOnly && !loading && !errorMsg && printHtml ? (
          <div className="rounded-card border border-brand-600/20 bg-brand-50/70 px-3 py-2 text-caption text-ink-700">
            {t('reportsPage.marathiPrintBanner')}
          </div>
        ) : null}

        <div className="rounded-card border border-sand-200 bg-sand-50 overflow-hidden min-h-[420px] flex items-center justify-center">
          {loading ? (
            <div className="p-8 text-center space-y-2 text-ink-500">
              <FileText className="w-8 h-8 mx-auto animate-pulse text-brand-700" aria-hidden="true" />
              <p className="text-sm">{t('reportsPage.generatingPreview')}</p>
            </div>
          ) : errorMsg ? (
            <div className="p-8 text-center space-y-2 text-red-600 text-sm">{errorMsg}</div>
          ) : isPrintOnly && printHtml ? (
            <iframe
              ref={iframeRef}
              title={target?.title ?? 'Print View'}
              srcDoc={printHtml}
              className="w-full h-[460px] bg-surface"
            />
          ) : blobUrl ? (
            <iframe
              title={target?.title ?? 'Report PDF'}
              src={blobUrl}
              className="w-full h-[460px] bg-surface"
            />
          ) : null}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-sand-200">
          <div className="flex items-center gap-2 flex-wrap">
            {isPrintOnly ? (
              <Button
                variant="primary"
                onClick={handlePrintHtml}
                disabled={!printHtml || loading}
                leftIcon={<Printer className="w-4 h-4" aria-hidden="true" />}
              >
                {t('statement.printBtn')}
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={handleDownload}
                disabled={!pdfBlob || loading}
                leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
              >
                {t('reportsPage.downloadPdfBtn')}
              </Button>
            )}

            {blobUrl ? (
              <a
                href={blobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 text-sm font-medium text-brand-700 hover:underline"
              >
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                <span>{t('reportsPage.openInTabBtn')}</span>
              </a>
            ) : null}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="secondary"
              loading={sharing}
              onClick={() => void handleWhatsappShare()}
              leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
            >
              {t('reportsPage.shareWhatsappBtn')}
            </Button>

            <Button
              variant="ghost"
              loading={sharing}
              onClick={() => void handleCopyMessage()}
              leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
            >
              {t('reportsPage.copyMessageBtn')}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
