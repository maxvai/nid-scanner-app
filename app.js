/* Zihan's Doc Scanner - app logic. Everything runs on-device. */
(function () {
  'use strict';

  /* ================= settings you may tune ================= */
  const MAX_SIDE = 1600;          // longest image side sent to OCR (smaller = faster, less memory)
  const MIN_SIDE = 1100;          // small photos are upscaled to about this size
  const OCR_LANGS = ['ben', 'eng'];
  // To run fully offline from your own host, download the Tesseract files into /vendor and fill these in.
  // Leave empty to use the jsDelivr CDN (cached after first use).
  const OCR_PATHS = { workerPath: '', corePath: '', langPath: '' };

  const $ = (id) => document.getElementById(id);
  const el = {
    video: $('video'), preview: $('preview'), guide: $('guide'), empty: $('empty'), busy: $('busy'),
    barFill: $('barFill'), busyText: $('busyText'), camInput: $('camInput'), galInput: $('galInput'),
    liveBtn: $('liveBtn'), liveTools: $('liveTools'), snapBtn: $('snapBtn'), torchBtn: $('torchBtn'), closeCamBtn: $('closeCamBtn'),
    results: $('results'), fields: $('fields'), docBadge: $('docBadge'), docTitle: $('docTitle'), rawText: $('rawText'),
    bulkBtn: $('bulkBtn'), rescanBtn: $('rescanBtn'), clearBtn: $('clearBtn'), resetBtn: $('resetBtn'),
    engine: $('engineStatus'), toast: $('toast'), installBtn: $('installBtn'),
    copySheet: $('copySheet'), copyArea: $('copyArea'), copySheetClose: $('copySheetClose')
  };

  const state = { docHint: 'auto', docType: 'nid', fields: {}, auto: {}, busy: false, previewURL: '' };

  /* ================= small helpers ================= */
  let toastTimer;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2200);
  }
  function setBusy(on, text, pct) {
    state.busy = on;
    el.busy.hidden = !on;
    if (text) el.busyText.textContent = text;
    el.barFill.style.width = (pct == null ? 0 : Math.round(pct * 100)) + '%';
  }
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

  /* ================= document type switch ================= */
  document.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.seg-btn').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    state.docHint = b.dataset.type;
  }));

  /* ================= clipboard (3 layers) ================= */
  async function copyText(text) {
    if (!text) return false;
    // 1) Async Clipboard API (needs HTTPS and a user gesture)
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) { /* fall through */ }
    // 2) Legacy execCommand through a temporary textarea (works in most WebViews)
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
      document.body.appendChild(ta);
      ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) return true;
    } catch (e) { /* fall through */ }
    // 3) Let the user press-and-hold to copy
    el.copyArea.value = text;
    if (el.copySheet.showModal) el.copySheet.showModal(); else el.copySheet.setAttribute('open', '');
    el.copyArea.focus(); el.copyArea.select();
    return null;
  }
  el.copySheetClose.addEventListener('click', () => (el.copySheet.close ? el.copySheet.close() : el.copySheet.removeAttribute('open')));

  /* ================= image intake (native pickers) ================= */
  function onPicked(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';                       // lets the same photo be picked again
    if (file) handleBlob(file);
  }
  el.camInput.addEventListener('change', onPicked);
  el.galInput.addEventListener('change', onPicked);

  async function decode(blob) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { /* fallback below */ }
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 3000); }
  }

  /* Resize + light contrast stretch. Returns a canvas ready for OCR. */
  async function prepareCanvas(blob) {
    const src = await decode(blob);
    const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
    if (!w0 || !h0) throw new Error('empty image');
    const long = Math.max(w0, h0);
    let scale = long > MAX_SIDE ? MAX_SIDE / long : (long < MIN_SIDE ? Math.min(2, MIN_SIDE / long) : 1);
    const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    if (src.close) src.close();               // free the full-size bitmap right away

    // preview = the resized colour image (small, safe for old phones)
    const previewBlob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    if (previewBlob) {
      if (state.previewURL) URL.revokeObjectURL(state.previewURL);
      state.previewURL = URL.createObjectURL(previewBlob);
    }

    // grayscale + 2%..98% percentile contrast stretch
    const img = ctx.getImageData(0, 0, w, h), d = img.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) {
      const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
      d[i] = g; hist[g]++;
    }
    const total = w * h; let acc = 0, lo = 0, hi = 255;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.02) { lo = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.02) { hi = i; break; } }
    const span = Math.max(40, hi - lo);
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / span));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  /* ================= OCR engine (one reusable worker) ================= */
  let workerPromise = null;
  let progressCb = null;
  function getWorker() {
    if (workerPromise) return workerPromise;
    if (!window.Tesseract) return Promise.reject(new Error('The scanner engine did not load. Connect to the internet once, then try again.'));
    el.engine.textContent = 'Loading scanner engine (first time only, about 15 MB)…';
    const opts = { logger: (m) => progressCb && progressCb(m) };
    Object.keys(OCR_PATHS).forEach((k) => { if (OCR_PATHS[k]) opts[k] = OCR_PATHS[k]; });
    workerPromise = Tesseract.createWorker(OCR_LANGS, 1, opts).then(async (w) => {
      await w.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '300' });
      el.engine.textContent = 'Scanner engine ready. Works offline.';
      return w;
    }).catch((err) => { workerPromise = null; el.engine.textContent = 'Scanner engine failed to load.'; throw err; });
    return workerPromise;
  }

  async function handleBlob(blob) {
    if (state.busy) return;
    setBusy(true, 'Preparing photo…', 0.05);
    try {
      await nextFrame();
      const canvas = await prepareCanvas(blob);
      showPreview();
      progressCb = (m) => {
        if (m.status === 'recognizing text') setBusy(true, 'Reading text…', 0.25 + m.progress * 0.7);
        else if (/loading|initializ/i.test(m.status || '')) setBusy(true, 'Loading scanner engine…', 0.1 + (m.progress || 0) * 0.15);
      };
      setBusy(true, 'Loading scanner engine…', 0.1);
      const worker = await getWorker();
      setBusy(true, 'Reading text…', 0.25);
      const { data } = await worker.recognize(canvas);
      canvas.width = canvas.height = 0;       // release memory
      showResults(data.text || '');
    } catch (err) {
      console.error(err);
      toast(err && /decode|image/i.test(String(err)) ? 'This photo could not be opened. Try a JPG or PNG.' : (err && err.message) || 'Scan failed. Try again.');
    } finally {
      progressCb = null;
      setBusy(false);
    }
  }

  function showPreview() {
    el.empty.hidden = true;
    if (state.previewURL) { el.preview.src = state.previewURL; el.preview.hidden = false; }
    el.video.hidden = true; el.guide.hidden = true;
  }

  /* ================= results UI ================= */
  const FIELD_DEFS = [
    { key: 'nameBn', label: 'Name (বাংলা)', lang: 'bn' },
    { key: 'nameEn', label: 'Name (English)', lang: 'en' },
    { key: 'fatherBn', label: 'Father (বাংলা)', lang: 'bn' },
    { key: 'fatherEn', label: 'Father (English)', lang: 'en' },
    { key: 'motherBn', label: 'Mother (বাংলা)', lang: 'bn' },
    { key: 'motherEn', label: 'Mother (English)', lang: 'en' },
    { key: 'spouseBn', label: 'Spouse (বাংলা)', lang: 'bn', optional: true },
    { key: 'spouseEn', label: 'Spouse (English)', lang: 'en', optional: true },
    { key: 'idNo', label: '', mono: true, inputmode: 'numeric' },
    { key: 'dob', label: 'Date of birth (DD/MM/YYYY)', mono: true, inputmode: 'numeric' }
  ];
  const idLabel = () => (state.docType === 'birth' ? 'Birth registration number' : 'NID number');

  function showResults(raw) {
    const res = DocParser.parse(raw, { docType: state.docHint });
    state.docType = res.docType;
    state.fields = res.fields;
    state.auto = res.auto;
    el.rawText.textContent = raw.trim() || '(nothing was read)';
    el.docBadge.textContent = res.docType === 'birth' ? 'Birth certificate' : 'NID card';
    renderFields();
    el.results.hidden = false;
    const found = Object.values(res.fields).filter(Boolean).length;
    toast(found ? 'Scan complete. Check the details.' : 'Nothing readable found. Try a sharper, well-lit photo.');
    el.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderFields() {
    el.fields.innerHTML = '';
    FIELD_DEFS.forEach((def) => {
      const value = state.fields[def.key] || '';
      if (def.optional && !value) return;
      const wrap = document.createElement('div');
      wrap.className = 'field'; wrap.dataset.key = def.key;
      const inputId = 'f_' + def.key;

      const label = document.createElement('label');
      label.htmlFor = inputId;
      label.textContent = def.key === 'idNo' ? idLabel() : def.label;

      const line = document.createElement('div');
      line.className = 'line';
      const input = document.createElement('input');
      input.id = inputId; input.type = 'text'; input.value = value;
      input.autocomplete = 'off'; input.autocapitalize = 'off'; input.spellcheck = false;
      if (def.inputmode) input.inputMode = def.inputmode;
      if (def.mono) input.className = 'mono';
      if (def.lang) input.lang = def.lang;

      const copy = document.createElement('button');
      copy.type = 'button'; copy.className = 'copy'; copy.textContent = 'Copy';
      copy.setAttribute('aria-label', 'Copy ' + (def.key === 'idNo' ? idLabel() : def.label));

      const note = document.createElement('p');
      note.className = 'note';

      input.addEventListener('input', () => {
        let v = input.value;
        if (def.key === 'idNo') {
          const cleaned = DocParser.toEnDigits(v).replace(/\D/g, '');
          if (cleaned !== v) { v = cleaned; input.value = v; }
        }
        state.fields[def.key] = v.trim();
        if (state.auto[def.key]) state.auto[def.key] = false;   // user edited it, so it is no longer a guess
        updateNotes();
      });
      if (def.key === 'dob') {
        input.addEventListener('blur', () => {
          const p = DocParser.parseDate(input.value);
          if (p) { input.value = p; state.fields.dob = p; updateNotes(); }
        });
      }
      copy.addEventListener('click', async () => {
        const ok = await copyText(input.value.trim());
        if (ok === true) {
          copy.textContent = 'Copied'; copy.classList.add('done');
          setTimeout(() => { copy.textContent = 'Copy'; copy.classList.remove('done'); }, 1400);
        } else if (ok === false) toast('Nothing to copy.');
      });

      line.append(input, copy);
      wrap.append(label, line, note);
      el.fields.appendChild(wrap);
    });
    updateNotes();
  }

  function updateNotes() {
    const warnings = DocParser.validate(state.fields, state.docType, state.auto);
    el.fields.querySelectorAll('.field').forEach((wrap) => {
      const msg = warnings[wrap.dataset.key] || '';
      wrap.classList.toggle('warn', !!msg);
      wrap.querySelector('.note').textContent = msg;
    });
  }

  function buildBulk() {
    const f = state.fields;
    const title = state.docType === 'birth' ? 'Birth Registration Certificate' : 'NID Card';
    const rows = [
      ['Name (Bangla)', f.nameBn], ['Name (English)', f.nameEn],
      ['Father (Bangla)', f.fatherBn], ['Father (English)', f.fatherEn],
      ['Mother (Bangla)', f.motherBn], ['Mother (English)', f.motherEn],
      ['Spouse (Bangla)', f.spouseBn], ['Spouse (English)', f.spouseEn],
      [idLabel(), f.idNo], ['Date of Birth', f.dob]
    ].filter((r) => r[1]);
    return [title, ...rows.map((r) => r[0] + ': ' + r[1])].join('\n');
  }
  el.bulkBtn.addEventListener('click', async () => {
    const ok = await copyText(buildBulk());
    if (ok === true) toast('All details copied');
  });
  el.rescanBtn.addEventListener('click', () => { clearData(); el.camInput.click(); });

  /* ================= live camera (persistent session) ================= */
  let stream = null, track = null, torchOn = false, frozen = false, liveWanted = false;

  const hasLive = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  async function openCamera() {
    if (!hasLive()) { toast('Live camera is not available here. Use Take photo instead.'); return false; }
    liveWanted = true;
    if (!stream || !stream.active) {
      const tries = [
        { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
        { video: { facingMode: 'environment' }, audio: false },
        { video: true, audio: false }
      ];
      let denied = false;
      for (const c of tries) {
        try { stream = await navigator.mediaDevices.getUserMedia(c); break; }
        catch (e) { if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) { denied = true; break; } }
      }
      if (!stream) {
        liveWanted = false;
        toast(denied ? 'Camera permission is off. Use Take photo, or allow the camera in browser settings.' : 'No camera could be started. Use Take photo instead.');
        return false;
      }
      track = stream.getVideoTracks()[0];
      el.video.srcObject = stream;
      try { await el.video.play(); } catch (e) { /* autoplay is muted, so this is rare */ }
      const caps = (track.getCapabilities && track.getCapabilities()) || {};
      if (caps.focusMode && caps.focusMode.includes('continuous')) {
        track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
      el.torchBtn.hidden = !caps.torch;
      torchOn = false; el.torchBtn.textContent = 'Torch';
      track.addEventListener('ended', () => { if (liveWanted && !document.hidden) { stream = null; openCamera(); } });
    }
    frozen = false; el.snapBtn.textContent = 'Capture';
    el.empty.hidden = true; el.preview.hidden = true;
    el.video.hidden = false; el.guide.hidden = false; el.liveTools.hidden = false;
    return true;
  }

  function stopTracks() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; track = null; el.video.srcObject = null;
  }
  function closeCamera() {
    liveWanted = false; stopTracks(); torchOn = false;
    el.video.hidden = true; el.guide.hidden = true; el.liveTools.hidden = true;
    if (el.preview.hidden) el.empty.hidden = false;
  }

  el.liveBtn.addEventListener('click', () => { if (!state.busy) openCamera(); });
  el.closeCamBtn.addEventListener('click', closeCamera);
  el.torchBtn.addEventListener('click', async () => {
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn }] });
      torchOn = !torchOn; el.torchBtn.textContent = torchOn ? 'Torch on' : 'Torch';
    } catch (e) { toast('Torch is not supported on this camera.'); }
  });
  el.snapBtn.addEventListener('click', async () => {
    if (state.busy) return;
    if (frozen) {                                   // go back to the live view
      frozen = false; el.snapBtn.textContent = 'Capture';
      el.preview.hidden = true; el.video.hidden = false; el.guide.hidden = false;
      el.video.play().catch(() => {});
      return;
    }
    const v = el.video;
    if (!v.videoWidth) { toast('Camera is still starting. Try again.'); return; }
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    c.width = c.height = 0;
    if (!blob) { toast('Could not capture. Try again.'); return; }
    frozen = true; el.snapBtn.textContent = 'Capture again';
    handleBlob(blob);
  });

  // The OS stops cameras when the app is hidden. Release it politely, then resume without a new prompt.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (stream) stopTracks(); }
    else if (liveWanted && !stream) openCamera();
  });
  window.addEventListener('pagehide', stopTracks);

  /* ================= clear / reset ================= */
  function clearData() {
    state.fields = {}; state.auto = {};
    el.fields.innerHTML = ''; el.rawText.textContent = '';
    el.results.hidden = true;
    el.preview.hidden = true; el.preview.removeAttribute('src');
    if (state.previewURL) { URL.revokeObjectURL(state.previewURL); state.previewURL = ''; }
    if (stream && liveWanted) { frozen = false; el.snapBtn.textContent = 'Capture'; el.video.hidden = false; el.guide.hidden = false; }
    else el.empty.hidden = false;
  }
  el.clearBtn.addEventListener('click', () => { clearData(); toast('Data cleared'); });
  el.resetBtn.addEventListener('click', () => {
    closeCamera(); clearData();
    if (workerPromise) { workerPromise.then((w) => w.terminate()).catch(() => {}); workerPromise = null; }
    el.engine.textContent = 'Scanner engine loads on first scan.';
    document.querySelectorAll('.seg-btn').forEach((x) => { const on = x.dataset.type === 'auto'; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
    state.docHint = 'auto';
    toast('App reset');
  });

  /* ================= install + service worker ================= */
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; el.installBtn.hidden = false; });
  el.installBtn.addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null; el.installBtn.hidden = true;
  });
  window.addEventListener('appinstalled', () => { el.installBtn.hidden = true; toast('Installed'); });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
