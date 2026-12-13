'use strict';

const telegram = window.Telegram?.WebApp;
const form = document.querySelector('#exchange');
const rub = document.querySelector('#rub');
const source = document.querySelector('#source-currency');
const currencyTrack = document.querySelector('.currency-options');
const currencyOptions = [...currencyTrack.querySelectorAll('[data-currency]')];
let currencyDrag;

function syncCurrencyPicker() {
  currencyTrack.dataset.selected = source.value;
  for (const button of currencyOptions) {
    const option = [...source.options].find(option => option.value === button.dataset.currency);
    button.disabled = option.disabled;
    button.setAttribute('aria-pressed', String(button.dataset.currency === source.value));
  }
}

function selectCurrency(button) {
  if (button.disabled || source.value === button.dataset.currency) return;
  source.value = button.dataset.currency;
  source.dispatchEvent(new Event('change'));
}
for (const button of currencyOptions) {
  button.addEventListener('click', () => selectCurrency(button));
}

currencyTrack.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || !event.target.closest('[aria-pressed="true"]')
      || currencyOptions.some(button => button.disabled)) return;
  currencyDrag = { id: event.pointerId, start: event.clientX };
});
currencyTrack.addEventListener('pointermove', event => {
  if (currencyDrag?.id !== event.pointerId) return;
  const distance = event.clientX - currencyDrag.start;
  if (Math.abs(distance) < 6 && !currencyTrack.hasPointerCapture(event.pointerId)) return;
  currencyTrack.setPointerCapture(event.pointerId);
  const progress = (source.value === 'USD' ? 100 : 0) + 200 * distance / currencyTrack.clientWidth;
  currencyTrack.style.setProperty('--drag-position', Math.max(0, Math.min(100, progress)) + '%');
});
function endCurrencyDrag(event) {
  if (currencyDrag?.id !== event.pointerId) return;
  const position = currencyTrack.style.getPropertyValue('--drag-position');
  currencyDrag = null;
  currencyTrack.style.removeProperty('--drag-position');
  if (event.type === 'pointerup' && position) {
    const button = currencyOptions[Number.parseFloat(position) >= 50 ? 1 : 0];
    selectCurrency(button);
    button.focus();
  }
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  window.addEventListener(event, endCurrencyDrag);
}
const quoteFor = () => config?.currencies?.[source.value] ?? (source.value === 'RUB' ? config : undefined);
const vnd = document.querySelector('#vnd');
const status = document.querySelector('#status');
const submit = document.querySelector('#submit');
const promoInput = document.querySelector('#promo-code');
const promoHint = document.querySelector('#promo-hint');
const applyPromo = document.querySelector('#apply-promo');
const promoAdmin = document.querySelector('#promo-admin');
const promoAdminButton = document.querySelector('#open-promo-admin');
const calculator = document.querySelector('#calculator');
const historyPanel = document.querySelector('#history');
const supportPanel = document.querySelector('#support');
const kycPanel = document.querySelector('#kyc');
const kycStatus = document.querySelector('#kyc-status');
const kycRetrySave = document.querySelector('#kyc-retry-save');
const kycBack = document.querySelector('#kyc-back');
const passportPhoto = document.querySelector('#passport-photo');
const kycStep = document.querySelector('#kyc-step');
const kycInstruction = document.querySelector('#kyc-instruction');
const kycVideo = document.querySelector('#kyc-video');
const kycViewfinder = document.querySelector('#kyc-viewfinder');
const kycCameraStep = document.querySelector('#kyc-camera-step');
const kycCameraInstruction = document.querySelector('#kyc-camera-instruction');
const kycPreview = document.querySelector('#kyc-preview');
const kycOpenCamera = document.querySelector('#kyc-open-camera');
const kycTakePhoto = document.querySelector('#kyc-take-photo');
const kycConfirmPhoto = document.querySelector('#kyc-confirm-photo');
const kycRetake = document.querySelector('#kyc-retake');
const kycPick = document.querySelector('#kyc-pick');
let cameraStream;
let cameraOpening = false;
let cameraVersion = 0;
let previewReady = false;
const kycSupport = document.querySelector('#kyc-support');
const kycManual = document.querySelector('#kyc-manual');
const kycStatuses = {
  idle: 'Проверка ещё не начата',
  reading: 'Распознаём строки паспорта…',
  selfie: 'Селфи остаётся на устройстве. Сверка лица пока не выполняется.',
  saving: 'Сохраняем статус проверки…',
  saveError: 'Не удалось отправить фото на проверку. Попробуй ещё раз.',
  recognized: 'Контрольные цифры паспортной строки совпали. Подлинность требует отдельной проверки.',
  review: 'Не удалось сверить паспортные строки. Можно переснять паспорт или отправить его на ручную проверку.',
  file: 'Выбери изображение размером до 12 МБ.',
  error: 'Автоматическое чтение недоступно. Можно продолжить с ручной проверкой.',
};
let kycState = 'idle';
let cameraHint = '';
let passportStatusLoad;
let verification;
let passportUpload;
let selfieUpload;
let passportOcrResult = 'unknown';
let cameraQualityTimer;
const qualityCanvas = document.createElement('canvas');
qualityCanvas.width = qualityCanvas.height = 96;
const qualityContext = qualityCanvas.getContext('2d', { willReadFrequently: true });
const liveQuality = document.querySelector('#kyc-live-quality');
let shownKycResult;
const kycEntry = document.querySelector('#kyc-entry');
const kycResult = document.querySelector('#kyc-result');
const kycLabels = {
  pending: 'Документы на проверке',
  approved: 'Верификация подтверждена',
  rejected: 'Верификация отклонена',
  retry: 'Нужно отправить документы заново',
};

function renderKycEntry() {
  kycEntry.hidden = !verification;
  if (verification) kycEntry.textContent = translate(kycLabels[verification.status]);
}

function applyVerification(record) {
  const changed = record?.id !== verification?.id || record?.status !== verification?.status;
  verification = record;
  renderKycEntry();
  if (changed && record) {
    kycState = record.status === 'approved' ? 'recognized'
      : record.status === 'retry' ? (record.retry_kind === 'selfie' ? 'selfie' : 'idle') : record.status;
    renderKyc();
  }
  if (!record || record.status === 'pending') return;
  const resultKey = 'vndbro-kyc-' + record.id + '-' + record.status;
  if (shownKycResult === resultKey || document.querySelector('dialog[open]')) return;
  try { if (localStorage.getItem(resultKey)) return; } catch {}
  showKycResult();
  shownKycResult = resultKey;
  try { localStorage.setItem(resultKey, 'seen'); } catch {}
}

function showKycResult() {
  if (!verification || kycResult.open) return;
  document.querySelector('#kyc-result-title').textContent = translate(kycLabels[verification.status]);
  document.querySelector('#kyc-result-reason').textContent = verification.reason;
  kycResult.showModal();
}

async function refreshVerification() {
  if (!telegram?.initData) return;
  try {
    const { verification: record } = await request('/api/kyc', { headers: headers() });
    if (verification && (!record || record.updated_at < verification.updated_at)) return;
    applyVerification(record);
  } catch {
    if (!kycPanel.hidden && verification) kycStatus.textContent = translate('Не удалось обновить статус проверки.');
  }
}

