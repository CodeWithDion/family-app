// Camera + on-device text reading (Tesseract.js). Nothing is uploaded.
import { parsePrice } from './logic.js?v=10';

const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let workerPromise = null;
let stream = null;
let generation = 0;

export async function startCamera(video) {
  stopCamera();
  const mine = generation;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera.');
  const next = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
    audio: false,
  });
  // The user may have left the screen while the permission prompt was open.
  if (mine !== generation || !video.isConnected) {
    next.getTracks().forEach((t) => t.stop());
    return false;
  }
  stream = next;
  video.srcObject = stream;
  await video.play();
  return true;
}

export function stopCamera() {
  generation += 1;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

/** Cut out the aiming box (matches .aim in styles.css: 70% wide, 30% tall, centred). */
export function captureAim(video) {
  const { videoWidth: vw, videoHeight: vh, clientWidth: cw, clientHeight: ch } = video;
  if (!vw) return null;
  // The video is shown with object-fit: cover, so map screen pixels back to video pixels.
  const scale = Math.max(cw / vw, ch / vh);
  const w = (cw * 0.7) / scale;
  const h = (ch * 0.3) / scale;
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = Math.round((800 * h) / w);
  canvas
    .getContext('2d')
    .drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TESSERACT;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load the price reader. Check your internet, or type the price.'));
    };
    document.head.append(script);
  });
}

function getWorker() {
  workerPromise ??= (async () => {
    await loadTesseract();
    const worker = await window.Tesseract.createWorker('eng');
    await worker.setParameters({
      tessedit_char_whitelist: '0123456789.,RM ',
      tessedit_pageseg_mode: '7', // a single line of text
    });
    return worker;
  })().catch((err) => {
    workerPromise = null;
    throw err;
  });
  return workerPromise;
}

/** Returns { cents, guessed } or null. */
export async function readPrice(canvas) {
  const worker = await getWorker();
  const { data } = await worker.recognize(canvas);
  return parsePrice(data.text);
}
