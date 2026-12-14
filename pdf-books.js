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

  
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (window.__arabicPdfTesseractPromise) return window.__arabicPdfTesseractPromise;
    window.__arabicPdfTesseractPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      script.async = true;
      script.onload = () => window.Tesseract
        ? resolve(window.Tesseract)
        : reject(new Error('Arabic OCR library loaded without its API.'));
      script.onerror = () => reject(new Error('Could not load the Arabic OCR library.'));
      document.head.appendChild(script);
    }).catch(error => {
      window.__arabicPdfTesseractPromise = null;
      throw error;
    });
    return window.__arabicPdfTesseractPromise;
  }

  let arabicOcrWorkerPromise = null;
  let activeOcrProgressHandler = null;

  async function getArabicOcrWorker() {
    const Tesseract = await loadTesseract();
    if (!arabicOcrWorkerPromise) {
      arabicOcrWorkerPromise = Tesseract.createWorker('ara', 1, {
        workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
        langPath: 'https://tessdata.projectnaptha.com/4.0.0',
        corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
        logger: message => {
          if (activeOcrProgressHandler) activeOcrProgressHandler(message);
        }
      }).catch(error => {
        arabicOcrWorkerPromise = null;
        throw error;
      });
    }
    return arabicOcrWorkerPromise;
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
    button.className = 'pdf-ui-button ' + (className || 'pdf-ui-secondary');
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

    const header = document.createElement('div');
    header.className = 'pdf-reader-header';
    const heading = document.createElement('div');
    heading.className = 'pdf-reader-heading';
    heading.textContent = record.title || record.name || 'PDF book';
    const download = createButton('Download', 'pdf-ui-secondary');
    const remove = createButton('Remove', 'pdf-ui-danger');
    const close = createButton('Close', 'pdf-ui-secondary');
    header.append(heading, download, remove, close);

    const toolbar = document.createElement('div');
    toolbar.className = 'pdf-reader-toolbar';
    const previousPage = createButton('‹ Previous', 'pdf-ui-secondary');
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
    const nextPage = createButton('Next ›', 'pdf-ui-primary');
    const zoomOut = createButton('−', 'pdf-ui-secondary');
    const zoomIn = createButton('+', 'pdf-ui-secondary');
    const wordLookupButton = createButton('Enable word translations', 'pdf-ui-accent');
    wordLookupButton.setAttribute('aria-pressed', 'false');
    toolbar.append(previousPage, pageLabel, nextPage, zoomOut, zoomIn, wordLookupButton);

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
    let zoom = 1;
    let closed = false;
    let currentCanvas = null;
    let currentWrapper = null;
    let ocrEnabled = false;
    let ocrSequence = 0;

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
      activeOcrProgressHandler = null;
    };

    function wordsFromOcrData(data) {
      const found = [];
      const walkBlocks = blocks => (blocks || []).forEach(block => {
        (block.paragraphs || []).forEach(paragraph => {
          (paragraph.lines || []).forEach(line => {
            (line.words || []).forEach(word => found.push(word));
          });
        });
      });
      walkBlocks(data && data.blocks);
      if (!found.length && data && Array.isArray(data.words)) found.push(...data.words);
      return found;
    }

    async function runOcrForCurrentPage() {
      if (!ocrEnabled || !currentCanvas || !currentWrapper || closed) return;
      const runId = ocrSequence;
      const pageNumber = currentPage;
      const canvas = currentCanvas;
      const wrapper = currentWrapper;
      const pixelRatio = canvas.width / Math.max(1, parseFloat(canvas.style.width) || canvas.width);
      status.textContent = 'Preparing Arabic word recognition…';
      activeOcrProgressHandler = message => {
        if (closed || runId !== ocrSequence || pageNumber !== currentPage) return;
        if (message.status === 'recognizing text') {
          status.textContent = 'Recognising Arabic words: ' + Math.round((message.progress || 0) * 100) + '%…';
        } else if (message.status) {
          status.textContent = message.status + '…';
        }
      };

      try {
        const worker = await getArabicOcrWorker();
        if (closed || runId !== ocrSequence || pageNumber !== currentPage) return;
        const result = await worker.recognize(canvas, {}, { blocks: true });
        if (closed || runId !== ocrSequence || pageNumber !== currentPage || !wrapper.isConnected) return;

        const layer = document.createElement('div');
        layer.className = 'pdf-ocr-layer';
        const words = wordsFromOcrData(result.data);
        let added = 0;
        words.forEach(word => {
          const text = String(word.text || '').trim();
          const box = word.bbox;
          if (!/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text) || !box) return;
          const left = Math.max(0, box.x0 / pixelRatio);
          const top = Math.max(0, box.y0 / pixelRatio);
          const width = Math.max(5, (box.x1 - box.x0) / pixelRatio);
          const height = Math.max(8, (box.y1 - box.y0) / pixelRatio);
          const span = document.createElement('span');
          span.className = 'tw pdf-ocr-word';
          span.textContent = text;
          span.dir = 'rtl';
          span.title = 'Tap to look up this word';
          span.setAttribute('aria-label', 'Look up ' + text);
          span.style.left = left + 'px';
          span.style.top = top + 'px';
          span.style.width = width + 'px';
          span.style.height = height + 'px';
          layer.appendChild(span);
          added++;
        });

        if (added) {
          wrapper.appendChild(layer);
          status.textContent = 'Word lookup ready — tap an Arabic word. OCR may occasionally misread text.';
        } else {
          status.textContent = 'No Arabic words were recognised on this page. Try zooming in and running OCR again.';
        }
      } catch (error) {
        console.error('Arabic OCR failed:', error);
        status.textContent = 'Arabic OCR could not start. Check your connection and try again.';
      } finally {
        if (runId === ocrSequence) activeOcrProgressHandler = null;
      }
    }

    const renderPage = async () => {
      if (!pdfDocument || closed) return;
      ocrSequence++;
      if (renderTask) {
        try { renderTask.cancel(); } catch (_) {}
        renderTask = null;
      }
      status.textContent = 'Loading page ' + currentPage + ' of ' + pdfDocument.numPages + '…';
      pageArea.replaceChildren();
      currentCanvas = null;
      currentWrapper = null;
      try {
        const page = await pdfDocument.getPage(currentPage);
        if (closed) return;
        const natural = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(280, pageArea.clientWidth - 30);
        const scale = (availableWidth / natural.width) * zoom;
        const viewport = page.getViewport({ scale });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { alpha: false });
        canvas.width = Math.ceil(viewport.width * ratio);
        canvas.height = Math.ceil(viewport.height * ratio);
        canvas.style.width = viewport.width + 'px';
        canvas.style.height = viewport.height + 'px';
        canvas.style.maxWidth = 'none';
        canvas.style.display = 'block';
        canvas.style.margin = '0 auto';

        const wrapper = document.createElement('div');
        wrapper.className = 'pdf-page-wrapper';
        wrapper.style.width = viewport.width + 'px';
        wrapper.style.height = viewport.height + 'px';
        wrapper.appendChild(canvas);
        pageArea.appendChild(wrapper);
        currentCanvas = canvas;
        currentWrapper = wrapper;

        renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0]
        });
        await renderTask.promise;
        if (!closed) {
          status.textContent = (record.title || record.name) +
            ' · Page ' + currentPage + ' of ' + pdfDocument.numPages +
            ' · Stored only in this browser';
          if (ocrEnabled) runOcrForCurrentPage();
        }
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

    wordLookupButton.addEventListener('click', () => {
      ocrEnabled = !ocrEnabled;
      wordLookupButton.setAttribute('aria-pressed', String(ocrEnabled));
      wordLookupButton.textContent = ocrEnabled ? 'Word translations: On' : 'Enable word translations';
      wordLookupButton.classList.toggle('pdf-ui-accent-active', ocrEnabled);
      if (ocrEnabled) {
        runOcrForCurrentPage();
      } else {
        ocrSequence++;
        activeOcrProgressHandler = null;
        if (currentWrapper) currentWrapper.querySelector('.pdf-ocr-layer')?.remove();
        status.textContent = (record.title || record.name) +
          ' · Page ' + currentPage + ' of ' + (pdfDocument ? pdfDocument.numPages : '…');
      }
    });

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
      '#pdf-reader-overlay{position:fixed!important;inset:0!important;z-index:10000!important;display:flex!important;align-items:center!important;justify-content:center!important;padding:2vh 2vw!important;margin:0!important;background:rgba(0,0,0,.76)!important;box-sizing:border-box!important}',
      '#pdf-reader-overlay *{box-sizing:border-box}',
      '#pdf-reader-overlay .pdf-reader-dialog{position:relative!important;width:min(1120px,96vw)!important;max-width:1120px!important;height:min(94vh,1000px)!important;max-height:94vh!important;min-height:0!important;margin:0 auto!important;padding:16px!important;display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:10px!important;overflow:hidden!important;background:var(--card,#fff)!important;color:var(--ink,#222)!important;border:1px solid var(--line,#ddd)!important;border-radius:18px!important;box-shadow:0 20px 70px rgba(0,0,0,.35)!important}',
      '#pdf-reader-overlay .pdf-reader-header{position:static!important;inset:auto!important;z-index:auto!important;width:100%!important;min-height:46px!important;height:auto!important;margin:0!important;padding:0!important;display:flex!important;flex:0 0 auto!important;flex-direction:row!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;flex-wrap:wrap!important;background:transparent!important;border:0!important;box-shadow:none!important}',
      '#pdf-reader-overlay .pdf-reader-heading{flex:1 1 200px!important;min-width:0!important;margin:0!important;color:var(--ink,#222)!important;font-weight:800!important;line-height:1.3!important;overflow-wrap:anywhere!important}',
      '#pdf-reader-overlay .pdf-ui-button{position:static!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;flex:0 0 auto!important;width:auto!important;min-width:38px!important;min-height:38px!important;height:auto!important;margin:0!important;padding:8px 13px!important;border:1px solid var(--line,#ddd)!important;border-radius:999px!important;background:var(--card,#fff)!important;color:var(--ink,#222)!important;font:600 13px/1.2 Inter,Arial,sans-serif!important;cursor:pointer!important;box-shadow:none!important;text-transform:none!important;letter-spacing:normal!important}',
      '#pdf-reader-overlay .pdf-ui-button:hover{filter:brightness(.96)!important}',
      '#pdf-reader-overlay .pdf-ui-button:disabled{opacity:.4!important;cursor:not-allowed!important}',
      '#pdf-reader-overlay .pdf-ui-primary{background:var(--accent,#c76b4f)!important;color:#fff!important;border-color:transparent!important}',
      '#pdf-reader-overlay .pdf-ui-accent{border-color:var(--accent,#c76b4f)!important;color:var(--accent,#c76b4f)!important}',
      '#pdf-reader-overlay .pdf-ui-accent-active{background:var(--accent,#c76b4f)!important;color:#fff!important}',
      '#pdf-reader-overlay .pdf-ui-danger{color:#b33!important;border-color:rgba(180,40,40,.25)!important}',
      '#pdf-reader-overlay .pdf-reader-toolbar{position:static!important;width:100%!important;margin:0!important;padding:0!important;display:flex!important;flex:0 0 auto!important;align-items:center!important;justify-content:center!important;gap:8px!important;flex-wrap:wrap!important;background:transparent!important}',
      '#pdf-reader-overlay .pdf-reader-toolbar label{display:inline-flex!important;align-items:center!important;gap:6px!important;margin:0!important;color:var(--muted,#666)!important;font:500 13px/1.2 Inter,Arial,sans-serif!important}',
      '#pdf-reader-overlay .pdf-page-input{width:68px!important;height:38px!important;margin:0!important;padding:6px 8px!important;border:1px solid var(--line,#ccc)!important;border-radius:9px!important;background:var(--bg,#fff)!important;color:var(--ink,#222)!important;font:inherit!important}',
      '#pdf-reader-overlay .pdf-reader-status{position:static!important;width:100%!important;min-height:18px!important;margin:0!important;padding:0!important;text-align:center!important;color:var(--muted,#666)!important;font:12px/1.4 Inter,Arial,sans-serif!important}',
      '#pdf-reader-overlay .pdf-reader-page-area{position:relative!important;display:block!important;flex:1 1 auto!important;width:100%!important;min-width:0!important;min-height:0!important;margin:0!important;padding:14px!important;overflow:auto!important;border-radius:12px!important;background:#777!important}',
      '#pdf-reader-overlay .pdf-page-wrapper{position:relative!important;display:block!important;margin:0 auto 12px!important;padding:0!important;max-width:none!important;overflow:visible!important;background:#fff!important}',
      '#pdf-reader-overlay .pdf-page-wrapper canvas{display:block!important;position:relative!important;max-width:none!important;margin:0!important;background:#fff!important;box-shadow:0 2px 10px rgba(0,0,0,.25)!important}',
      '#pdf-reader-overlay .pdf-ocr-layer{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;pointer-events:none!important;z-index:2!important;overflow:hidden!important}',
      '#pdf-reader-overlay .pdf-ocr-word{position:absolute!important;display:block!important;margin:0!important;padding:0!important;overflow:hidden!important;white-space:nowrap!important;direction:rtl!important;unicode-bidi:isolate!important;color:rgba(0,0,0,.008)!important;background:transparent!important;opacity:1!important;font-family:Arial,sans-serif!important;font-weight:400!important;line-height:1!important;text-align:center!important;cursor:pointer!important;pointer-events:auto!important;user-select:text!important;-webkit-user-select:text!important;border-radius:2px!important}',
      '#pdf-reader-overlay .pdf-ocr-word:hover{background:rgba(185,130,43,.2)!important}',
      '#pdf-reader-overlay .pdf-ocr-word::selection{background:rgba(185,130,43,.45)!important;color:transparent!important}',
      '#wpop{z-index:10030!important}',
      '@media(max-width:600px){#pdf-reader-overlay{padding:0!important}#pdf-reader-overlay .pdf-reader-dialog{width:100vw!important;height:100dvh!important;max-height:100dvh!important;border-radius:0!important;padding:10px!important}#pdf-reader-overlay .pdf-reader-header{gap:5px!important}#pdf-reader-overlay .pdf-ui-button{padding:7px 9px!important}#pdf-reader-overlay .pdf-reader-toolbar{gap:5px!important}#pdf-reader-overlay .pdf-reader-page-area{padding:6px!important}}'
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
