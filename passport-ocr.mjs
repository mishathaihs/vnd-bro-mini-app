const weights = [7, 3, 1];
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const readingCorrections = { O: '0', I: '1', L: '1', Z: '2', S: '5', B: '8' };

function numericReading(value) {
  return value.replace(/[OILZSB]/g, ch => readingCorrections[ch]);
}

function validDigit(value, digit) {
  const sum = [...value].reduce((total, ch, index) =>
    total + (ch === '<' ? 0 : alphabet.indexOf(ch)) * weights[index % 3], 0);
  return String(sum % 10) === digit;
}

function validDate(value) {
  if (!/^\d{6}$/.test(value)) return false;
  const year = 2000 + Number(value.slice(0, 2));
  const month = Number(value.slice(2, 4));
  const day = Number(value.slice(4, 6));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function inspectPassportLines(text) {
  const lines = text.toUpperCase().replace(/[‹«〈]/g, '<').split(/\r?\n/)
    .map(line => line.replace(/\s/g, ''))
    .filter(Boolean);
  for (let index = 0; index + 1 < lines.length; index++) {
    const [upper, reading] = lines.slice(index, index + 2);
    // OCR often misreads repeated fillers in the name line. Only use it to
    // identify the passport header; verify check digits on the exact lower line.
    if (!/^P[A-Z<][A-Z<]{3}[A-Z0-9<]{24,51}$/.test(upper) || !/^[A-Z0-9<]{44}$/.test(reading)) continue;
    const domestic = upper.startsWith('PNRUS') && reading.slice(10, 13) === 'RUS' && reading.slice(21, 28) === '<<<<<<<';
    const lower = (domestic ? numericReading(reading.slice(0, 10)) : reading.slice(0, 9) + numericReading(reading[9]))
      + reading.slice(10, 13) + numericReading(reading.slice(13, 20)) + reading[20]
      + (domestic ? reading.slice(21, 28) + numericReading(reading.slice(28, 41)) + reading[41] + numericReading(reading[42])
        : numericReading(reading.slice(21, 28)) + reading.slice(28, 43))
      + numericReading(reading[43]);
    const birth = lower.slice(13, 19);
    const expiry = lower.slice(21, 27);
    if (!validDate(birth) || !/^[A-Z<]{3}$/.test(lower.slice(10, 13)) || !/^[MFX<]$/.test(lower[20])) continue;
    const layoutValid = domestic
      ? /^\d{10}$/.test(lower.slice(0, 10)) && /^\d{13}<\d$/.test(lower.slice(28, 43))
        && validDigit(lower.slice(28, 42), lower[42])
      : validDate(expiry) && validDigit(expiry, lower[27]);
    if (validDigit(lower.slice(0, 9), lower[9])
        && validDigit(birth, lower[19])
        && layoutValid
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
    const scale = Math.min(2, Math.max(1, 1500 / bitmap.width), 2400 / Math.max(bitmap.width, bitmap.height));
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
    const contrast = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < contrast.data.length; index += 4) {
      const luminance = contrast.data[index] * .299 + contrast.data[index + 1] * .587 + contrast.data[index + 2] * .114;
      const adjusted = (luminance - 128) * 1.45 + 128;
      contrast.data[index] = contrast.data[index + 1] = contrast.data[index + 2] = adjusted;
    }
    context.putImageData(contrast, 0, 0);
    const retry = await worker.recognize(canvas, { rectangle });
    if (inspectPassportLines(retry.data.text) === 'recognized') return 'recognized';
    await worker.setParameters({ tessedit_pageseg_mode: '11' });
    const full = await worker.recognize(canvas);
    if (inspectPassportLines(full.data.text) === 'recognized') return 'recognized';

    const rotated = document.createElement('canvas');
    const portrait = canvas.height > canvas.width;
    const rotationScale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    rotated.width = Math.max(1, Math.round((portrait ? bitmap.height : bitmap.width) * rotationScale));
    rotated.height = Math.max(1, Math.round((portrait ? bitmap.width : bitmap.height) * rotationScale));
    const rotatedContext = rotated.getContext('2d');
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
    const rotatedTop = Math.floor(rotated.height * .57);
    const crop = { top: rotatedTop, left: 0, width: rotated.width, height: rotated.height - rotatedTop };
    for (const angle of portrait ? [Math.PI / 2, -Math.PI / 2] : [Math.PI]) {
      rotatedContext.setTransform(1, 0, 0, 1, rotated.width / 2, rotated.height / 2);
      rotatedContext.rotate(angle);
      const width = portrait ? rotated.height : rotated.width;
      const height = portrait ? rotated.width : rotated.height;
      rotatedContext.drawImage(bitmap, -width / 2, -height / 2, width, height);
      const read = await worker.recognize(rotated, { rectangle: crop });
      if (inspectPassportLines(read.data.text) === 'recognized') return 'recognized';
    }
    return 'review';
  } finally {
    bitmap.close();
    if (worker) await worker.terminate();
  }
}