kycEntry.addEventListener('click', async () => {
  await showTab('kyc');
  if (verification?.reason) showKycResult();
  void refreshVerification();
});
document.querySelector('#kyc-refresh').addEventListener('click', refreshVerification);
const supportButton = document.querySelector('#open-support');
const contactSupport = document.querySelector('#contact-support');
const supportQuestions = document.querySelector('#support-questions');
const supportAnswer = document.querySelector('#support-answer');
const supportAnswerTitle = document.querySelector('#support-answer-title');
const supportAnswerText = document.querySelector('#support-answer-text');
const guide = document.querySelector('#welcome-guide');
const guideSlide = document.querySelector('#guide-slide');
const guideStep = document.querySelector('#guide-step');
const guideTitle = document.querySelector('#guide-title');
const guideDescription = document.querySelector('#guide-description');
const guidePrevious = document.querySelector('#guide-previous');
const guideNext = document.querySelector('#guide-next');
const guideDots = document.querySelector('#guide-dots').children;
const guidePages = [
  ['Начни с расчёта', 'Выбери RUB или USD и введи сумму. Сразу увидишь, сколько донгов получится после комиссии. Если есть промокод, примени его здесь же.'],
  ['Проверь паспорт', 'При первой тестовой заявке откроется проверка. Рамка поможет сделать снимок паспорта, а овал — селфи. Фото обрабатываются на устройстве.'],
  ['Следи за заявкой', 'Статус появится в разделе «Мои заявки». Если возникнет вопрос, открой «Поддержку». Сейчас доступны тестовые заявки.'],
];
const guideStorageKey = 'vndbro-welcome-guide-v1:' + (telegram?.initDataUnsafe?.user?.id ?? 'browser');
let guidePage = 0;
let guideAnimation;
const promoForm = document.querySelector('#create-promo');
const promoExpiry = document.querySelector('#promo-expiry');
const promoCodes = document.querySelector('#promo-codes');
const adminStatus = document.querySelector('#admin-status');
const newPromo = document.querySelector('#new-promo');
const promoNameStatus = document.querySelector('#promo-name-status');
let promoNameTimer;
let promoNameCheck = 0;
const promoError = 'Промокод может содержать до 32 латинских букв, цифр, дефисов и подчёркиваний.';
const promoUnavailable = 'Промокод недействителен или больше не доступен.';
let appliedPromo;
let promoVersion = 0;
let adminBusy = false;
let adminCodes = [];
const exchangeButton = document.querySelector('#open-exchange');
const historyButton = document.querySelector('#open-history');
const historyStatus = document.querySelector('#history-status');
const orders = document.querySelector('#orders');
const clearHistory = document.querySelector('#clear-history');
let number;
let date;
let currency;
const statusLabels = {
  awaiting_payment: 'Ожидает оплаты',
  paid: 'Оплата подтверждена',
  paying_out: 'Выплата в обработке',
  completed: 'Выплата завершена',
  expired: 'Срок оплаты истёк',
  payout_failed: 'Выплата не прошла',
  refunded: 'Возврат завершён',
  legacy: 'Демо-заявка создана',
};
let apiBase = '';
let offline = false;
let config;
let busy = false;
let pending;
let historyGeneration = 0;
let refreshTimer;
let deleting = false;

telegram?.ready();
telegram?.expand();

function update() {
  const amount = /^\d{1,7}$/.test(rub.value.trim()) ? Number(rub.value) : NaN;
  const selected = quoteFor();
  const valid = Boolean(selected && amount >= selected.min && amount <= selected.max);
  const feeKopecks = valid ? Math.round(amount * (appliedPromo?.feeBps ?? config.feeBps) / 100) : 0;
  vnd.value = valid ? number.format(Math.floor((amount * 100 - feeKopecks) * selected.rate / 100)) : '—';
  document.querySelector('#fee').textContent = valid ? translate('Комиссия: ') + currency.format(feeKopecks / 100) + ' ' + source.value : '';
  submit.disabled = !valid || busy || offline;
  return valid ? amount : null;
}

