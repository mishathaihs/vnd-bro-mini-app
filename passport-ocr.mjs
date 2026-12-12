const weights = [7, 3, 1];
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function validDigit(value, digit) {
  const sum = [...value].reduce((total, ch, index) =>
    total + (ch === '<' ? 0 : alphabet.indexOf(ch)) * weights[index % 3], 0);
  return String(sum % 10) === digit;
}

export function inspectPassportLines(text) {
  const lines = text.toUpperCase().replace(/[‹«〈]/g, '<').split(/\r?\n/)
    .map(line => line.replace(/\s/g, ''))
    .filter(Boolean);
  for (let index = 0; index + 1 < lines.length; index++) {
    const [upper, lower] = lines.slice(index, index + 2);
    // OCR often misreads repeated fillers in the name line. Only use it to
    // identify the passport header; verify check digits on the exact lower line.
    if (!/^P[A-Z<][A-Z<]{3}[A-Z<]{30,49}$/.test(upper) || !/^[A-Z0-9<]{44}$/.test(lower)) continue;
    const birth = lower.slice(13, 19);
    const expiry = lower.slice(21, 27);
    if (!/^\d{6}$/.test(birth) || !/^\d{6}$/.test(expiry)) continue;
    if (validDigit(lower.slice(0, 9), lower[9])
        && validDigit(birth, lower[19])
        && validDigit(expiry, lower[27])
        && validDigit(lower.slice(0, 10) + lower.slice(13, 20) + lower.slice(21, 43), lower[43])) {
      return 'recognized';
    }
  }
  return 'review';
}

const asset = name => new URL('./ocr/' + name, import.meta.url).href;
let engineLoad;

async function loadEngine() {
  if (!engineLoad) {
    engineLoad = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = asset('tesseract.min.js?v=6.0.1');
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => reject(new Error('OCR script unavailable'));
      document.head.append(script);
    }).catch(error => {
      engineLoad = null;
      throw error;
    });
  }
  return engineLoad;
}

export async function scanPassport(file) {
  const bitmap = await createImageBitmap(file);
  let worker;
  try {
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const engine = await loadEngine();
    worker = await engine.createWorker('eng', 1, {
      workerPath: asset('worker.min.js'),
      corePath: asset('tesseract-core-lstm.wasm.js'),
      langPath: asset(''),
      workerBlobURL: false,
    });
    await worker.setParameters({
      tessedit_pageseg_mode: '6',
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
    });
    const top = Math.floor(canvas.height * 0.57);
    const rectangle = { top, left: 0, width: canvas.width, height: canvas.height - top };
    const bottom = await worker.recognize(canvas, { rectangle });
    const result = inspectPassportLines(bottom.data.text);
    if (result === 'recognized') return result;
    const full = await worker.recognize(canvas);
    return inspectPassportLines(full.data.text);
  } finally {
    bitmap.close();
    if (worker) await worker.terminate();
  }
}
