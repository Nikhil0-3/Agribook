import React, { useEffect, useState } from 'react';
import { Copy, Download, ExternalLink, FileText, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  buildPdfLabelsDict,
  buildWhatsappShareHref,
  fetchReportPdfBlob,
  requestReportShareLink
} from '../../api/reports';
import { Button, Modal, notify } from '../ui';

export interface ReportPreviewTarget {
  type: 'cycle' | 'partner' | 'worker' | 'receivables';
  entityId?: string;
  pdfPath: string;
  filename: string;
  title: string;
  shareHeadline: string;
  from?: string;
  to?: string;
}

export interface ReportPreviewModalProps {
  open: boolean;
  target: ReportPreviewTarget | null;
  onClose: () => void;
}

export function ReportPreviewModal({ open, target, onClose }: ReportPreviewModalProps) {
  const { t, i18n } = useTranslation();
  const lang: 'en' | 'mr' = i18n.language === 'mr' ? 'mr' : 'en';

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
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
      setShareUrl('');
      setErrorMsg('');
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    const load = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const blob = await fetchReportPdfBlob(target.pdfPath, {
          lang,
          from: target.from,
          to: target.to,
          labels: buildPdfLabelsDict(t)
        });
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setPdfBlob(blob);
        setBlobUrl(createdUrl);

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
  }, [open, target, lang, t]);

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

  const ensureShareMessage = async (): Promise<string> => {
    if (!target) return '';
    let link = shareUrl;
    if (!link) {
      setSharing(true);
      try {
        link = await requestReportShareLink({
          type: target.type,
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
    return t('reportsPage.whatsappMessageTemplate', {
      title: target.shareHeadline,
      link
    });
  };

  const handleWhatsappShare = async () => {
    try {
      const msg = await ensureShareMessage();
      window.open(buildWhatsappShareHref(msg), '_blank', 'noopener,noreferrer');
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
        <div className="rounded-card border border-sand-200 bg-sand-50 overflow-hidden min-h-[420px] flex items-center justify-center">
          {loading ? (
            <div className="p-8 text-center space-y-2 text-ink-500">
              <FileText className="w-8 h-8 mx-auto animate-pulse text-brand-700" aria-hidden="true" />
              <p className="text-sm">{t('reportsPage.generatingPreview')}</p>
            </div>
          ) : errorMsg ? (
            <div className="p-8 text-center space-y-2 text-red-600 text-sm">{errorMsg}</div>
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
            <Button
              variant="primary"
              onClick={handleDownload}
              disabled={!pdfBlob || loading}
              leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
            >
              {t('reportsPage.downloadPdfBtn')}
            </Button>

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