async function request(path, options = {}) {
  const response = await fetch(apiBase + path, { ...options, cache: 'no-store', signal: AbortSignal.timeout(15000) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Попробуй ещё раз.');
  return data;
}

function errorText(error) {
  return english[error.message] ? translate(error.message) : translate('Попробуй ещё раз.');
}

promoInput.addEventListener('input', () => {
  ++promoVersion;
  appliedPromo = null;
  promoHint.textContent = '';
  applyPromo.disabled = false;
  update();
});

applyPromo.addEventListener('click', async () => {
  const code = promoInput.value.trim();
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(code)) {
    promoHint.textContent = translate(code ? promoError : 'Введи промокод.');
    return;
  }
  if (!telegram?.initData) {
    promoHint.textContent = translate('Открой Mini App в Telegram, чтобы применить промокод.');
    return;
  }
  const version = ++promoVersion;
  applyPromo.disabled = true;
  try {
    const result = await request('/api/promo?' + new URLSearchParams({ code: code.toUpperCase() }), { headers: headers() });
    if (version !== promoVersion) return;
    appliedPromo = result;
    promoHint.textContent = translate('Промокод применён.');
  } catch (error) {
    if (version !== promoVersion) return;
    appliedPromo = null;
    promoHint.textContent = errorText(error);
  } finally {
    if (version === promoVersion) {
      applyPromo.disabled = false;
      update();
    }
  }
});

function renderAdminCodes() {
  const rows = adminCodes.filter(entry => entry.enabled).map(entry => {
    const row = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = entry.code + ' · ' + number.format(entry.fee_bps / 100) + '%';
    const details = document.createElement('small');
    details.textContent = [translate('Использовано') + ' ' + number.format(entry.uses) + (entry.max_uses === null ? '' : '/' + number.format(entry.max_uses)),
      entry.expires_at === null ? translate('Без срока') : date.format(entry.expires_at)].join(' · ');
    row.append(title, details);
    const limitForm = document.createElement('form');
    limitForm.className = 'promo-user-limit-form';
    const label = document.createElement('label');
    const limit = document.createElement('input');
    limit.id = 'user-limit-' + entry.code;
    limit.type = 'number';
    limit.min = '1';
    limit.step = '1';
    limit.value = entry.max_uses_per_user ?? '';
    limit.placeholder = translate('Без лимита');
    limit.disabled = adminBusy;
    label.htmlFor = limit.id;
    label.textContent = translate('Лимит на пользователя');
    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'order-delete';
    save.textContent = translate('Сохранить лимит');
    save.disabled = adminBusy;
    limitForm.append(label, limit, save);
    limitForm.addEventListener('submit', event => {
      event.preventDefault();
      void saveAdminPromo({ action: 'set-user-limit', code: entry.code, maxUsesPerUser: limit.value ? Number(limit.value) : null });
    });
    row.append(limitForm);
    const disable = document.createElement('button');
    disable.type = 'button';
    disable.className = 'order-delete';
    disable.textContent = translate('Отключить');
    disable.disabled = adminBusy;
    disable.addEventListener('click', () => saveAdminPromo({ action: 'disable', code: entry.code }));
    row.append(disable);
    return row;
  });
  promoCodes.replaceChildren(...rows);
}

async function loadAdminCodes() {
  try {
    const data = await request('/api/promo-admin', { headers: headers() });
    adminCodes = data.codes;
    renderAdminCodes();
  } catch (error) {
    adminStatus.textContent = errorText(error);
  }
}

async function saveAdminPromo(data) {
  if (adminBusy) return;
  adminBusy = true;
  promoForm.querySelector('button').disabled = true;
  renderAdminCodes();
  adminStatus.textContent = '';
  try {
    await request('/api/promo-admin', {
      method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    if (data.action === 'create') {
      promoForm.reset();
      checkPromoName();
    }
    if (data.action === 'disable') {
      adminCodes = adminCodes.filter(entry => entry.code !== data.code);
      renderAdminCodes();
      checkPromoName();
      if (appliedPromo?.code === data.code) {
        appliedPromo = null;
        promoInput.value = '';
        promoHint.textContent = '';
        update();
      }
    }
    await loadAdminCodes();
  } catch (error) {
    adminStatus.textContent = errorText(error);
  } finally {
    adminBusy = false;
    promoForm.querySelector('button').disabled = false;
    renderAdminCodes();
  }
}

function checkPromoName() {
  const version = ++promoNameCheck;
  clearTimeout(promoNameTimer);
  promoNameStatus.textContent = '';
  const raw = newPromo.value.trim();
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(raw)) return;
  promoNameTimer = setTimeout(async () => {
    try {
      const { available } = await request('/api/promo-admin?' + new URLSearchParams({ code: raw.toUpperCase() }), { headers: headers() });
      if (version === promoNameCheck) {
        promoNameStatus.textContent = translate(available ? 'Название доступно.' : 'Такой промокод уже существует.');
      }
    } catch {
      if (version === promoNameCheck) promoNameStatus.textContent = translate('Не удалось проверить название.');
    }
  }, 300);
}

newPromo.addEventListener('input', checkPromoName);
promoExpiry.addEventListener('input', () => {
  if (/^\d{5,}-/.test(promoExpiry.value)) {
    promoExpiry.value = promoExpiry.value.replace(/^(\d{4})\d+(?=-)/, '$1');
  }
});

promoForm.addEventListener('submit', event => {
  event.preventDefault();
  const expiry = promoExpiry.value;
  const limit = promoForm.querySelector('#promo-limit').value;
  const limitPerUser = promoForm.querySelector('#promo-user-limit').value;
  void saveAdminPromo({
    action: 'create',
    code: promoForm.querySelector('#new-promo').value.trim().toUpperCase(),
    feeBps: Math.round(Number(promoForm.querySelector('#promo-fee').value) * 100),
    expiresAt: expiry ? new Date(expiry).getTime() : null,
    maxUses: limit ? Number(limit) : null,
    maxUsesPerUser: limitPerUser ? Number(limitPerUser) : null,
  });
});

function headers() {
  return { 'X-Telegram-Init-Data': telegram.initData };
}

function changeAmount() {
  if (config && !offline) status.textContent = '';
  update();
}

rub.addEventListener('input', changeAmount);
for (const button of document.querySelectorAll('[data-rub]')) {
  button.addEventListener('click', () => {
    rub.value = button.dataset.rub;
    changeAmount();
  });
}

async function showTab(tab) {
  if (tab !== 'kyc') {
    stopKycCamera();
    clearKycPhoto();
    cameraHint = '';
  }
  if (tab === 'admin' && promoAdminButton.hidden) return;
  const generation = ++historyGeneration;
  clearTimeout(refreshTimer);
  calculator.hidden = tab !== 'exchange';
  historyPanel.hidden = tab !== 'history';
  promoAdmin.hidden = tab !== 'admin';
  supportPanel.hidden = tab !== 'support';
  kycPanel.hidden = tab !== 'kyc';
  if (tab === 'kyc') renderKyc();
  exchangeButton.setAttribute('aria-pressed', String(tab === 'exchange'));
  historyButton.setAttribute('aria-pressed', String(tab === 'history'));
  promoAdminButton.setAttribute('aria-pressed', String(tab === 'admin'));
  supportButton.setAttribute('aria-pressed', String(tab === 'support'));
  clearHistory.disabled = true;
  if (tab === 'admin') return openAdminSlide(adminSlide);
  document.querySelector('#kyc-queue').replaceChildren();
  if (tab !== 'history') return;
  if (!telegram?.initData) {
    historyStatus.textContent = translate('История доступна при запуске из Telegram.');
    return;
  }
  historyStatus.textContent = translate('Загружаем заявки…');
  orders.replaceChildren();
  await refreshHistory(generation);
}

async function refreshHistory(generation) {
  try {
    const { orders: entries } = await request('/api/orders', { headers: headers() });
    if (generation !== historyGeneration) return;
    const rows = [];
    for (const entry of entries) {
      const row = document.createElement('li');
      const amount = document.createElement('strong');
      const details = document.createElement('small');
      const state = document.createElement('span');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'order-delete';
      remove.textContent = translate('Удалить заявку');
      remove.addEventListener('click', () => removeHistory(entry.id));
      const sourceCurrency = entry.currency || 'RUB';
      state.className = 'order-status';
      amount.textContent = number.format(entry.rub) + ' ' + sourceCurrency + ' → ' + number.format(entry.vnd) + ' ₫';
      details.textContent = date.format(entry.created);
      if (entry.feeKopecks != null) details.textContent += translate(' · комиссия ') + currency.format(entry.feeKopecks / 100) + ' ' + sourceCurrency;
      state.textContent = translate(statusLabels[entry.status] || statusLabels.legacy);
      row.append(amount, state, details);
      if (entry.promoCode) {
        const promo = document.createElement('span');
        promo.className = 'order-promo';
        promo.textContent = translate('Промокод') + ' · ' + entry.promoCode;
        row.append(promo);
      }
      if (entry.events?.length > 1) {
        const timeline = document.createElement('ol');
        timeline.className = 'timeline';
        for (const event of entry.events) {
          const item = document.createElement('li');
          item.textContent = translate(statusLabels[event.status] || statusLabels.legacy);
          timeline.append(item);
        }
        row.append(timeline);
      }
      row.append(remove);
      rows.push(row);
    }
    orders.replaceChildren(...rows);
    clearHistory.disabled = !entries.length || deleting;
    historyStatus.textContent = entries.length ? '' : translate('Заявок пока нет.');
    if (entries.some(entry => entry.terminal === false)) {
      refreshTimer = setTimeout(() => refreshHistory(generation), 2000);
    }
  } catch (error) {
    if (generation === historyGeneration) historyStatus.textContent = language.value === 'en' ? (english[error.message] || translate('Попробуй ещё раз.')) : error.message;
  }
}

async function removeHistory(id) {
  if (deleting || !telegram?.initData) return;
  const message = translate(id ? 'Удалить эту заявку?' : 'Удалить всю историю заявок?');
  const confirm = telegram?.isVersionAtLeast?.('6.2') && telegram.showConfirm
    ? callback => telegram.showConfirm(message, callback)
    : callback => callback(window.confirm(message));
  deleting = true;
  try {
    if (!await new Promise(resolve => confirm(resolve))) return;
    clearTimeout(refreshTimer);
    ++historyGeneration;
    const params = new URLSearchParams(id ? { id } : { all: '1' });
    await request('/api/orders?' + params, { method: 'DELETE', headers: headers() });
  } catch {
    if (!document.querySelector('#history').hidden) {
      await showTab('history');
      historyStatus.textContent = translate('Не удалось удалить заявки.');
    }
    return;
  } finally {
    deleting = false;
    clearHistory.disabled = !orders.children.length;
  }
  if (!historyPanel.hidden) await showTab('history');
}

clearHistory.addEventListener('click', () => removeHistory());
exchangeButton.addEventListener('click', () => showTab('exchange'));
historyButton.addEventListener('click', () => showTab('history'));
promoAdminButton.addEventListener('click', () => showTab('admin'));

const adminPromoSlide = document.querySelector('#admin-promos');
const adminKycSlide = document.querySelector('#admin-kyc');
const adminPromoTab = document.querySelector('#admin-promos-tab');
const adminKycTab = document.querySelector('#admin-kyc-tab');
const adminKycStatus = document.querySelector('#admin-kyc-status');
const kycQueue = document.querySelector('#kyc-queue');
let adminSlide = 'promos';
let queueVersion = 0;

function openAdminSlide(slide) {
  adminSlide = slide;
  const documents = slide === 'kyc';
  adminPromoSlide.hidden = documents;
  adminKycSlide.hidden = !documents;
  adminPromoTab.setAttribute('aria-pressed', String(!documents));
  adminKycTab.setAttribute('aria-pressed', String(documents));
  if (documents) return loadKycQueue();
  ++queueVersion;
  kycQueue.replaceChildren();
  return loadAdminCodes();
}

adminPromoTab.addEventListener('click', () => openAdminSlide('promos'));
adminKycTab.addEventListener('click', () => openAdminSlide('kyc'));
document.querySelector('#reload-kyc').addEventListener('click', loadKycQueue);
let adminTouch;
promoAdmin.addEventListener('touchstart', event => {
  const touch = event.touches[0];
  adminTouch = event.touches.length === 1 && !event.target.closest('button, input, textarea, img')
    ? { x: touch.clientX, y: touch.clientY } : null;
}, { passive: true });
promoAdmin.addEventListener('touchend', event => {
  if (!adminTouch) return;
  const x = event.changedTouches[0].clientX - adminTouch.x;
  const y = event.changedTouches[0].clientY - adminTouch.y;
  adminTouch = null;
  if (Math.abs(x) < 55 || Math.abs(x) < 1.5 * Math.abs(y)) return;
  const target = x < 0 ? 'kyc' : 'promos';
  if (target !== adminSlide) void openAdminSlide(target);
}, { passive: true });
promoAdmin.addEventListener('touchcancel', () => { adminTouch = null; });

function kycControl(tag, label) {
  const element = document.createElement(tag);
  element.textContent = translate(label);
  if (tag === 'button') element.type = 'button';
  return element;
}

function renderKycRequest(entry) {
  const item = document.createElement('li');
  const photos = document.createElement('div');
  photos.className = 'kyc-admin-photos';
  const load = kycControl('button', 'Показать фото');
  const reason = document.createElement('textarea');
  reason.maxLength = 500;
  reason.rows = 3;
  reason.placeholder = translate('Пояснение для пользователя');
  reason.setAttribute('aria-label', reason.placeholder);
  const actions = document.createElement('div');
  actions.className = 'kyc-admin-actions';
  actions.hidden = true;
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  load.addEventListener('click', async () => {
    load.disabled = true;
    try {
      const data = await request('/api/kyc-admin?' + new URLSearchParams({ id: entry.id }), { headers: headers() });
      if (!item.isConnected) return;
      for (const [kind, label] of [['passport', 'Паспорт'], ['selfie', 'Селфи']]) {
        const photo = document.createElement('img');
        photo.alt = translate(label);
        photo.src = 'data:image/jpeg;base64,' + data[kind];
        photos.append(photo);
      }
      load.hidden = true;
      actions.hidden = false;
    } catch {
      note.textContent = translate('Не удалось загрузить фото. Обнови список.');
      load.disabled = false;
    }
  });
  actions.append(reason);
  const retryKind = document.createElement('select');
  retryKind.setAttribute('aria-label', translate('Что переснять'));
  for (const [value, label] of [['both', 'Паспорт и селфи'], ['passport', 'Только паспорт'], ['selfie', 'Только селфи']]) {
    const option = kycControl('option', label);
    option.value = value;
    retryKind.append(option);
  }
  actions.append(retryKind);
  for (const [status, label] of [['approved', 'Подтвердить'], ['rejected', 'Отклонить'], ['retry', 'Запросить снова']]) {
    const button = kycControl('button', label);
    button.addEventListener('click', async () => {
      const explanation = reason.value.trim();
      if (!explanation) {
        note.textContent = translate('Укажи пояснение для пользователя.');
        reason.focus();
        return;
      }
      const controls = actions.querySelectorAll('button, textarea, select');
      for (const control of controls) control.disabled = true;
      try {
        await request('/api/kyc-admin', {
          method: 'POST',
          headers: { ...headers(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: entry.id, status, reason: explanation, retryKind: retryKind.value }),
        });
        if (item.isConnected) void loadKycQueue();
      } catch (error) {
        note.textContent = errorText(error);
        for (const control of controls) control.disabled = false;
      }
    });
    actions.append(button);
  }
  const ocrLabels = {
    matched: 'OCR: контрольные цифры совпали',
    unreadable: 'OCR: строки не прочитаны или не совпали контрольные цифры',
    unavailable: 'OCR: автоматическая проверка недоступна',
  };
  item.append(kycControl('strong', 'Telegram ID ' + entry.user_id),
    kycControl('small', ocrLabels[entry.ocr_result] || 'OCR: результат отсутствует'), load, photos, actions, note);
  return item;
}

async function loadKycQueue() {
  const version = ++queueVersion;
  kycQueue.replaceChildren();
  adminKycStatus.textContent = translate('Загружаем проверки…');
  try {
    const { queue } = await request('/api/kyc-admin', { headers: headers() });
    if (version !== queueVersion || promoAdmin.hidden || adminKycSlide.hidden) return;
    kycQueue.replaceChildren(...queue.map(renderKycRequest));
    adminKycStatus.textContent = queue.length ? '' : translate('Нет документов на проверке.');
  } catch {
    if (version === queueVersion) adminKycStatus.textContent = translate('Не удалось загрузить проверки.');
  }
}
supportButton.addEventListener('click', () => showTab('support'));
kycBack.addEventListener('click', () => showTab('exchange'));
kycSupport.addEventListener('click', () => showTab('support'));

function renderKyc() {
  const selfie = kycState === 'selfie';
  const processing = ['reading', 'saving', 'recognized', 'saveError', 'pending', 'rejected'].includes(kycState);
  kycStep.textContent = translate(selfie ? '2 из 2 · Селфи' : '1 из 2 · Паспорт');
  kycInstruction.textContent = translate(selfie
    ? 'Помести лицо в овал и посмотри прямо в камеру.'
    : 'Сними разворот с фото горизонтально. Для загранпаспорта и паспорта РФ обе строки внизу должны быть видны целиком.');
  const statusLabel = verification && ['pending', 'rejected', 'recognized'].includes(kycState)
    ? kycLabels[verification.status] : kycStatuses[kycState];
  kycStatus.textContent = translate(cameraHint || statusLabel);
  document.querySelector('#kyc-refresh').hidden = !verification;
  document.querySelector('#kyc-privacy').hidden = ['recognized', 'pending', 'rejected'].includes(kycState);
  kycBack.textContent = translate(kycState === 'recognized' ? 'Продолжить обмен' : 'К обмену');
  kycSupport.hidden = kycState !== 'review';
  kycRetrySave.hidden = kycState !== 'saveError';
  kycManual.hidden = !passportUpload || previewReady || Boolean(cameraStream) || !['review', 'error'].includes(kycState);
  kycViewfinder.dataset.kind = selfie ? 'selfie' : 'passport';
  kycCameraStep.textContent = kycStep.textContent;
  kycCameraInstruction.textContent = kycInstruction.textContent;
  if (cameraStream && !kycViewfinder.open) kycViewfinder.showModal();
  kycPreview.hidden = !previewReady;
  kycOpenCamera.hidden = processing || previewReady || Boolean(cameraStream);
  kycOpenCamera.disabled = cameraOpening;
  kycTakePhoto.disabled = !kycVideo.videoWidth;
  kycConfirmPhoto.hidden = !previewReady;
  kycRetake.hidden = !previewReady;
  kycPick.hidden = processing || previewReady || Boolean(cameraStream) || cameraOpening;
}

function stopKycCamera() {
  ++cameraVersion;
  cameraOpening = false;
  cameraStream?.getTracks().forEach(track => track.stop());
  cameraStream = null;
  kycVideo.srcObject = null;
  clearInterval(cameraQualityTimer);
  liveQuality.textContent = '';
  if (kycViewfinder.open) kycViewfinder.close();
}

function clearKycPhoto() {
  previewReady = false;
  kycPreview.width = 1;
  kycPreview.height = 1;
}

async function openKycCamera() {
  const version = ++cameraVersion;
  cameraHint = '';
  cameraOpening = true;
  renderKyc();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: kycState === 'selfie' ? 'user' : 'environment' } },
      audio: false,
    });
    if (version !== cameraVersion || kycPanel.hidden) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    cameraStream = stream;
    kycVideo.srcObject = stream;
    cameraQualityTimer = setInterval(() => {
      if (kycVideo.readyState < 2) return;
      const hint = photoQualityHint(kycVideo, kycVideo.videoWidth, kycVideo.videoHeight);
      liveQuality.textContent = hint ? translate(hint) : '';
    }, 800);
  } catch {
    if (version === cameraVersion) cameraHint = 'Камера недоступна. Можно выбрать фото.';
  } finally {
    if (version === cameraVersion) {
      cameraOpening = false;
      renderKyc();
    }
  }
}

