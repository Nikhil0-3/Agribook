/**
 * Renders HTML into an invisible in-page iframe and invokes browser print on it.
 * Used whenever window.open is blocked (e.g. Safari/mobile) or unavailable.
 */
export function printHtmlInIframe(html: string): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0';
    iframe.style.border = '0';
    iframe.style.pointerEvents = 'none';

    let cleaned = false;
    let printed = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      window.setTimeout(() => {
        iframe.remove();
      }, 1500);
      resolve();
    };

    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        return;
      }
      try {
        win.addEventListener('afterprint', cleanup, { once: true });
      } catch {
        // Ignore cross-origin or restricted event binding
      }
      win.focus();
      win.print();
      window.setTimeout(cleanup, 2500);
    };

    iframe.onload = triggerPrint;
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      window.setTimeout(triggerPrint, 300);
    } else {
      iframe.srcdoc = html;
      window.setTimeout(triggerPrint, 500);
    }
  });
}

/**
 * Opens the target window SYNCHRONOUSLY inside the user's click handler before any await,
 * fetches the HTML, then writes it into the open window and triggers print.
 * Falls back cleanly to an in-page iframe if window.open is blocked.
 */
export async function openAndPrintAsyncHtml(
  fetchHtml: () => Promise<string>,
  options: { loadingMessage?: string } = {}
): Promise<'window' | 'iframe'> {
  const loadingMsg = options.loadingMessage ?? 'Preparing print view...';
  // Synchronous open inside the click handler gesture before any await
  const printWin = window.open('', '_blank');

  if (printWin) {
    try {
      printWin.document.open();
      printWin.document.write(
        `<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:24px;color:#10201A;"><p>${loadingMsg}</p></body></html>`
      );
      printWin.document.close();
    } catch {
      // Continue and attempt full write after fetch
    }
  }

  let html: string;
  try {
    html = await fetchHtml();
  } catch (err) {
    if (printWin && !printWin.closed) {
      printWin.close();
    }
    throw err;
  }

  if (printWin && !printWin.closed) {
    try {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      window.setTimeout(() => {
        try {
          if (!printWin.closed) {
            printWin.print();
          }
        } catch {
          // User still has the Print button rendered in the opened document
        }
      }, 250);
      return 'window';
    } catch {
      try {
        printWin.close();
      } catch {
        // ignore close failure
      }
    }
  }

  await printHtmlInIframe(html);
  return 'iframe';
}

/**
 * Opens an external URL asynchronously while reserving the window synchronously
 * inside the user click handler before awaiting share-link creation.
 */
export async function openAsyncUrl(
  resolveUrl: () => Promise<string>,
  options: { loadingMessage?: string } = {}
): Promise<void> {
  const loadingMsg = options.loadingMessage ?? 'Opening...';
  const popup = window.open('', '_blank');
  if (popup) {
    try {
      popup.document.open();
      popup.document.write(
        `<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:24px;color:#10201A;"><p>${loadingMsg}</p></body></html>`
      );
      popup.document.close();
    } catch {
      // ignore
    }
  }

  let url: string;
  try {
    url = await resolveUrl();
  } catch (err) {
    if (popup && !popup.closed) {
      popup.close();
    }
    throw err;
  }

  if (popup && !popup.closed) {
    popup.opener = null;
    popup.location.href = url;
    return;
  }

  window.location.assign(url);
}
