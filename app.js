const video = document.querySelector("#sourceVideo");
const output = document.querySelector("#output");
const workCanvas = document.querySelector("#workCanvas");
const emptyState = document.querySelector("#emptyState");
const viewer = document.querySelector("#viewer");
const statusEl = document.querySelector("#status");

const startBtn = document.querySelector("#startBtn");
const stopBtn = document.querySelector("#stopBtn");
const snapshotBtn = document.querySelector("#snapshotBtn");
const resetBtn = document.querySelector("#resetBtn");
const cameraSelect = document.querySelector("#cameraSelect");
const resolutionSelect = document.querySelector("#resolutionSelect");
const pixelSize = document.querySelector("#pixelSize");
const fps = document.querySelector("#fps");
const posterize = document.querySelector("#posterize");
const contrast = document.querySelector("#contrast");
const palette = document.querySelector("#palette");
const mirror = document.querySelector("#mirror");
const crisp = document.querySelector("#crisp");
const scanlines = document.querySelector("#scanlines");
const dither = document.querySelector("#dither");

const pixelSizeValue = document.querySelector("#pixelSizeValue");
const fpsValue = document.querySelector("#fpsValue");
const posterizeValue = document.querySelector("#posterizeValue");
const contrastValue = document.querySelector("#contrastValue");

const outCtx = output.getContext("2d", { alpha: false });
const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });

const palettes = {
  gameboy: [
    [15, 56, 15],
    [48, 98, 48],
    [139, 172, 15],
    [155, 188, 15],
  ],
  arcade: [
    [27, 29, 43],
    [255, 0, 77],
    [255, 163, 0],
    [255, 236, 39],
    [0, 228, 54],
    [41, 173, 255],
    [131, 118, 156],
    [255, 241, 232],
  ],
  mono: [
    [18, 20, 20],
    [92, 98, 96],
    [178, 184, 177],
    [246, 244, 235],
  ],
  heat: [
    [20, 16, 31],
    [90, 24, 65],
    [191, 58, 43],
    [255, 148, 66],
    [255, 231, 120],
  ],
};

let stream = null;
let animationId = null;
let lastFrameAt = 0;
let lastRenderedAt = 0;
let framesThisSecond = 0;

const defaults = {
  pixelSize: 18,
  fps: 30,
  posterize: 6,
  contrast: 110,
  palette: "none",
  mirror: true,
  crisp: true,
  scanlines: false,
  dither: false,
  resolution: "1280x720",
};

function clamp(value, min = 0, max = 255) {
  return Math.max(min, Math.min(max, value));
}

function setStatus(text, live = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("live", live);
}

function updateReadouts() {
  pixelSizeValue.textContent = `${pixelSize.value} px`;
  fpsValue.textContent = `${fps.value} fps`;
  posterizeValue.textContent = `${posterize.value} levels`;
  contrastValue.textContent = `${contrast.value}%`;
}

function parseResolution() {
  const [width, height] = resolutionSelect.value.split("x").map(Number);
  return { width, height };
}

function setCanvasSize(width, height) {
  output.width = width;
  output.height = height;
  viewer.style.aspectRatio = `${width} / ${height}`;
}

async function listCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    cameraSelect.innerHTML = '<option value="">Default camera</option>';
    return;
  }

  const selectedId = cameraSelect.value;
  const devices = await navigator.mediaDevices.enumerateDevices();
  const cameras = devices.filter((device) => device.kind === "videoinput");
  cameraSelect.innerHTML = "";

  if (!cameras.length) {
    cameraSelect.innerHTML = '<option value="">Default camera</option>';
    return;
  }

  cameras.forEach((device, index) => {
    const option = document.createElement("option");
    option.value = device.deviceId;
    option.textContent = device.label || `Camera ${index + 1}`;
    cameraSelect.append(option);
  });

  if (selectedId && cameras.some((device) => device.deviceId === selectedId)) {
    cameraSelect.value = selectedId;
  }
}

function nearestColor(r, g, b, swatches) {
  let best = swatches[0];
  let bestDistance = Infinity;

  for (const color of swatches) {
    const dr = r - color[0];
    const dg = g - color[1];
    const db = b - color[2];
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      best = color;
      bestDistance = distance;
    }
  }

  return best;
}

function processPixels() {
  const image = workCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
  const data = image.data;
  const levels = Number(posterize.value);
  const contrastAmount = Number(contrast.value) / 100;
  const selectedPalette = palettes[palette.value];
  const shouldDither = dither.checked;

  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % workCanvas.width;
    const y = Math.floor(i / 4 / workCanvas.width);
    const ditherOffset = shouldDither && (x + y) % 2 === 0 ? 8 : -8;

    let r = (data[i] - 128) * contrastAmount + 128 + ditherOffset;
    let g = (data[i + 1] - 128) * contrastAmount + 128 + ditherOffset;
    let b = (data[i + 2] - 128) * contrastAmount + 128 + ditherOffset;

    if (selectedPalette) {
      const mapped = nearestColor(r, g, b, selectedPalette);
      data[i] = mapped[0];
      data[i + 1] = mapped[1];
      data[i + 2] = mapped[2];
    } else {
      const step = 255 / (levels - 1);
      data[i] = clamp(Math.round(clamp(r) / step) * step);
      data[i + 1] = clamp(Math.round(clamp(g) / step) * step);
      data[i + 2] = clamp(Math.round(clamp(b) / step) * step);
    }
  }

  workCtx.putImageData(image, 0, 0);
}