function photoQualityHint(source, width, height) {
  if (!qualityContext || !width || !height) return '';
  const { width: size } = qualityCanvas;
  const sample = Math.min(width, height) * .65;
  qualityContext.drawImage(source, (width - sample) / 2, (height - sample) / 2, sample, sample, 0, 0, size, size);
  const { data } = qualityContext.getImageData(0, 0, size, size);
  const luminance = new Float32Array(size * size);
  let total = 0;
  let glare = 0;
  for (let i = 0; i < luminance.length; i++) {
    const pixel = i * 4;
    const brightness = data[pixel] * .299 + data[pixel + 1] * .587 + data[pixel + 2] * .114;
    luminance[i] = brightness;
    total += brightness;
    glare += Number(brightness > 248);
  }
  if (total / luminance.length < 54) return 'Слишком темно. Добавь света.';
  if (glare / luminance.length > .32) return 'Сильный засвет. Убери блики.';
  let edges = 0;
  for (let row = 1; row < size - 1; row++) {
    for (let col = 1; col < size - 1; col++) {
      const i = row * size + col;
      edges += Math.abs(4 * luminance[i] - luminance[i - 1] - luminance[i + 1] - luminance[i - size] - luminance[i + size]);
    }
  }
  return edges / ((size - 2) ** 2) < 4 ? 'Мало резких деталей. Держи камеру ровно и дождись фокуса.' : '';
}

