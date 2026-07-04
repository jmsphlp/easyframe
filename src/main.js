/* ============================================================
   EasyFrame - Core logic
   - Photos: render with Canvas API
   - Videos: re-encode with MediaRecorder (broadest support)
   - Everything client-side, no uploads
   ============================================================ */

// ---------- State ----------
const state = {
  file: null,
  files: [],
  previewUrls: [],
  sourceUrl: '',
  type: null,            // 'image' | 'video'
  source: null,          // HTMLImageElement | HTMLVideoElement
  ratio: '1:1',          // 'original' | 'W:H'
  color: '#ffffff',
  borderPct: 8,          // 0..40, percent of shorter side
  quality: 'balanced',   // 'high' | 'balanced' | 'small'
  exporting: false,
};

const qualitySettings = {
  high: { imageType: 'image/png', imageQuality: undefined, imageExt: 'png', videoBitrate: 16_000_000 },
  balanced: { imageType: 'image/jpeg', imageQuality: 0.95, imageExt: 'jpg', videoBitrate: 8_000_000 },
  small: { imageType: 'image/jpeg', imageQuality: 0.82, imageExt: 'jpg', videoBitrate: 4_000_000 },
};

// iOS Safari can return null from canvas.toBlob() for very large canvases.
// Keep exports high-resolution but below common mobile canvas memory limits.
const MAX_IMAGE_EXPORT_SIDE = 4096;

// ---------- Collage state ----------
const collageState = {
  images: [],        // { file, url, img }[] in display/carousel order
  templateId: null,
  gutterPct: 3,       // 0..10, percent of the grid's side used as spacing between photos
  color: '#ffffff',
  borderPct: 4,       // 0..20, outer frame percent (same math as the border editor)
  ratio: '1:1',       // per-slide ratio when split, or whole-post ratio when not
  quality: 'balanced',
  split: false,
  sliceCount: 3,      // 2..10 carousel slides
  exporting: false,
};

// Cell rects are [x, y, w, h] fractions of a square grid. Kept deliberately
// small — advanced/custom layouts are what Canva/Adobe Express are for.
const collageTemplates = {
  1: [
    { id: 'full', label: 'Full', cells: [[0, 0, 1, 1]] },
  ],
  2: [
    { id: '2-col', label: 'Side by side', cells: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] },
    { id: '2-row', label: 'Stacked', cells: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] },
  ],
  3: [
    { id: '3-col', label: 'Columns', cells: [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]] },
    { id: '3-row', label: 'Rows', cells: [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]] },
    { id: 'big-top', label: 'Big + 2', cells: [[0, 0, 1, 0.58], [0, 0.58, 0.5, 0.42], [0.5, 0.58, 0.5, 0.42]] },
  ],
  4: [
    { id: '2x2', label: 'Grid', cells: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
    { id: '4-col', label: 'Columns', cells: [[0, 0, 0.25, 1], [0.25, 0, 0.25, 1], [0.5, 0, 0.25, 1], [0.75, 0, 0.25, 1]] },
    { id: 'big-left', label: 'Big + 3', cells: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 1 / 3], [0.6, 1 / 3, 0.4, 1 / 3], [0.6, 2 / 3, 0.4, 1 / 3]] },
  ],
  5: [
    { id: 'big-4', label: 'Big + 4', cells: [[0, 0, 1, 0.5], [0, 0.5, 0.25, 0.5], [0.25, 0.5, 0.25, 0.5], [0.5, 0.5, 0.25, 0.5], [0.75, 0.5, 0.25, 0.5]] },
  ],
  6: [
    { id: '3x2', label: 'Grid', cells: [[0, 0, 1 / 3, 0.5], [1 / 3, 0, 1 / 3, 0.5], [2 / 3, 0, 1 / 3, 0.5], [0, 0.5, 1 / 3, 0.5], [1 / 3, 0.5, 1 / 3, 0.5], [2 / 3, 0.5, 1 / 3, 0.5]] },
  ],
};

// Pre-slice composite is built at a bounded size so it stays safe to render
// on mobile even with many carousel slides (each slide is cropped from it,
// well under MAX_IMAGE_EXPORT_SIDE).
const COLLAGE_BASE_GRID = 1400;
const COLLAGE_MAX_COMPOSITE_SIDE = 6000;

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const landing = $('landing');
const editor = $('editor');
const typedText = $('typedText');
const fileInput = $('fileInput');
const canvas = $('previewCanvas');
const video = $('previewVideo');
const canvasStage = document.querySelector('.canvas-stage');
const batchPreview = $('batchPreview');
const ratioGrid = $('ratioGrid');
const colorRow = document.querySelector('.color-row');
const customColor = $('customColor');
const slider = $('borderSlider');
const borderValue = $('borderValue');
const qualityGrid = $('qualityGrid');
const exportBtn = $('exportBtn');
const openExportLink = $('openExportLink');
const resetBtn = $('resetBtn');
const installBtn = $('installBtn');
const selectionSummary = $('selectionSummary');
const landingStatus = $('landingStatus');
const statusEl = $('status');
const ctx = canvas.getContext('2d');

