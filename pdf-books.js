/* Personal PDF books for My Arabic Journey.
   PDFs stay in this browser's IndexedDB. They are never uploaded to GitHub. */
(() => {
  'use strict';

  const DB_NAME = 'arabicJourneyPdfLibrary';
  const STORE = 'pdfs';
  const PDFJS_VERSION = '3.11.174';
  const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + PDFJS_VERSION + '/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + PDFJS_VERSION + '/pdf.worker.min.js';
  const MAX_FILE_SIZE = 150 * 1024 * 1024;
  let dbPromise;
  let pdfRecords = [];
  let pdfJsPromise;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('This browser does not support local PDF storage.'));
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open PDF storage.'));
      request.onblocked = () => reject(new Error('PDF storage is blocked by another browser tab.'));
    });
    return dbPromise;
  }

  async function storeRequest(mode, operation, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const store = transaction.objectStore(STORE);
      const request = operation === 'getAll' ? store.getAll()
        : operation === 'get' ? store.get(value)
        : operation === 'delete' ? store.delete(value)
        : store.put(value);
      let result;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error || new Error('PDF storage request failed.'));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || new Error('PDF storage transaction failed.'));
      transaction.onabort = () => reject(transaction.error || new Error('PDF storage transaction was aborted.'));
    });
  }

  function formatSize(bytes) {
    if (!bytes) return '0 MB';
    return bytes >= 1024 * 1024
      ? (bytes / (1024 * 1024)).toFixed(1) + ' MB'
      : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  function makeShelfCard(className, title, subtitle, icon) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = className;
    card.dataset.pdfCustomCard = '1';
    const iconEl = document.createElement('span');
    iconEl.className = 'bk-ar ar pdf-card-icon';
    iconEl.textContent = icon;
    const titleEl = document.createElement('span');
    titleEl.className = 'bk-en';
    titleEl.textContent = title;
    const subEl = document.createElement('span');
    subEl.className = 'bk-n';
    subEl.textContent = subtitle;
    card.append(iconEl, titleEl, subEl);
    return card;
  }

  function renderShelf(force) {
    const app = document.getElementById('app');
    if (!app) return;
    const heading = app.querySelector('.pagehead .otag');
    const shelf = app.querySelector('.shelf');
    if (!heading || heading.textContent.trim() !== 'My books' || !shelf) return;
    if (shelf.dataset.pdfEnhanced === '1' && !force) return;
    shelf.querySelectorAll('[data-pdf-custom-card="1"]').forEach(el => el.remove());
    shelf.dataset.pdfEnhanced = '1';

    pdfRecords.forEach(record => {
      const card = makeShelfCard(
        'bookc grain pdf-library-card',
        record.title || record.name || 'PDF book',
        'PDF · ' + formatSize(record.size) + ' · saved on this device',
        'PDF'
      );
      card.title = 'Open ' + (record.title || record.name || 'PDF book');
      card.addEventListener('click', () => openPdfReader(record.id));
      shelf.appendChild(card);
    });

    const addCard = makeShelfCard(
      'bookc add pdf-add-card',
      'Add a PDF',
      'Read a PDF in your personal library',
      '+'
    );
    addCard.addEventListener('click', choosePdfFile);
    shelf.appendChild(addCard);
  }

  function watchShelf() {
    const app = document.getElementById('app');
    if (!app || app.dataset.pdfObserver === '1') return;
    app.dataset.pdfObserver = '1';
    const observer = new MutationObserver(() => renderShelf(false));
    observer.observe(app, { childList: true, subtree: true });
    renderShelf(false);
  }

  function choosePdfFile() {
    let input = document.getElementById('pdf-library-file-input');
    if (!input) {
      input = document.createElement('input');
      input.id = 'pdf-library-file-input';
      input.type = 'file';
      input.accept = 'application/pdf,.pdf';
      input.hidden = true;
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (file) await addPdfFile(file);
      });
      document.body.appendChild(input);
    }
    input.click();
  }

  async function addPdfFile(file) {
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      notify('Please choose a PDF file.');
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      notify('This PDF is larger than the 150 MB local limit.');
      return;
    }
    try {
      const record = {
        id: 'pdf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
        name: file.name,
        title: file.name.replace(/\.pdf$/i, ''),
        size: file.size,
        addedAt: Date.now(),
        blob: file
      };
      await storeRequest('readwrite', 'put', record);
      await refreshPdfRecords();
      renderShelf(true);
      notify('PDF added to My books. It is stored only in this browser.');
    } catch (error) {
      console.error('Could not save PDF:', error);
      notify(error && error.name === 'QuotaExceededError'
        ? 'There is not enough browser storage space for this PDF.'
        : 'Could not save this PDF in browser storage.');
    }
  }

  async function refreshPdfRecords() {
    try {
      pdfRecords = (await storeRequest('readonly', 'getAll')) || [];
      pdfRecords.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    } catch (error) {
      console.error('Could not read PDF library:', error);
      pdfRecords = [];
    }
  }

  function notify(message) {
    if (typeof window.toast === 'function') window.toast(message);
    else console.info(message);
  }

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-pdfjs-library="1"]');
      const script = existing || document.createElement('script');
      script.src = PDFJS_URL;
      script.async = true;
      script.dataset.pdfjsLibrary = '1';
      script.onload = () => window.pdfjsLib
        ? resolve(window.pdfjsLib)
        : reject(new Error('PDF.js loaded but its library was not found.'));
      script.onerror = () => reject(new Error('Could not load the PDF viewing library.'));
      if (!existing) document.head.appendChild(script);
    });
    return pdfJsPromise;
  }

  function createButton(label, className) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className || 'ghost';
    button.textContent = label;
    return button;
  }

  async function openPdfReader(id) {
    let record;
    try {
      record = await storeRequest('readonly', 'get', id);
    } catch (error) {
      notify('Could not open this saved PDF.');
      return;
    }
    if (!record || !record.blob) {
      notify('This PDF could not be found in browser storage.');
      await refreshPdfRecords();
      renderShelf(true);
      return;
    }

    const previous = document.getElementById('pdf-reader-overlay');
    if (previous) previous.remove();
    const overlay = document.createElement('div');
    overlay.id = 'pdf-reader-overlay';
    overlay.className = 'pdf-reader-overlay';
    const dialog = document.createElement('section');
    dialog.className = 'pdf-reader-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', record.title || 'PDF reader');

    const header = document.createElement('header');
    header.className = 'pdf-reader-header';
    const heading = document.createElement('div');
    heading.className = 'pdf-reader-heading';
    heading.textContent = record.title || record.name || 'PDF book';
    const download = createButton('Download', 'ghost');
    const remove = createButton('Remove', 'ghost pdf-remove-button');
    const close = createButton('Close', 'ghost');
    header.append(heading, download, remove, close);

    const toolbar = document.createElement('div');
    toolbar.className = 'pdf-reader-toolbar';
    const previousPage = createButton('‹ Previous', 'ghost');
    const pageLabel = document.createElement('label');
    pageLabel.textContent = 'Page ';
    const pageInput = document.createElement('input');
    pageInput.type = 'number';
    pageInput.min = '1';
    pageInput.value = '1';
    pageInput.className = 'pdf-page-input';
    pageInput.setAttribute('aria-label', 'Page number');
    const pageTotal = document.createElement('span');
    pageTotal.textContent = 'of …';
    pageLabel.append(pageInput, pageTotal);
    const nextPage = createButton('Next ›', 'cta');
    const zoomOut = createButton('−', 'ghost pdf-zoom-button');
    const zoomIn = createButton('+', 'ghost pdf-zoom-button');
    toolbar.append(previousPage, pageLabel, nextPage, zoomOut, zoomIn);

    const status = document.createElement('div');
    status.className = 'pdf-reader-status';
    status.textContent = 'Loading PDF viewer…';
    const pageArea = document.createElement('div');
    pageArea.className = 'pdf-reader-page-area';
    pageArea.tabIndex = 0;
    dialog.append(header, toolbar, status, pageArea);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    let pdfDocument = null;
    let renderTask = null;
    let blobUrl = null;
    let currentPage = 1;
    let zoom = 1.15;
    let closed = false;

    const updateControls = () => {
      previousPage.disabled = !pdfDocument || currentPage <= 1;
      nextPage.disabled = !pdfDocument || currentPage >= pdfDocument.numPages;
      pageInput.max = pdfDocument ? String(pdfDocument.numPages) : '1';
      pageInput.value = String(currentPage);
      pageTotal.textContent = 'of ' + (pdfDocument ? pdfDocument.numPages : '…');
    };

    const closeReader = async () => {
      if (closed) return;
      closed = true;
      if (renderTask) {
        try { renderTask.cancel(); } catch (_) {}
      }
      if (pdfDocument) {
        try { await pdfDocument.destroy(); } catch (_) {}
      }
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      overlay.remove();
      document.removeEventListener('keydown', onKeyDown);
    };

    const renderPage = async () => {
      if (!pdfDocument || closed) return;
      if (renderTask) {
        try { renderTask.cancel(); } catch (_) {}
        renderTask = null;
      }
      status.textContent = 'Loading page ' + currentPage + ' of ' + pdfDocument.numPages + '…';
      pageArea.replaceChildren();
      try {
        const page = await pdfDocument.getPage(currentPage);
        if (closed) return;
        const natural = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(280, pageArea.clientWidth - 30);
        const scale = Math.min(zoom, availableWidth / natural.width);
        const viewport = page.getViewport({ scale });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { alpha: false });
        canvas.width = Math.ceil(viewport.width * ratio);
        canvas.height = Math.ceil(viewport.height * ratio);
        canvas.style.width = viewport.width + 'px';
        canvas.style.height = viewport.height + 'px';
        canvas.style.maxWidth = '100%';
        canvas.style.display = 'block';
        canvas.style.margin = '0 auto';
        pageArea.appendChild(canvas);
        renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0]
        });
        await renderTask.promise;
        if (!closed) status.textContent = (record.title || record.name) +
          ' · Page ' + currentPage + ' of ' + pdfDocument.numPages +
          ' · Stored only in this browser';
      } catch (error) {
        if (error && error.name === 'RenderingCancelledException') return;
        console.error('PDF page render failed:', error);
        status.textContent = 'Could not render this page. Try changing the page or zoom.';
      }
    };

    const goToPage = async page => {
      if (!pdfDocument) return;
      currentPage = Math.max(1, Math.min(pdfDocument.numPages, Number(page) || 1));
      updateControls();
      await renderPage();
    };

    const onKeyDown = event => {
      if (closed || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
      if (event.key === 'ArrowLeft' || event.key === 'PageDown') {
        event.preventDefault();
        goToPage(currentPage + 1);
      } else if (event.key === 'ArrowRight' || event.key === 'PageUp') {
        event.preventDefault();
        goToPage(currentPage - 1);
      } else if (event.key === 'Escape') {
        closeReader();
      }
    };

    close.addEventListener('click', closeReader);
    overlay.addEventListener('click', event => {
      if (event.target === overlay) closeReader();
    });
    download.addEventListener('click', () => {
      const url = URL.createObjectURL(record.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = record.name || 'book.pdf';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
    remove.addEventListener('click', async () => {
      if (!window.confirm('Remove this PDF from this browser’s My books library?')) return;
      try {
        await storeRequest('readwrite', 'delete', record.id);
        await closeReader();
        await refreshPdfRecords();
        renderShelf(true);
        notify('PDF removed from this browser.');
      } catch (error) {
        notify('Could not remove this PDF.');
      }
    });
    previousPage.addEventListener('click', () => goToPage(currentPage - 1));
    nextPage.addEventListener('click', () => goToPage(currentPage + 1));
    pageInput.addEventListener('change', () => goToPage(pageInput.value));
    pageInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') goToPage(pageInput.value);
    });
    zoomOut.addEventListener('click', () => {
      zoom = Math.max(0.65, zoom - 0.15);
      renderPage();
    });
    zoomIn.addEventListener('click', () => {
      zoom = Math.min(2.2, zoom + 0.15);
      renderPage();
    });

    document.addEventListener('keydown', onKeyDown);
    updateControls();
    try {
      const pdfjs = await loadPdfJs();
      if (closed) return;
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      blobUrl = URL.createObjectURL(record.blob);
      const loadingTask = pdfjs.getDocument({ url: blobUrl });
      pdfDocument = await loadingTask.promise;
      if (closed) {
        try { await pdfDocument.destroy(); } catch (_) {}
        return;
      }
      updateControls();
      status.textContent = pdfDocument.numPages + ' pages · Opening page 1…';
      await renderPage();
    } catch (error) {
      console.error('PDF opening failed:', error);
      status.textContent = 'Could not open this PDF. Check that it is valid, unencrypted, and that the viewer library can load.';
      updateControls();
    }
  }

  function installStyles() {
    if (document.getElementById('pdf-reader-styles')) return;
    const style = document.createElement('style');
    style.id = 'pdf-reader-styles';
    style.textContent = [
      '.pdf-card-icon{font-size:28px!important;text-align:left!important}',
      '.pdf-library-card{background:linear-gradient(155deg,#293a50,#172335)!important;color:#f4f6fa!important}',
      '.pdf-add-card{border:2px dashed var(--line)!important}',
      '.pdf-reader-overlay{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.76);display:flex;align-items:center;justify-content:center;padding:2vh 2vw}',
      '.pdf-reader-dialog{width:min(1120px,96vw);height:min(94vh,1000px);display:flex;flex-direction:column;gap:10px;padding:14px;background:var(--card,#fff);color:var(--ink,#222);border:1px solid var(--line,#ddd);border-radius:18px;box-shadow:0 20px 70px rgba(0,0,0,.35);overflow:hidden}',
      '.pdf-reader-header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.pdf-reader-heading{flex:1;min-width:160px;font-weight:800;overflow-wrap:anywhere}',
      '.pdf-reader-toolbar{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}',
      '.pdf-reader-toolbar label{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--muted,#666)}',
      '.pdf-page-input{width:66px;padding:7px;border:1px solid var(--line,#ccc);border-radius:8px;background:var(--bg,#fff);color:var(--ink,#222);font:inherit}',
      '.pdf-zoom-button{min-width:38px}',
      '.pdf-reader-status{font-size:12px;color:var(--muted,#666);text-align:center;min-height:18px}',
      '.pdf-reader-page-area{flex:1;min-height:0;overflow:auto;background:#777;border-radius:12px;padding:14px}',
      '.pdf-reader-page-area canvas{background:white;box-shadow:0 2px 10px rgba(0,0,0,.25)}',
      '.pdf-remove-button{color:#b33!important}',
      '@media(max-width:600px){.pdf-reader-overlay{padding:0}.pdf-reader-dialog{width:100vw;height:100dvh;max-height:100dvh;border-radius:0;padding:10px}.pdf-reader-header{gap:5px}.pdf-reader-header button{padding:7px 9px}.pdf-reader-toolbar{gap:5px}.pdf-reader-page-area{padding:6px}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  async function init() {
    installStyles();
    await refreshPdfRecords();
    watchShelf();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