function previewKycPhoto(source, width, height) {
  const scale = Math.min(1, 2000 / Math.max(width, height));
  kycPreview.width = Math.max(1, Math.round(width * scale));
  kycPreview.height = Math.max(1, Math.round(height * scale));
  kycPreview.getContext('2d').drawImage(source, 0, 0, kycPreview.width, kycPreview.height);
  cameraHint = photoQualityHint(kycPreview, kycPreview.width, kycPreview.height);
  previewReady = true;
}

kycOpenCamera.addEventListener('click', openKycCamera);
document.querySelector('#kyc-close-camera').addEventListener('click', () => {
  stopKycCamera();
  renderKyc();
  kycOpenCamera.focus();
});
kycViewfinder.addEventListener('cancel', event => {
  event.preventDefault();
  document.querySelector('#kyc-close-camera').click();
});
kycVideo.addEventListener('loadedmetadata', renderKyc);
kycTakePhoto.addEventListener('click', () => {
  if (!cameraStream || !kycVideo.videoWidth) return;
  previewKycPhoto(kycVideo, kycVideo.videoWidth, kycVideo.videoHeight);
  stopKycCamera();
  renderKyc();
});
kycRetake.addEventListener('click', () => {
  clearKycPhoto();
  renderKyc();
  void openKycCamera();
});
window.addEventListener('pagehide', () => {
  stopKycCamera();
  clearKycPhoto();
});

async function savePassportScan() {
  cameraHint = '';
  kycState = 'saving';
  passportPhoto.disabled = true;
  renderKyc();
  try {
    const { verification: record } = await request('/api/kyc', {
      method: 'POST',
      headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ passport: passportUpload, selfie: selfieUpload, ocrResult: passportOcrResult }),
    });
    if (!record) throw new Error('Missing verification');
    passportUpload = selfieUpload = null;
    passportOcrResult = 'unknown';
    applyVerification(record);
    kycState = record.status === 'approved' ? 'recognized' : record.status;
  } catch {
    kycState = 'saveError';
  } finally {
    passportPhoto.disabled = false;
    renderKyc();
  }
}

kycRetrySave.addEventListener('click', savePassportScan);
kycManual.addEventListener('click', () => {
  if (!passportUpload) return;
  kycState = 'selfie';
  cameraHint = '';
  if (verification?.status === 'retry' && verification.retry_kind === 'passport') {
    void savePassportScan();
    return;
  }
  renderKyc();
});

async function previewSelectedPhoto(file, version) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch {}
  if (bitmap) {
    try {
      if (version === cameraVersion && !kycPanel.hidden) previewKycPhoto(bitmap, bitmap.width, bitmap.height);
    } finally { bitmap.close(); }
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (version === cameraVersion && !kycPanel.hidden) previewKycPhoto(image, image.naturalWidth, image.naturalHeight);
  } finally { URL.revokeObjectURL(url); }
}

passportPhoto.addEventListener('change', async () => {
  const file = passportPhoto.files[0];
  passportPhoto.value = '';
  if (!file) return;
  if (file.size > 12 * 1024 * 1024) {
    cameraHint = kycStatuses.file;
    renderKyc();
    return;
  }
  const version = cameraVersion;
  try {
    await previewSelectedPhoto(file, version);
  } catch {
    if (version === cameraVersion) cameraHint = 'Формат фото не открылся. Выбери JPEG или PNG либо сними паспорт камерой.';
  }
  renderKyc();
});

kycConfirmPhoto.addEventListener('click', async () => {
  if (!previewReady) return;
  cameraHint = '';
  if (kycState === 'selfie') {
    selfieUpload = kycPreview.toDataURL('image/jpeg', .78).split(',')[1];
    clearKycPhoto();
    await savePassportScan();
    return;
  }
  const photo = new Promise(resolve => kycPreview.toBlob(resolve, 'image/png'));
  passportUpload = kycPreview.toDataURL('image/jpeg', .78).split(',')[1];
  previewReady = false;
  kycState = 'reading';
  renderKyc();
  try {
    const image = await photo;
    clearKycPhoto();
    const { scanPassport } = await import('./passport-ocr.mjs?v=4');
    const recognized = await scanPassport(image) === 'recognized';
    passportOcrResult = recognized ? 'matched' : 'unreadable';
    if (recognized && verification?.status === 'retry' && verification.retry_kind === 'passport') {
      await savePassportScan();
      return;
    }
    kycState = recognized ? 'selfie' : 'review';
  } catch {
    passportOcrResult = 'unavailable';
    kycState = 'error';
  }
  renderKyc();
});
contactSupport.addEventListener('click', event => {
  if (!telegram?.openTelegramLink) return;
  event.preventDefault();
  telegram.openTelegramLink(contactSupport.href);
});