// ---------- Collage DOM ----------
const collageBtn = $('collageBtn');
const collageFileInput = $('collageFileInput');
const collageEditor = $('collageEditor');
const collageCanvas = $('collageCanvas');
const collageCtx = collageCanvas.getContext('2d');
const collageStage = collageCanvas.closest('.canvas-stage');
const sliceStrip = $('sliceStrip');
const collageReorder = $('collageReorder');
const collageResetBtn = $('collageResetBtn');
const collageTemplateGroup = $('collageTemplateGroup');
const collageTemplateGrid = $('collageTemplateGrid');
const collageGutterGroup = $('collageGutterGroup');
const collageGutterSlider = $('collageGutterSlider');
const collageGutterValue = $('collageGutterValue');
const collageColorRow = $('collageColorRow');
const collageCustomColor = $('collageCustomColor');
const collageBorderSlider = $('collageBorderSlider');
const collageBorderValue = $('collageBorderValue');
const collageRatioGrid = $('collageRatioGrid');
const splitToggle = $('splitToggle');
const sliceCountGroup = $('sliceCountGroup');
const sliceCountSlider = $('sliceCountSlider');
const sliceCountValue = $('sliceCountValue');
const collageQualityGrid = $('collageQualityGrid');
const collageExportBtn = $('collageExportBtn');
const collageOpenExportLink = $('collageOpenExportLink');
const collageStatusEl = $('collageStatus');

// ---------- Hero typing ----------
const heroTitles = [
  'Borders for photos and videos',
  'Frame every post without cropping',
  'Batch-ready photo exports',
  'Private edits, polished outputs',
];
let heroTitleIndex = 0;
let typedIndex = 0;
let isDeleting = false;

typedText.textContent = '';

function typeHeroTitle() {
  const currentTitle = heroTitles[heroTitleIndex];
  typedText.textContent = currentTitle.slice(0, typedIndex);

  if (!isDeleting && typedIndex < currentTitle.length) {
    typedIndex += 1;
    setTimeout(typeHeroTitle, 55);
    return;
  }

  if (!isDeleting) {
    isDeleting = true;
    setTimeout(typeHeroTitle, 1400);
    return;
  }

  if (typedIndex > 0) {
    typedIndex -= 1;
    setTimeout(typeHeroTitle, 28);
    return;
  }

  isDeleting = false;
  heroTitleIndex = (heroTitleIndex + 1) % heroTitles.length;
  setTimeout(typeHeroTitle, 250);
}

typeHeroTitle();

// ---------- File picker ----------
fileInput.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  await loadFiles(files);
});

async function loadFiles(files) {
  const hasVideo = files.some((file) => file.type.startsWith('video/'));
  const hasImage = files.some((file) => file.type.startsWith('image/'));
  const hasUnsupported = files.some((file) => !file.type.startsWith('image/') && !file.type.startsWith('video/'));

  if (hasUnsupported) {
    setLandingStatus('Unsupported file type', 'error');
    return;
  }

  if (files.length > 1 && hasVideo) {
    setLandingStatus('Videos are single-file only. Select one video, or select multiple photos.', 'error');
    fileInput.value = '';
    return;
  }

  if (!hasImage && !hasVideo) return;
  await loadFile(files[0], files);
}

async function loadFile(file, files = [file]) {
  state.file = file;
  state.files = files;
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');

  if (!isVideo && !isImage) {
    setStatus('Unsupported file type', 'error');
    return;
  }

  state.type = isVideo ? 'video' : 'image';
  selectionSummary.textContent = getSelectionSummary();
  setLandingStatus('');

  // Tear down previous
  if (state.source && state.source.src?.startsWith('blob:')) {
    URL.revokeObjectURL(state.source.src);
  }
  clearPreviewUrls();
  if (state.sourceUrl) URL.revokeObjectURL(state.sourceUrl);

  const url = URL.createObjectURL(file);
  state.sourceUrl = url;

  if (isImage) {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => new Promise((r) => (img.onload = r)));
    state.source = img;
    video.hidden = true;
    canvas.hidden = false;
    renderBatchPreview();
  } else {
    video.src = url;
    video.hidden = true;
    canvas.hidden = false;
    await new Promise((res) => {
      video.onloadedmetadata = res;
    });
    video.play().catch(() => {}); // autoplay best-effort
    state.source = video;
    batchPreview.hidden = true;
  }

  landing.hidden = true;
  editor.hidden = false;
  setStatus(state.type === 'image' && state.files.length > 1 ? `Previewing first photo. Export will process ${state.files.length} photos.` : '');
  renderPreview();

  if (state.type === 'video') {
    // Keep canvas in sync with video frames
    startVideoPreviewLoop(video);
  }
}

// Repaint the preview only when the video actually has a new frame, instead
// of every animation-frame tick. Uses requestVideoFrameCallback where
// available (fires exactly once per decoded frame); falls back to polling
// currentTime on browsers without it (e.g. Firefox).
function startVideoPreviewLoop(src) {
  if (typeof src.requestVideoFrameCallback === 'function') {
    const onFrame = () => {
      if (state.type !== 'video' || state.source !== src) return;
      renderPreview();
      src.requestVideoFrameCallback(onFrame);
    };
    src.requestVideoFrameCallback(onFrame);
    return;
  }

  let lastT = -1;
  const draw = () => {
    if (state.type !== 'video' || state.source !== src) return;
    if (src.currentTime !== lastT) {
      lastT = src.currentTime;
      renderPreview();
    }
    requestAnimationFrame(draw);
  };
  draw();
}

