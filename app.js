'use strict';

const telegram = window.Telegram?.WebApp;
const form = document.querySelector('#exchange');
const rub = document.querySelector('#rub');
const source = document.querySelector('#source-currency');
const quoteFor = () => config?.currencies?.[source.value] ?? (source.value === 'RUB' ? config : undefined);
const vnd = document.querySelector('#vnd');
const status = document.querySelector('#status');
const submit = document.querySelector('#submit');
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
  const amount = /^\d{1,6}$/.test(rub.value.trim()) ? Number(rub.value) : NaN;
  const selected = quoteFor();
  const valid = Boolean(selected && amount >= selected.min && amount <= selected.max);
  const feeKopecks = valid ? amount * config.feeBps / 100 : 0;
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

async function showHistory(show) {
  const generation = ++historyGeneration;
  clearTimeout(refreshTimer);
  document.querySelector('#calculator').hidden = show;
  document.querySelector('#history').hidden = !show;
  exchangeButton.setAttribute('aria-pressed', String(!show));
  historyButton.setAttribute('aria-pressed', String(show));
  clearHistory.disabled = true;
  if (!show) return;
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
      await showHistory(true);
      historyStatus.textContent = translate('Не удалось удалить заявки.');
    }
    return;
  } finally {
    deleting = false;
    clearHistory.disabled = !orders.children.length;
  }
  if (!document.querySelector('#history').hidden) await showHistory(true);
}

clearHistory.addEventListener('click', () => removeHistory());
exchangeButton.addEventListener('click', () => showHistory(false));
historyButton.addEventListener('click', () => showHistory(true));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const amount = update();
  if (amount === null || busy || offline) return;
  if (!telegram?.initData) {
    status.textContent = translate('Открой Mini App в Telegram, чтобы сохранить заявку.');
    return;
  }
  const scenario = new FormData(form).get('scenario');
  if (pending?.amount !== amount || pending.currency !== source.value || pending.scenario !== scenario) {
    pending = { amount, currency: source.value, scenario, requestId: crypto.randomUUID() };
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
    await showHistory(true);
  } catch (error) {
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
      const { apiOrigin } = await deployment.json();
      if (apiOrigin) {
        const url = new URL(apiOrigin);
        if (url.protocol !== 'https:' || url.origin !== apiOrigin) throw new Error();
        apiBase = url.origin;
      }
    }
    config = await request('/config.json');
    if (!Number.isInteger(config.feeBps)) throw new Error();
    source.options[1].disabled = !config.currencies?.USD;
    if (source.options[1].disabled) source.value = 'RUB';
    renderQuote();
  } catch {
    offline = true;
    config = { feeBps: 400, currencies: {
      RUB: { rate: 300, min: 100, max: 100000 },
      USD: { rate: 25000, min: 1, max: 1000 },
    } };
    status.textContent = translate('Калькулятор работает в демо. Заявки временно недоступны.');
    renderQuote();
  }
}


const language = document.querySelector('#language');
const english = {
  "Демо-оплата подтверждается, затем выплата проходит успешно.": "The demo payment is confirmed and the payout succeeds.",
  "Демо-оплата не поступает, и срок заявки истекает.": "No demo payment arrives and the order expires.",
  "Демо-оплата подтверждается, но выплата не проходит. Затем оформляется возврат.": "The demo payment is confirmed, the payout fails, and a refund follows.",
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
  "Сценарий проверки": "Test scenario",
  "Выплата": "Payout",
  "Истечение": "Expiry",
  "Возврат": "Refund",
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

const scenarioDescriptions = {
  success: 'Демо-оплата подтверждается, затем выплата проходит успешно.',
  expired: 'Демо-оплата не поступает, и срок заявки истекает.',
  refund: 'Демо-оплата подтверждается, но выплата не проходит. Затем оформляется возврат.',
};
const scenarioDescription = document.querySelector('#scenario-description');

function renderScenario() {
  const selected = form.querySelector('[name="scenario"]:checked');
  scenarioDescription.textContent = translate(scenarioDescriptions[selected.value]);
}

for (const input of form.querySelectorAll('[name="scenario"]')) {
  input.addEventListener('change', renderScenario);
}

function renderLanguage() {
  document.documentElement.lang = language.value;
  const locale = language.value === 'en' ? 'en-US' : 'ru-RU';
  number = new Intl.NumberFormat(locale);
  date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  currency = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  for (const element of document.querySelectorAll('[data-copy]')) element.textContent = translate(element.dataset.copy);
  for (const element of document.querySelectorAll('[data-label]')) element.setAttribute('aria-label', translate(element.dataset.label));
  submit.textContent = translate(busy ? 'Сохраняем…' : 'Создать тестовую заявку');
  status.textContent = translate(status.textContent);
  renderQuote();
  renderScenario();
  if (!document.querySelector('#history').hidden) void showHistory(true);
}

const defaults = { RUB: [1000, 5000, 10000], USD: [10, 50, 100] };

function renderQuote() {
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
loadConfig();