const questions = [
  ['Как работает тестовая заявка?', 'Создай заявку в разделе «Обмен». Её статус появится в разделе «Мои заявки» и обновится автоматически.'],
  ['Можно ли сейчас оплатить заявку?', 'Сейчас VND BRO работает в демо-режиме. Оплата и реальные переводы отключены.'],
  ['Где посмотреть допустимые суммы?', 'Диапазон указан под полем «Отдаёшь». Он меняется при выборе RUB или USD.'],
  ['Как применить промокод?', 'Открой поле «Ввести промокод», введи код и нажми «Применить». Если код доступен, калькулятор пересчитает комиссию.'],
  ['Что делать, если статус не меняется?', 'Открой «Мои заявки» заново. Если статус всё ещё не обновляется, обратись в поддержку и укажи валюту, сумму и время создания заявки.'],
];

function renderSupport() {
  supportQuestions.replaceChildren(...questions.map(([question, answer]) => {
    const button = document.createElement('button');
    button.type = 'button';
    const label = document.createElement('span');
    label.textContent = translate(question);
    const arrow = document.createElement('span');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '›';
    button.append(label, arrow);
    button.addEventListener('click', () => {
      supportAnswerTitle.textContent = translate(question);
      supportAnswerText.textContent = translate(answer);
      supportAnswer.showModal();
    });
    return button;
  }));
}

function renderGuide(direction = 0) {
  const [title, description] = guidePages[guidePage];
  guideStep.textContent = translate('Шаг') + ' ' + (guidePage + 1) + ' / ' + guidePages.length;
  guideTitle.textContent = translate(title);
  guideDescription.textContent = translate(description);
  guidePrevious.hidden = guidePage === 0;
  guideNext.textContent = translate(guidePage === guidePages.length - 1 ? 'Начать' : 'Дальше');
  for (const [index, dot] of [...guideDots].entries()) {
    dot.classList.toggle('current', index === guidePage);
  }
  guideAnimation?.cancel();
  if (direction && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    guideAnimation = guideSlide.animate(
      [{ opacity: .2, transform: 'translateX(' + (direction * 22) + 'px)' }, { opacity: 1, transform: 'translateX(0)' }],
      { duration: 320, easing: 'cubic-bezier(.25, .55, .35, 1)' },
    );
  }
}

function openGuide() {
  guidePage = 0;
  renderGuide();
  if (!guide.open) guide.showModal();
  guideNext.focus();
}

document.querySelector('#open-guide').addEventListener('click', openGuide);
document.querySelector('#guide-skip').addEventListener('click', () => guide.close());
guidePrevious.addEventListener('click', () => {
  if (!guidePage) return;
  guidePage--;
  renderGuide(-1);
  if (!guidePage) guideNext.focus();
});
guideNext.addEventListener('click', () => {
  if (guidePage === guidePages.length - 1) {
    guide.close();
    return;
  }
  guidePage++;
  renderGuide(1);
});
guide.addEventListener('close', () => {
  guideAnimation?.cancel();
  try { localStorage.setItem(guideStorageKey, 'seen'); } catch {}
});

supportAnswer.addEventListener('click', event => {
  if (event.target !== supportAnswer) return;
  const rect = supportAnswer.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
    supportAnswer.close();
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (update() === null || busy || offline) return;
  if (!telegram?.initData) {
    status.textContent = translate('Открой Mini App в Telegram, чтобы сохранить заявку.');
    return;
  }
  await passportStatusLoad;
  const amount = update();
  if (amount === null || busy || calculator.hidden) return;
  if (kycState !== 'recognized') {
    await showTab('kyc');
    kycPanel.scrollIntoView({ block: 'start' });
    return;
  }
  const rawPromo = promoInput.value.trim();
  if (!/^[A-Za-z0-9_-]{0,32}$/.test(rawPromo)) {
    promoInput.closest('details').open = true;
    promoInput.focus();
    status.textContent = translate(promoError);
    return;
  }
  const promoCode = rawPromo.toUpperCase() || null;
  if (promoCode && appliedPromo?.code !== promoCode) {
    promoInput.closest('details').open = true;
    promoHint.textContent = translate('Сначала нажми «Применить».');
    return;
  }
  if (pending?.amount !== amount || pending.currency !== source.value || pending.promoCode !== promoCode) {
    pending = { amount, currency: source.value, promoCode, requestId: crypto.randomUUID() };
  }
  busy = true;
  submit.textContent = translate('Сохраняем…');
  update();
  try {
    await request('/api/orders', {
      method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify(pending),
    });
    pending = null;
    status.textContent = translate('Тестовая заявка создана.');
    await showTab('history');
  } catch (error) {
    if (error.message === promoUnavailable) {
      appliedPromo = null;
      promoHint.textContent = translate(promoUnavailable);
    }
    status.textContent = language.value === 'en' ? (english[error.message] || translate('Попробуй ещё раз.')) : error.message;
  } finally {
    busy = false;
    submit.textContent = translate('Создать тестовую заявку');
    update();
  }
});

async function loadConfig() {
  try {
    const deployment = await fetch('deployment.json', { cache: 'no-store' });
    if (deployment.ok) {
      const { apiOrigin, supportUrl } = await deployment.json();
      if (typeof supportUrl === 'string' && /^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}$/.test(supportUrl)) {
        contactSupport.href = supportUrl;
        contactSupport.hidden = false;
      }
      if (apiOrigin) {
        const url = new URL(apiOrigin);
        if (url.protocol !== 'https:' || url.origin !== apiOrigin) throw new Error();
        apiBase = url.origin;
      }
    }
    config = await request('/config.json');
    if (!Number.isInteger(config.feeBps)) throw new Error();
    if (telegram?.initData) {
      passportStatusLoad = refreshVerification();
      setInterval(() => { if (!document.hidden) void refreshVerification(); }, 8000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshVerification(); });
    }
    source.options[1].disabled = !config.currencies?.USD;
    if (source.options[1].disabled) source.value = 'RUB';
    renderQuote();
    if (telegram?.initData) {
      request('/api/promo', { headers: headers() })
        .then(({ canManage }) => { promoAdminButton.hidden = !canManage; })
        .catch(() => {});
    }
  } catch {
    offline = true;
    config = { feeBps: 125, currencies: {
      RUB: { rate: 302, min: 100, max: 1000000 },
      USD: { rate: 25000, min: 1, max: 10000 },
    } };
    source.options[1].disabled = false;
    status.textContent = translate('Калькулятор работает в демо. Заявки временно недоступны.');
    renderQuote();
  }
}