// ---------- Border math ----------
function ratioValue(ratioStr, srcW, srcH) {
  if (ratioStr === 'original') return srcW / srcH;
  const [w, h] = ratioStr.split(':').map(Number);
  return w / h;
}

// Given source dimensions and target ratio, compute the output canvas size
// and the position of the source within it. We ADD pixels, never crop.
// targetRatio/borderPct default to the frame editor's state so existing call
// sites are unaffected; the collage compositor passes both explicitly.
function computeFrame(srcW, srcH, targetRatio = ratioValue(state.ratio, srcW, srcH), borderPct = state.borderPct) {
  // Start with a canvas that fits the source plus border on the shorter axis
  const shorter = Math.min(srcW, srcH);
  const borderPx = (borderPct / 100) * shorter;

  // Source + symmetrical borders
  let canvasW = srcW + borderPx * 2;
  let canvasH = srcH + borderPx * 2;

  // Now extend whichever axis is too short to hit the target ratio.
  // (We never shrink — that would crop the source.)
  const currentRatio = canvasW / canvasH;

  if (currentRatio < targetRatio) {
    // Need wider canvas — extend width
    canvasW = canvasH * targetRatio;
  } else if (currentRatio > targetRatio) {
    // Need taller canvas — extend height
    canvasH = canvasW / targetRatio;
  }

  const offsetX = (canvasW - srcW) / 2;
  const offsetY = (canvasH - srcH) / 2;

  return {
    canvasW: Math.round(canvasW),
    canvasH: Math.round(canvasH),
    offsetX: Math.round(offsetX),
    offsetY: Math.round(offsetY),
  };
}

// ---------- Preview rendering ----------
function renderPreview() {
  if (!state.source) return;

  const src = state.source;
  const srcW = state.type === 'image' ? src.naturalWidth : src.videoWidth;
  const srcH = state.type === 'image' ? src.naturalHeight : src.videoHeight;
  if (!srcW || !srcH) return;

  const frame = computeFrame(srcW, srcH);
  canvasStage.style.setProperty('--preview-ratio', frame.canvasW / frame.canvasH);

  // For preview we cap dimensions so we're not painting 8000px canvases every frame
  const maxPreview = 1400;
  const previewScale = Math.min(1, maxPreview / Math.max(frame.canvasW, frame.canvasH));
  const pw = Math.round(frame.canvasW * previewScale);
  const ph = Math.round(frame.canvasH * previewScale);

  // Assigning canvas.width/height always clears the backing store, even when
  // the value is unchanged, so skip it when the size hasn't actually moved.
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }

  ctx.fillStyle = state.color;
  ctx.fillRect(0, 0, pw, ph);

  ctx.drawImage(
    src,
    frame.offsetX * previewScale,
    frame.offsetY * previewScale,
    srcW * previewScale,
    srcH * previewScale
  );
}

// ---------- Controls ----------
ratioGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.ratio-btn');
  if (!btn) return;
  ratioGrid.querySelectorAll('.ratio-btn').forEach((b) => b.classList.remove('is-active'));
  btn.classList.add('is-active');
  state.ratio = btn.dataset.ratio;
  renderPreview();
});

colorRow.addEventListener('click', (e) => {
  const btn = e.target.closest('.swatch:not(.swatch-custom)');
  if (!btn) return;
  colorRow.querySelectorAll('.swatch').forEach((b) => b.classList.remove('is-active'));
  btn.classList.add('is-active');
  state.color = btn.dataset.color;
  renderPreview();
});

customColor.addEventListener('input', (e) => {
  state.color = e.target.value;
  colorRow.querySelectorAll('.swatch').forEach((b) => b.classList.remove('is-active'));
  customColor.closest('.swatch').classList.add('is-active');
  renderPreview();
});

slider.addEventListener('input', (e) => {
  state.borderPct = Number(e.target.value);
  borderValue.textContent = `${state.borderPct}%`;
  renderPreview();
});

qualityGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.quality-btn');
  if (!btn) return;
  qualityGrid.querySelectorAll('.quality-btn').forEach((b) => b.classList.remove('is-active'));
  btn.classList.add('is-active');
  state.quality = btn.dataset.quality;
});

resetBtn.addEventListener('click', () => {
  if (state.source?.src?.startsWith('blob:')) URL.revokeObjectURL(state.source.src);
  clearPreviewUrls();
  if (state.type === 'video') video.pause();
  state.file = null;
  state.files = [];
  state.source = null;
  state.sourceUrl = '';
  state.type = null;
  canvasStage.style.setProperty('--preview-ratio', '1');
  selectionSummary.textContent = 'Adjust the final canvas without cropping your original media.';
  editor.hidden = true;
  landing.hidden = false;
  fileInput.value = '';
  batchPreview.replaceChildren();
  batchPreview.hidden = true;
  clearOpenExportLink();
  setStatus('');
});