function drawScanlines() {
  if (!scanlines.checked) return;

  outCtx.save();
  outCtx.globalAlpha = 0.16;
  outCtx.fillStyle = "#000";
  const gap = Math.max(3, Math.floor(Number(pixelSize.value) / 2));

  for (let y = 0; y < output.height; y += gap) {
    outCtx.fillRect(0, y, output.width, 1);
  }

  outCtx.restore();
}

function render(now = 0) {
  animationId = requestAnimationFrame(render);

  const frameGap = 1000 / Number(fps.value);
  if (now - lastFrameAt < frameGap) return;
  lastFrameAt = now;

  if (!video.videoWidth || !video.videoHeight) return;

  const block = Number(pixelSize.value);
  const lowWidth = Math.max(1, Math.floor(output.width / block));
  const lowHeight = Math.max(1, Math.floor(output.height / block));

  workCanvas.width = lowWidth;
  workCanvas.height = lowHeight;

  workCtx.imageSmoothingEnabled = true;
  workCtx.save();

  if (mirror.checked) {
    workCtx.translate(lowWidth, 0);
    workCtx.scale(-1, 1);
  }

  workCtx.drawImage(video, 0, 0, lowWidth, lowHeight);
  workCtx.restore();
  processPixels();

  outCtx.imageSmoothingEnabled = !crisp.checked;
  outCtx.clearRect(0, 0, output.width, output.height);
  outCtx.drawImage(workCanvas, 0, 0, output.width, output.height);
  drawScanlines();

  framesThisSecond += 1;
  if (now - lastRenderedAt >= 1000) {
    setStatus(`${framesThisSecond} fps`, true);
    framesThisSecond = 0;
    lastRenderedAt = now;
  }
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus("Camera unavailable");
    emptyState.querySelector("p").textContent =
      "This browser does not expose camera access on this page.";
    return;
  }

  stopCamera();

  const { width, height } = parseResolution();
  setCanvasSize(width, height);
  setStatus("Requesting camera");

  const constraints = {
    video: {
      width: { ideal: width },
      height: { ideal: height },
      frameRate: { ideal: 60 },
    },
    audio: false,
  };

  if (cameraSelect.value) {
    constraints.video.deviceId = { exact: cameraSelect.value };
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints);
    video.srcObject = stream;
    await video.play();
    await listCameras();
    emptyState.classList.add("hidden");
    startBtn.disabled = true;
    stopBtn.disabled = false;
    snapshotBtn.disabled = false;
    lastFrameAt = 0;
    lastRenderedAt = performance.now();
    framesThisSecond = 0;
    animationId = requestAnimationFrame(render);
  } catch (error) {
    setStatus("Camera blocked");
    emptyState.classList.remove("hidden");
    startBtn.disabled = false;
    stopBtn.disabled = true;
    snapshotBtn.disabled = true;
    console.error(error);
  }
}

function stopCamera() {
  if (animationId) {
    cancelAnimationFrame(animationId);
    animationId = null;
  }

  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }

  video.srcObject = null;
  startBtn.disabled = false;
  stopBtn.disabled = true;
  snapshotBtn.disabled = true;
  emptyState.classList.remove("hidden");
  setStatus("Camera idle");
}

function saveSnapshot() {
  const link = document.createElement("a");
  link.download = `pixel-creator-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
  link.href = output.toDataURL("image/png");
  link.click();
}

function resetControls() {
  pixelSize.value = defaults.pixelSize;
  fps.value = defaults.fps;
  posterize.value = defaults.posterize;
  contrast.value = defaults.contrast;
  palette.value = defaults.palette;
  mirror.checked = defaults.mirror;
  crisp.checked = defaults.crisp;
  scanlines.checked = defaults.scanlines;
  dither.checked = defaults.dither;
  resolutionSelect.value = defaults.resolution;
  const [width, height] = defaults.resolution.split("x").map(Number);
  setCanvasSize(width, height);
  updateReadouts();
}

startBtn.addEventListener("click", startCamera);
stopBtn.addEventListener("click", stopCamera);
snapshotBtn.addEventListener("click", saveSnapshot);
resetBtn.addEventListener("click", resetControls);
cameraSelect.addEventListener("change", () => {
  if (stream) startCamera();
});
resolutionSelect.addEventListener("change", () => {
  const { width, height } = parseResolution();
  setCanvasSize(width, height);
  if (stream) startCamera();
});

[pixelSize, fps, posterize, contrast].forEach((input) => {
  input.addEventListener("input", updateReadouts);
});

setCanvasSize(...defaults.resolution.split("x").map(Number));
updateReadouts();
listCameras().catch(() => {
  cameraSelect.innerHTML = '<option value="">Default camera</option>';
});