const language = document.querySelector('#language');
const english = {
  "Что переснять": "What to retake",
  "Паспорт и селфи": "Passport and selfie",
  "Только паспорт": "Passport only",
  "Только селфи": "Selfie only",
  "OCR: контрольные цифры совпали": "OCR: check digits matched",
  "OCR: строки не прочитаны или не совпали контрольные цифры": "OCR: lines unreadable or check digits did not match",
  "OCR: автоматическая проверка недоступна": "OCR: automatic reading unavailable",
  "OCR: результат отсутствует": "OCR: no result recorded",
  "Слишком темно. Добавь света.": "Too dark. Add more light.",
  "Сильный засвет. Убери блики.": "Too much glare. Change the lighting.",
  "Мало резких деталей. Держи камеру ровно и дождись фокуса.": "Low detail. Hold the camera steady and wait for focus.",
  "Продолжить с ручной проверкой": "Continue with manual review",
  "Не удалось отправить фото на проверку. Попробуй ещё раз.": "Could not submit the photos for review. Try again.",
  "Не удалось сверить паспортные строки. Можно переснять паспорт или отправить его на ручную проверку.": "The passport lines could not be checked. Retake the photo or send it for manual review.",
  "Выбери изображение размером до 12 МБ.": "Choose an image up to 12 MB.",
  "Автоматическое чтение недоступно. Можно продолжить с ручной проверкой.": "Automatic reading is unavailable. You can continue with manual review.",
  "Формат фото не открылся. Выбери JPEG или PNG либо сними паспорт камерой.": "This image could not be opened. Choose a JPEG or PNG, or use the camera.",
  "Документы KYC": "KYC documents",
  "Обновить список": "Refresh list",
  "Обновить статус": "Refresh status",
  "Документы на проверке": "Documents under review",
  "Верификация подтверждена": "Verification approved",
  "Верификация отклонена": "Verification rejected",
  "Нужно отправить документы заново": "Please resubmit your documents",
  "Подтверждённые фото отправляются администратору для ручной проверки.": "Confirmed photos are sent to an administrator for manual review.",
  "Не удалось обновить статус проверки.": "Could not refresh verification status.",
  "Показать фото": "View photos",
  "Паспорт": "Passport",
  "Селфи": "Selfie",
  "Пояснение для пользователя": "Explanation for the user",
  "Не удалось загрузить фото. Обнови список.": "Could not load the photos. Refresh the list.",
  "Подтвердить": "Approve",
  "Отклонить": "Reject",
  "Запросить снова": "Request resubmission",
  "Укажи пояснение для пользователя.": "Enter an explanation for the user.",
  "Загружаем проверки…": "Loading verifications…",
  "Нет документов на проверке.": "No documents awaiting review.",
  "Не удалось загрузить проверки.": "Could not load verifications.",
  "Проверка уже обработана.": "This verification has already been reviewed.",
  "Сначала пройди проверку документов.": "Complete document verification first.",
  "Как пользоваться": "How it works",
  "Пропустить": "Skip",
  "Назад": "Back",
  "Дальше": "Next",
  "Начать": "Get started",
  "Шаг": "Step",
  "Начни с расчёта": "Start with a quote",
  "Выбери RUB или USD и введи сумму. Сразу увидишь, сколько донгов получится после комиссии. Если есть промокод, примени его здесь же.": "Choose RUB or USD and enter an amount. You'll see how much VND you would receive after fees. You can apply a promo code here too.",
  "Проверь паспорт": "Scan your passport",
  "При первой тестовой заявке откроется проверка. Рамка поможет сделать снимок паспорта, а овал — селфи. Фото обрабатываются на устройстве.": "Your first test order opens the scan. Use the frame for your passport and the oval for a selfie. Photos are processed on your device.",
  "Следи за заявкой": "Track your order",
  "Статус появится в разделе «Мои заявки». Если возникнет вопрос, открой «Поддержку». Сейчас доступны тестовые заявки.": "See your status under My orders. Open Support if you have a question. Test orders are currently available.",
  "1 из 2 · Паспорт": "1 of 2 · Passport",
  "2 из 2 · Селфи": "2 of 2 · Selfie",
  "Помести лицо в овал и посмотри прямо в камеру.": "Center your face in the oval and look straight at the camera.",
  "Сними разворот с фото горизонтально. Для загранпаспорта и паспорта РФ обе строки внизу должны быть видны целиком.": "Photograph the photo page horizontally. Keep both lines at the bottom fully visible on international and Russian domestic passports.",
  "Селфи остаётся на устройстве. Сверка лица пока не выполняется.": "The selfie stays on this device. Face matching is not enabled.",
  "Открыть камеру": "Open camera",
  "Сделать снимок": "Take photo",
  "Продолжить": "Continue",
  "Переснять": "Retake",
  "Выбрать фото": "Choose photo",
  "Камера недоступна. Можно выбрать фото.": "Camera unavailable. You can choose a photo instead.",
  "Не удалось открыть фото. Попробуй другой снимок.": "Could not open this photo. Try a different one.",
  "Сохраняем статус проверки…": "Saving scan status…",
  "Строка распознана, но статус сохранить не удалось. Попробуй сохранить ещё раз.": "The scan succeeded, but the status could not be saved. Try saving again.",
  "Повторить сохранение": "Retry saving",
  "Верификация личности": "Identity verification",
  "Выбери фото страницы загранпаспорта с двумя строками внизу. Фото обрабатывается на твоём устройстве.": "Choose a photo of the passport page with two lines at the bottom. The photo is processed on your device.",
  "Фото паспорта": "Passport photo",
  "Проверка ещё не начата": "Verification not started",
  "Распознаём строки паспорта…": "Reading the passport lines…",
  "Контрольные цифры паспортной строки совпали. Подлинность требует отдельной проверки.": "Passport check digits match. Authenticity requires a separate check.",
  "Строки не удалось прочитать или сверить. Сделай более чёткое фото или обратись в поддержку.": "The lines could not be read or validated. Try a clearer photo or contact support.",
  "Выбери фото JPEG, PNG или WebP размером до 12 МБ.": "Choose a JPEG, PNG or WebP photo up to 12 MB.",
  "Не удалось запустить распознавание. Попробуй переоткрыть Mini App.": "Could not start recognition. Try reopening the Mini App.",
  "К обмену": "Back to exchange",
  "Продолжить обмен": "Continue exchange",
  "Админ-панель": "Admin panel",
  "Поддержка": "Support",
  "Связаться с поддержкой": "Contact support",
  "Частые вопросы": "Frequently asked questions",
  "Закрыть": "Close",
  "Как работает тестовая заявка?": "How does a test order work?",
  "Создай заявку в разделе «Обмен». Её статус появится в разделе «Мои заявки» и обновится автоматически.": "Create an order under Exchange. Its status appears in My orders and updates automatically.",
  "Можно ли сейчас оплатить заявку?": "Can I pay for an order?",
  "Сейчас VND BRO работает в демо-режиме. Оплата и реальные переводы отключены.": "VND BRO is currently in demo mode. Payments and live transfers are disabled.",
  "Где посмотреть допустимые суммы?": "Where can I see the amount limits?",
  "Диапазон указан под полем «Отдаёшь». Он меняется при выборе RUB или USD.": "The range is shown under You send and updates when you switch between RUB and USD.",
  "Как применить промокод?": "How do I use a promo code?",
  "Открой поле «Ввести промокод», введи код и нажми «Применить». Если код доступен, калькулятор пересчитает комиссию.": "Open Enter promo code, enter your code and select Apply. If the code is available, the calculator updates the fee.",
  "Что делать, если статус не меняется?": "What if my order status does not update?",
  "Открой «Мои заявки» заново. Если статус всё ещё не обновляется, обратись в поддержку и укажи валюту, сумму и время создания заявки.": "Reopen My orders. If the status still does not update, contact support with the currency, amount and time you created the order.",
  "Название доступно.": "Code is available.",
  "Не удалось проверить название.": "Could not check the code.",
  "Общий лимит применений": "Total usage limit",
  "Лимит на пользователя": "Limit per user",
  "Пусто — без лимита на пользователя.": "Leave blank for no per-user limit.",
  "Без лимита": "No limit",
  "Сохранить лимит": "Save limit",
  "Применить": "Apply",
  "Введи промокод.": "Enter a promo code.",
  "Открой Mini App в Telegram, чтобы применить промокод.": "Open the Mini App in Telegram to apply a promo code.",
  "Промокод применён.": "Promo code applied.",
  "Сначала нажми «Применить».": "Select Apply first.",
  [promoUnavailable]: "This promo code is invalid or no longer available.",
  "Промокоды": "Promo codes",
  "Код": "Code",
  "Итоговая комиссия, %": "Final fee, %",
  "Действует до (местное время)": "Expires at (local time)",
  "Лимит применений": "Usage limit",
  "Создать промокод": "Create promo code",
  "Отключить": "Disable",
  "Использовано": "Used",
  "Без срока": "No expiry",
  "Проверь параметры промокода.": "Check the promo code settings.",
  "Такой промокод уже существует.": "This promo code already exists.",
  "Не удалось обработать промокод.": "Could not process the promo code.",
  "Раздел доступен только администратору.": "This section is for administrators only.",
  "Ввести промокод": "Enter promo code",
  "Промокод": "Promo code",
  "В демо промокод сохраняется с заявкой.": "In demo mode, the code is saved with the order.",
  [promoError]: "Use up to 32 letters A–Z, digits, hyphens, or underscores.",
  "Очистить историю": "Clear history",
  "Удалить заявку": "Delete order",
  "Удалить эту заявку?": "Delete this order?",
  "Удалить всю историю заявок?": "Delete your entire order history?",
  "Не удалось удалить заявки.": "Could not delete orders.",
  "Калькулятор работает в демо. Заявки временно недоступны.": "The demo calculator is available. Orders are temporarily unavailable.",
  "Валюта отправления": "Source currency",
  "Обмен на донги": "Exchange to dong",
  "Демо-курс": "Demo rate",
  "Открой Mini App заново из Telegram.": "Reopen the Mini App from Telegram.",
  "Проверь сумму заявки.": "Check the order amount.",
  "Этот запрос уже сохранён с другими параметрами.": "This request was already saved with different details.",
  "Не удалось сохранить или загрузить заявку.": "Couldn’t save or load the order.",
  "Неверные данные заявки.": "Invalid order data.",
  "Выбери доступный демо-сценарий.": "Choose an available demo scenario.",
  "Метод недоступен.": "Method unavailable.",
  "Слишком большой запрос.": "Request too large.",
  "Рубли в донги": "Rubles to dong",
  "Посмотри, сколько получишь во Вьетнаме": "See how much you’ll receive in Vietnam.",
  "Обмен": "Exchange",
  "Мои заявки": "My orders",
  "Отдаёшь": "You send",
  "К получению после комиссии": "You receive after fees",
  "Загружаем демо-курс…": "Loading demo rate…",
  "Создать тестовую заявку": "Create test order",
  "Демо · реальные платежи отключены": "Demo · live payments disabled",
  "Разделы": "Sections",
  "Калькулятор обмена": "Exchange calculator",
  "Быстрый выбор суммы": "Preset amounts",
  "Язык": "Language",
  "Комиссия: ": "Fee: ",
  " · комиссия ": " · fee ",
  "История доступна при запуске из Telegram.": "Open the Mini App in Telegram to view your orders.",
  "Загружаем заявки…": "Loading orders…",
  "Заявок пока нет.": "No orders yet.",
  "Открой Mini App в Telegram, чтобы сохранить заявку.": "Open the Mini App in Telegram to save an order.",
  "Сохраняем…": "Saving…",
  "Тестовая заявка создана.": "Test order created.",
  "Курс недоступен": "Rate unavailable",
  "Не удалось связаться с сервером. Попробуй обновить страницу.": "Couldn’t reach the server. Try refreshing the page.",
  "Попробуй ещё раз.": "Please try again.",
  "Ожидает оплаты": "Awaiting payment",
  "Оплата подтверждена": "Payment confirmed",
  "Выплата в обработке": "Payout in progress",
  "Выплата завершена": "Payout complete",
  "Срок оплаты истёк": "Payment expired",
  "Выплата не прошла": "Payout failed",
  "Возврат завершён": "Refund complete",
  "Демо-заявка создана": "Demo order created"
};
const russian = Object.fromEntries(Object.entries(english).map(([ru, en]) => [en, ru]));