batchPreview.addEventListener('click', async (e) => {
  const btn = e.target.closest('.batch-thumb');
  if (!btn || state.exporting) return;

  const index = Number(btn.dataset.index);
  const file = state.files[index];
  if (!file) return;

  if (state.source?.src?.startsWith('blob:')) URL.revokeObjectURL(state.source.src);

  state.file = file;
  state.source = await loadImageElement(file);
  batchPreview.querySelectorAll('.batch-thumb').forEach((thumb) => thumb.classList.remove('is-active'));
  btn.classList.add('is-active');
  renderPreview();
});

// ---------- Export ----------
exportBtn.addEventListener('click', async () => {
  if (!state.source || state.exporting) return;
  state.exporting = true;
  setExporting(true);
  clearOpenExportLink();
  try {
    if (state.type === 'image') {
      await exportImages();
    } else {
      await exportVideo();
    }
  } catch (err) {
    console.error(err);
    setStatus(`Export failed: ${err.message}`, 'error');
  } finally {
    state.exporting = false;
    setExporting(false);
  }
});

async function exportImages() {
  if (state.files.length <= 1) {
    const { blob, filename } = await renderImageFile(state.file);
    await deliverFile(blob, filename);
    setStatus('Exported.', 'success');
    return;
  }

  const files = [];

  for (let i = 0; i < state.files.length; i += 1) {
    setStatus(`Exporting photo ${i + 1} of ${state.files.length}...`);
    const { blob, filename } = await renderImageFile(state.files[i]);
    files.push(new File([blob], filename, { type: blob.type }));
  }

  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title: `EasyFrame ${files.length} photos` });
      setStatus(`Exported ${files.length} photos.`, 'success');
      return;
    } catch (err) {
      if (err.name === 'AbortError') {
        setStatus('Export cancelled.');
        return;
      }
    }
  }

  for (const file of files) {
    await downloadBlob(file, file.name);
  }

  setStatus(`Exported ${state.files.length} photos.`, 'success');
}

async function renderImageFile(file) {
  const src = file === state.file ? state.source : await loadImageElement(file);
  const blob = await renderImageBlob(src);
  const filename = makeFilename(qualitySettings[state.quality].imageExt, file);

  if (src !== state.source && src.src?.startsWith('blob:')) {
    URL.revokeObjectURL(src.src);
  }

  return { blob, filename };
}

function renderBatchPreview() {
  batchPreview.replaceChildren();

  if (state.type !== 'image' || state.files.length <= 1) {
    batchPreview.hidden = true;
    return;
  }

  state.previewUrls = state.files.map((file) => URL.createObjectURL(file));

  state.files.forEach((file, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'batch-thumb' + (index === 0 ? ' is-active' : '');
    btn.dataset.index = String(index);
    btn.setAttribute('aria-label', `Preview ${file.name}`);

    const img = document.createElement('img');
    img.src = state.previewUrls[index];
    img.alt = '';

    const label = document.createElement('span');
    label.textContent = file.name;

    btn.append(img, label);
    batchPreview.append(btn);
  });

  batchPreview.hidden = false;
}

function clearPreviewUrls() {
  state.previewUrls.forEach((url) => URL.revokeObjectURL(url));
  state.previewUrls = [];
}

async function loadImageElement(file) {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  await img.decode().catch(() => new Promise((resolve) => (img.onload = resolve)));
  return img;
}

async function renderImageBlob(image) {
  const srcW = image.naturalWidth;
  const srcH = image.naturalHeight;
  const frame = computeFrame(srcW, srcH);
  const exportScale = Math.min(1, MAX_IMAGE_EXPORT_SIDE / Math.max(frame.canvasW, frame.canvasH));

  // Full-resolution offscreen canvas
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(frame.canvasW * exportScale));
  out.height = Math.max(1, Math.round(frame.canvasH * exportScale));
  const octx = out.getContext('2d');

  octx.fillStyle = state.color;
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(
    image,
    frame.offsetX * exportScale,
    frame.offsetY * exportScale,
    srcW * exportScale,
    srcH * exportScale
  );

  const quality = qualitySettings[state.quality];
  const blob = await new Promise((res) => out.toBlob(res, quality.imageType, quality.imageQuality));
  if (!blob) {
    throw new Error('Export failed because this image is too large for this browser. Try Balanced or Smaller quality.');
  }

  return blob;
}