function translate(value) {
  return (language.value === 'en' ? english[value] : russian[value]) ?? value;
}

function renderLanguage() {
  renderKycEntry();
  document.documentElement.lang = language.value;
  const locale = language.value === 'en' ? 'en-US' : 'ru-RU';
  number = new Intl.NumberFormat(locale);
  date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  currency = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  for (const element of document.querySelectorAll('[data-copy]')) element.textContent = translate(element.dataset.copy);
  for (const element of document.querySelectorAll('[data-label]')) element.setAttribute('aria-label', translate(element.dataset.label));
  submit.textContent = translate(busy ? 'Сохраняем…' : 'Создать тестовую заявку');
  status.textContent = translate(status.textContent);
  promoHint.textContent = translate(promoHint.textContent);
  adminStatus.textContent = translate(adminStatus.textContent);
  promoNameStatus.textContent = translate(promoNameStatus.textContent);
  renderAdminCodes();
  renderSupport();
  renderKyc();
  if (guide.open) renderGuide();
  renderQuote();
  if (!historyPanel.hidden) void showTab('history');
}

const defaults = { RUB: [1000, 5000, 10000], USD: [10, 50, 100] };

function renderQuote() {
  syncCurrencyPicker();
  const selected = quoteFor();
  const rate = document.querySelector('#rate');
  rate.textContent = selected
    ? translate('Демо-курс') + ': 1 ' + source.value + ' = ' + number.format(selected.rate) + ' ₫'
    : translate(rate.textContent);
  document.querySelector('#limits').textContent = selected
    ? number.format(selected.min) + '–' + number.format(selected.max) + ' ' + source.value
    : '';
  for (const [index, button] of [...document.querySelectorAll('[data-rub]')].entries()) {
    const amount = defaults[source.value][index];
    button.dataset.rub = String(amount);
    button.textContent = number.format(amount) + ' ' + source.value;
  }
  update();
}

source.addEventListener('change', () => {
  rub.value = String(defaults[source.value][1]);
  if (!offline) status.textContent = '';
  renderQuote();
});

let savedLanguage;
try { savedLanguage = localStorage.getItem('vndbro-language'); } catch {}
const telegramLanguage = telegram?.initDataUnsafe?.user?.language_code?.split('-')[0];
language.value = [new URLSearchParams(location.search).get('lang'), savedLanguage, telegramLanguage].find(value => value === 'ru' || value === 'en') || 'ru';
language.addEventListener('change', () => {
  try { localStorage.setItem('vndbro-language', language.value); } catch {}
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', language.value);
    window.history.replaceState(null, '', url.href);
  }
  renderLanguage();
});
renderLanguage();
let seenGuide = false;
try { seenGuide = localStorage.getItem(guideStorageKey) === 'seen'; } catch {}
if (!seenGuide) openGuide();
loadConfig();