async function exportVideo() {
  const src = await createExportVideoElement();
  const audioCapture = createSilentAudioCapture(src);
  const srcW = src.videoWidth;
  const srcH = src.videoHeight;
  const frame = computeFrame(srcW, srcH);

  setStatus('Encoding video…');

  // We render each frame onto an offscreen canvas, capture its stream,
  // and feed it to MediaRecorder. The original audio track is attached.
  const out = document.createElement('canvas');
  out.width = frame.canvasW;
  out.height = frame.canvasH;
  const octx = out.getContext('2d');

  // Audio is routed through Web Audio so it can be recorded without playing
  // through the speakers during export.
  const audioTracks = audioCapture.stream.getAudioTracks();

  // Restart video for clean export pass. Setting currentTime to 0 while already
  // at 0 does not always fire seeked, so only wait when a seek is needed.
  src.pause();
  if (src.currentTime > 0.05) {
    await seekVideo(src, 0);
  } else {
    src.currentTime = 0;
  }

  const fps = 30;
  const videoStream = out.captureStream(fps);
  audioTracks.forEach((t) => videoStream.addTrack(t));

  // Pick the best supported mime type
  const candidates = [
    'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
    'video/mp4;codecs=h264',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const videoBitrate = qualitySettings[state.quality].videoBitrate;
  const recorder = new MediaRecorder(videoStream, mimeType ? { mimeType, videoBitsPerSecond: videoBitrate } : { videoBitsPerSecond: videoBitrate });

  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  const stopped = new Promise((res) => (recorder.onstop = res));
  recorder.start(100);

  // Drive playback + paint frames
  await src.play();

  let lastT = -1;
  let lastProgress = -1;
  await new Promise((resolve) => {
    const draw = () => {
      if (src.ended) {
        resolve();
        return;
      }
      if (src.currentTime !== lastT) {
        octx.fillStyle = state.color;
        octx.fillRect(0, 0, out.width, out.height);
        octx.drawImage(src, frame.offsetX, frame.offsetY, srcW, srcH);
        lastT = src.currentTime;

        if (src.duration) {
          const progress = Math.min(99, Math.floor((src.currentTime / src.duration) * 100));
          if (progress !== lastProgress && progress % 5 === 0) {
            setStatus(`Encoding video... ${progress}%`);
            lastProgress = progress;
          }
        }
      }
      requestAnimationFrame(draw);
    };
    draw();
  });

  recorder.stop();
  await stopped;

  const extension = (mimeType.includes('mp4') ? 'mp4' : 'webm');
  const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
  const filename = makeFilename(extension);
  await deliverFile(blob, filename, {
    openLabel: 'Open video',
    downloadMessage: 'If the share sheet did not open, tap Open video, then Share, then Save Video.',
  });
  setStatus(`Exported (${(blob.size / 1024 / 1024).toFixed(1)} MB).`, 'success');

  src.pause();
  audioCapture.close();
  src.removeAttribute('src');
  src.load();
}

function createExportVideoElement() {
  return new Promise((resolve, reject) => {
    const exportVideo = document.createElement('video');
    exportVideo.src = state.sourceUrl;
    exportVideo.muted = false;
    exportVideo.playsInline = true;
    exportVideo.preload = 'auto';
    exportVideo.crossOrigin = 'anonymous';
    exportVideo.onloadedmetadata = () => resolve(exportVideo);
    exportVideo.onerror = () => reject(new Error('Unable to load video for export'));
  });
}

function createSilentAudioCapture(videoEl) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return { stream: new MediaStream(), close: () => {} };

  const audioContext = new AudioContextClass();
  const source = audioContext.createMediaElementSource(videoEl);
  const destination = audioContext.createMediaStreamDestination();
  source.connect(destination);

  return {
    stream: destination.stream,
    close: () => audioContext.close().catch(() => {}),
  };
}

function seekVideo(videoEl, time) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      videoEl.removeEventListener('seeked', handleSeeked);
      videoEl.removeEventListener('error', handleError);
    };
    const handleSeeked = () => {
      cleanup();
      resolve();
    };
    const handleError = () => {
      cleanup();
      reject(new Error('Unable to seek video'));
    };

    videoEl.addEventListener('seeked', handleSeeked, { once: true });
    videoEl.addEventListener('error', handleError, { once: true });
    videoEl.currentTime = time;
  });
}

function makeFilename(ext, file = state.file) {
  const base = file?.name?.replace(/\.[^.]+$/, '') || 'easyframe';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${base}-framed-${stamp}.${ext}`;
}

function getSelectionSummary() {
  if (state.type === 'image' && state.files.length > 1) {
    return `${state.files.length} photos selected. Preview shows the first photo; export applies these settings to all.`;
  }

  return 'Adjust the final canvas without cropping your original media.';
}

// Use Web Share API on iOS where supported (it offers Save to Photos),
// fall back to a download anchor. options.openLink lets callers point the
// "open export" fallback at a different <a> (the collage editor has its own).
async function deliverFile(blob, filename, options = {}) {
  const file = new File([blob], filename, { type: blob.type });
  const objectUrl = URL.createObjectURL(blob);
  setOpenExportLink(options.openLink || openExportLink, objectUrl, filename, options.openLabel || 'Open export');

  if (options.share !== false && navigator.share) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // user cancelled
      // fall through to download
    }
  }

  downloadBlob(blob, filename);
  if (options.downloadMessage) {
    setStatus(options.downloadMessage);
  }
}

async function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function setOpenExportLink(link, url, filename, label) {
  clearOpenExportLink(link);
  link._objectUrl = url;
  link.href = url;
  link.download = filename;
  link.textContent = label;
  link.hidden = false;
}

function clearOpenExportLink(link = openExportLink) {
  if (link._objectUrl) URL.revokeObjectURL(link._objectUrl);
  link._objectUrl = '';
  link.removeAttribute('href');
  link.removeAttribute('download');
  link.hidden = true;
}

// ---------- Collage ----------
function getCollageTemplates() {
  const count = Math.min(collageState.images.length, 6) || 1;
  return collageTemplates[count];
}

function getCurrentTemplate() {
  const templates = getCollageTemplates();
  return templates.find((t) => t.id === collageState.templateId) || templates[0];
}

function parseRatio(ratioStr) {
  const [w, h] = ratioStr.split(':').map(Number);
  return w / h;
}

// Paints each photo into its template cell using contain-fit (never crop),
// filling any leftover space in the cell with the background color.
function renderCollageGrid(images, template, gutterPct, color, size) {
  const grid = document.createElement('canvas');
  grid.width = size;
  grid.height = size;
  const gctx = grid.getContext('2d');
  gctx.fillStyle = color;
  gctx.fillRect(0, 0, size, size);

  const gutter = (gutterPct / 100) * size;

  template.cells.forEach((cellRect, i) => {
    const entry = images[i];
    const [rx, ry, rw, rh] = cellRect;
    const innerX = rx * size + gutter / 2;
    const innerY = ry * size + gutter / 2;
    const innerW = Math.max(1, rw * size - gutter);
    const innerH = Math.max(1, rh * size - gutter);

    if (!entry) return;

    const iw = entry.img.naturalWidth;
    const ih = entry.img.naturalHeight;
    const scale = Math.min(innerW / iw, innerH / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = innerX + (innerW - dw) / 2;
    const dy = innerY + (innerH - dh) / 2;
    gctx.drawImage(entry.img, dx, dy, dw, dh);
  });

  return grid;
}

// Builds the full composite: photos placed on the grid, then framed out to
// the target ratio (or N x target ratio when splitting) using the same
// no-crop border math as the single-photo editor.
function buildCollageCanvas(images, opts) {
  const targetSlides = opts.split ? opts.sliceCount : 1;
  const gridSize = Math.min(COLLAGE_BASE_GRID, Math.floor(COLLAGE_MAX_COMPOSITE_SIDE / targetSlides));
  const grid = renderCollageGrid(images, opts.template, opts.gutterPct, opts.color, gridSize);

  const targetRatio = parseRatio(opts.ratio) * targetSlides;
  const frame = computeFrame(grid.width, grid.height, targetRatio, opts.borderPct);

  const out = document.createElement('canvas');
  out.width = frame.canvasW;
  out.height = frame.canvasH;
  const octx = out.getContext('2d');
  octx.fillStyle = opts.color;
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(grid, frame.offsetX, frame.offsetY, grid.width, grid.height);

  return out;
}

function sliceCollageCanvas(source, count) {
  const sliceW = source.width / count;
  const slices = [];
  for (let i = 0; i < count; i += 1) {
    const s = document.createElement('canvas');
    s.width = Math.round(sliceW);
    s.height = source.height;
    s.getContext('2d').drawImage(
      source,
      Math.round(i * sliceW), 0, Math.round(sliceW), source.height,
      0, 0, s.width, s.height
    );
    slices.push(s);
  }
  return slices;
}

function collageOpts() {
  return {
    template: getCurrentTemplate(),
    gutterPct: collageState.gutterPct,
    color: collageState.color,
    borderPct: collageState.borderPct,
    ratio: collageState.ratio,
    split: collageState.split,
    sliceCount: collageState.sliceCount,
  };
}

function renderCollagePreview() {
  if (!collageState.images.length) return;

  const out = buildCollageCanvas(collageState.images, collageOpts());
  collageStage.style.setProperty('--preview-ratio', out.width / out.height);

  const maxPreview = 1400;
  const previewScale = Math.min(1, maxPreview / Math.max(out.width, out.height));
  const pw = Math.round(out.width * previewScale);
  const ph = Math.round(out.height * previewScale);

  if (collageCanvas.width !== pw || collageCanvas.height !== ph) {
    collageCanvas.width = pw;
    collageCanvas.height = ph;
  }
  collageCtx.clearRect(0, 0, pw, ph);
  collageCtx.drawImage(out, 0, 0, pw, ph);

  if (collageState.split) {
    collageCtx.save();
    collageCtx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    collageCtx.setLineDash([6, 6]);
    collageCtx.lineWidth = 1;
    const sliceW = pw / collageState.sliceCount;
    for (let i = 1; i < collageState.sliceCount; i += 1) {
      const x = Math.round(i * sliceW) + 0.5;
      collageCtx.beginPath();
      collageCtx.moveTo(x, 0);
      collageCtx.lineTo(x, ph);
      collageCtx.stroke();
    }
    collageCtx.restore();
  }

  renderSliceStrip(out);
}

function renderSliceStrip(out) {
  sliceStrip.replaceChildren();
  if (!collageState.split) {
    sliceStrip.hidden = true;
    return;
  }

  const slices = sliceCollageCanvas(out, collageState.sliceCount);
  const thumbHeight = 130;

  slices.forEach((sliceEl, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'slice-thumb';

    const scale = thumbHeight / sliceEl.height;
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = Math.round(sliceEl.width * scale);
    thumbCanvas.height = Math.round(sliceEl.height * scale);
    thumbCanvas.getContext('2d').drawImage(sliceEl, 0, 0, thumbCanvas.width, thumbCanvas.height);

    const label = document.createElement('span');
    label.textContent = `Slide ${i + 1}`;

    wrap.append(thumbCanvas, label);
    sliceStrip.append(wrap);
  });

  sliceStrip.hidden = false;
}

function renderCollageTemplatePicker() {
  const templates = getCollageTemplates();
  collageTemplateGroup.hidden = templates.length <= 1;
  collageTemplateGrid.replaceChildren();

  templates.forEach((tpl) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'template-btn' + (tpl.id === collageState.templateId ? ' is-active' : '');
    btn.dataset.id = tpl.id;
    btn.setAttribute('aria-label', tpl.label);

    const preview = document.createElement('div');
    preview.className = 'template-preview';
    tpl.cells.forEach(([x, y, w, h]) => {
      const cell = document.createElement('span');
      cell.style.left = `${x * 100}%`;
      cell.style.top = `${y * 100}%`;
      cell.style.width = `${w * 100}%`;
      cell.style.height = `${h * 100}%`;
      preview.append(cell);
    });

    const label = document.createElement('small');
    label.textContent = tpl.label;

    btn.append(preview, label);
    collageTemplateGrid.append(btn);
  });
}

collageTemplateGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.template-btn');
  if (!btn) return;
  collageState.templateId = btn.dataset.id;
  renderCollageTemplatePicker();
  renderCollagePreview();
});

function renderCollageReorder() {
  collageReorder.replaceChildren();
  collageReorder.hidden = collageState.images.length <= 1;

  collageState.images.forEach((entry, index) => {
    const thumb = document.createElement('div');
    thumb.className = 'reorder-thumb';
    thumb.draggable = true;
    thumb.dataset.index = String(index);

    const img = document.createElement('img');
    img.src = entry.url;
    img.alt = '';

    const badge = document.createElement('span');
    badge.className = 'reorder-badge';
    badge.textContent = String(index + 1);

    thumb.append(img, badge);
    collageReorder.append(thumb);
  });
}

let collageDragIndex = null;
collageReorder.addEventListener('dragstart', (e) => {
  const thumb = e.target.closest('.reorder-thumb');
  if (!thumb) return;
  collageDragIndex = Number(thumb.dataset.index);
  thumb.classList.add('is-dragging');
  e.dataTransfer.effectAllowed = 'move';
});

collageReorder.addEventListener('dragend', (e) => {
  const thumb = e.target.closest('.reorder-thumb');
  thumb?.classList.remove('is-dragging');
});

collageReorder.addEventListener('dragover', (e) => {
  if (collageDragIndex === null) return;
  e.preventDefault();
});

collageReorder.addEventListener('drop', (e) => {
  const thumb = e.target.closest('.reorder-thumb');
  if (!thumb || collageDragIndex === null) return;
  e.preventDefault();

  const dropIndex = Number(thumb.dataset.index);
  if (dropIndex !== collageDragIndex) {
    const [moved] = collageState.images.splice(collageDragIndex, 1);
    collageState.images.splice(dropIndex, 0, moved);
    renderCollageReorder();
    renderCollagePreview();
  }
  collageDragIndex = null;
});

// ---------- Collage controls ----------
collageBtn.addEventListener('click', () => collageFileInput.click());

collageFileInput.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;

  const hasUnsupported = files.some((file) => !file.type.startsWith('image/'));
  if (hasUnsupported) {
    setLandingStatus('Collage supports photos only.', 'error');
    collageFileInput.value = '';
    return;
  }
  if (files.length > 6) {
    setLandingStatus('Choose up to 6 photos for a collage.', 'error');
    collageFileInput.value = '';
    return;
  }

  await loadCollageFiles(files);
});

async function loadCollageFiles(files) {
  teardownCollage();

  collageState.images = await Promise.all(files.map(async (file) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => new Promise((resolve) => (img.onload = resolve)));
    return { file, url, img };
  }));

  const count = collageState.images.length;
  collageState.templateId = collageTemplates[Math.min(count, 6)][0].id;
  collageState.split = false;
  collageState.sliceCount = Math.min(Math.max(count, 2), 10);
  collageGutterGroup.hidden = count <= 1;
  splitToggle.checked = false;
  sliceCountGroup.hidden = true;
  sliceCountSlider.value = String(collageState.sliceCount);
  sliceCountValue.textContent = String(collageState.sliceCount);

  setLandingStatus('');
  landing.hidden = true;
  collageEditor.hidden = false;
  renderCollageTemplatePicker();
  renderCollageReorder();
  renderCollagePreview();
}

function teardownCollage() {
  collageState.images.forEach((entry) => URL.revokeObjectURL(entry.url));
  collageState.images = [];
}

collageResetBtn.addEventListener('click', () => {
  teardownCollage();
  collageState.templateId = null;
  collageState.split = false;
  collageEditor.hidden = true;
  landing.hidden = false;
  collageFileInput.value = '';
  collageReorder.replaceChildren();
  collageTemplateGrid.replaceChildren();
  sliceStrip.replaceChildren();
  sliceStrip.hidden = true;
  clearOpenExportLink(collageOpenExportLink);
  setCollageStatus('');
});

collageGutterSlider.addEventListener('input', (e) => {
  collageState.gutterPct = Number(e.target.value);
  collageGutterValue.textContent = `${collageState.gutterPct}%`;
  renderCollagePreview();
});

collageColorRow.addEventListener('click', (e) => {
  const btn = e.target.closest('.swatch:not(.swatch-custom)');
  if (!btn) return;
  collageColorRow.querySelectorAll('.swatch').forEach((b) => b.classList.remove('is-active'));
  btn.classList.add('is-active');
  collageState.color = btn.dataset.color;
  renderCollagePreview();
});

collageCustomColor.addEventListener('input', (e) => {
  collageState.color = e.target.value;
  collageColorRow.querySelectorAll('.swatch').forEach((b) => b.classList.remove('is-active'));
  collageCustomColor.closest('.swatch').classList.add('is-active');
  renderCollagePreview();
});

collageBorderSlider.addEventListener('input', (e) => {
  collageState.borderPct = Number(e.target.value);
  collageBorderValue.textContent = `${collageState.borderPct}%`;
  renderCollagePreview();
});

collageRatioGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.ratio-btn');
  if (!btn) return;
  collageRatioGrid.querySelectorAll('.ratio-btn').forEach((b) => b.classList.remove('is-active'));
  btn.classList.add('is-active');
  collageState.ratio = btn.dataset.ratio;
  renderCollagePreview();
});

splitToggle.addEventListener('change', (e) => {
  collageState.split = e.target.checked;
  sliceCountGroup.hidden = !collageState.split;
  renderCollagePreview();
});

sliceCountSlider.addEventListener('input', (e) => {
  collageState.sliceCount = Number(e.target.value);
  sliceCountValue.textContent = String(collageState.sliceCount);
  renderCollagePreview();
});

collageQualityGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.quality-btn');
  if (!btn) return;
  collageQualityGrid.querySelectorAll('.quality-btn').forEach((b) => b.classList.remove('is-active'));
  btn.classList.add('is-active');
  collageState.quality = btn.dataset.quality;
});

// ---------- Collage export ----------
collageExportBtn.addEventListener('click', async () => {
  if (!collageState.images.length || collageState.exporting) return;
  collageState.exporting = true;
  setCollageExporting(true);
  clearOpenExportLink(collageOpenExportLink);
  try {
    await exportCollage();
  } catch (err) {
    console.error(err);
    setCollageStatus(`Export failed: ${err.message}`, 'error');
  } finally {
    collageState.exporting = false;
    setCollageExporting(false);
  }
});

async function exportCollage() {
  const out = buildCollageCanvas(collageState.images, collageOpts());
  const quality = qualitySettings[collageState.quality];

  if (!collageState.split) {
    const blob = await new Promise((res) => out.toBlob(res, quality.imageType, quality.imageQuality));
    if (!blob) {
      throw new Error('This collage is too large for this browser. Try a smaller border or Balanced/Smaller quality.');
    }
    await deliverFile(blob, makeCollageFilename(quality.imageExt), { openLink: collageOpenExportLink });
    setCollageStatus('Exported.', 'success');
    return;
  }

  const slices = sliceCollageCanvas(out, collageState.sliceCount);
  const files = [];

  for (let i = 0; i < slices.length; i += 1) {
    setCollageStatus(`Preparing slide ${i + 1} of ${slices.length}...`);
    const blob = await new Promise((res) => slices[i].toBlob(res, quality.imageType, quality.imageQuality));
    if (!blob) {
      throw new Error('A slide is too large for this browser. Try Balanced or Smaller quality.');
    }
    const filename = makeCollageFilename(quality.imageExt, i + 1, slices.length);
    files.push(new File([blob], filename, { type: blob.type }));
  }

  const orderNote = `Post them in order (1 → ${files.length}) as one Instagram carousel so swiping tells the story.`;

  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title: `EasyFrame ${files.length}-slide carousel` });
      setCollageStatus(`Exported ${files.length} slides. ${orderNote}`, 'success');
      return;
    } catch (err) {
      if (err.name === 'AbortError') {
        setCollageStatus('Export cancelled.');
        return;
      }
    }
  }

  for (const file of files) {
    await downloadBlob(file, file.name);
  }
  setCollageStatus(`Exported ${files.length} slides. ${orderNote}`, 'success');
}

function makeCollageFilename(ext, index, total) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  if (index && total) {
    const pad = String(index).padStart(String(total).length, '0');
    return `easyframe-collage-${stamp}-slide-${pad}-of-${total}.${ext}`;
  }
  return `easyframe-collage-${stamp}.${ext}`;
}

function setCollageStatus(msg, kind = '') {
  collageStatusEl.textContent = msg;
  collageStatusEl.className = 'status' + (kind ? ` is-${kind}` : '');
}

function setCollageExporting(isExporting) {
  collageExportBtn.disabled = isExporting;
  collageExportBtn.querySelector('.export-label').textContent = isExporting ? 'Working' : 'Export';
  collageExportBtn.querySelector('.export-spinner').hidden = !isExporting;
}

// ---------- UI helpers ----------
function setStatus(msg, kind = '') {
  statusEl.textContent = msg;
  statusEl.className = 'status' + (kind ? ` is-${kind}` : '');
}

function setLandingStatus(msg, kind = '') {
  landingStatus.textContent = msg;
  landingStatus.className = 'landing-status' + (kind ? ` is-${kind}` : '');
}

function setExporting(isExporting) {
  exportBtn.disabled = isExporting;
  exportBtn.querySelector('.export-label').textContent = isExporting ? 'Working' : 'Export';
  exportBtn.querySelector('.export-spinner').hidden = !isExporting;
}

// ---------- PWA install prompt ----------
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.hidden = false;
});

installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.hidden = true;
});

// ---------- Service worker ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((err) => {
      console.warn('SW registration failed:', err);
    });
  });
}
