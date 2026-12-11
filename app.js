'use strict';

const telegram = window.Telegram?.WebApp;
const form = document.querySelector('#exchange');
const rub = document.querySelector('#rub');
const vnd = document.querySelector('#vnd');
const status = document.querySelector('#status');
const submit = document.querySelector('#submit');
const exchangeButton = document.querySelector('#open-exchange');
const historyButton = document.querySelector('#open-history');
const historyStatus = document.querySelector('#history-status');
const orders = document.querySelector('#orders');
const number = new Intl.NumberFormat('ru-RU');
const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const currency = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
let config;
let busy = false;
let pending;
let historyGeneration = 0;
let refreshTimer;

telegram?.ready();
telegram?.expand();

function update() {
  const amount = /^\d{1,6}$/.test(rub.value.trim()) ? Number(rub.value) : NaN;
  const valid = Boolean(config && amount >= config.min && amount <= config.max);
  const feeKopecks = valid ? amount * config.feeBps / 100 : 0;
  vnd.value = valid ? number.format(Math.floor((amount * 100 - feeKopecks) * config.rate / 100)) : '—';
  document.querySelector('#fee').textContent = valid ? 'Комиссия: ' + currency.format(feeKopecks / 100) + ' ₽' : '';
  submit.disabled = !valid || busy;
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
  if (config) status.textContent = '';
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
  if (!show) return;
  if (!telegram?.initData) {
    historyStatus.textContent = 'История доступна при запуске из Telegram.';
    return;
  }
  historyStatus.textContent = 'Загружаем заявки…';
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
      state.className = 'order-status';
      amount.textContent = number.format(entry.rub) + ' ₽ → ' + number.format(entry.vnd) + ' ₫';
      details.textContent = date.format(entry.created);
      if (entry.feeKopecks != null) details.textContent += ' · комиссия ' + currency.format(entry.feeKopecks / 100) + ' ₽';
      state.textContent = statusLabels[entry.status] || statusLabels.legacy;
      row.append(amount, state, details);
      if (entry.events?.length > 1) {
        const timeline = document.createElement('ol');
        timeline.className = 'timeline';
        for (const event of entry.events) {
          const item = document.createElement('li');
          item.textContent = statusLabels[event.status];
          timeline.append(item);
        }
        row.append(timeline);
      }
      rows.push(row);
    }
    orders.replaceChildren(...rows);
    historyStatus.textContent = entries.length ? '' : 'Заявок пока нет.';
    if (entries.some(entry => entry.terminal === false)) {
      refreshTimer = setTimeout(() => refreshHistory(generation), 2000);
    }
  } catch (error) {
    if (generation === historyGeneration) historyStatus.textContent = error.message;
  }
}

exchangeButton.addEventListener('click', () => showHistory(false));
historyButton.addEventListener('click', () => showHistory(true));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const amount = update();
  if (amount === null || busy) return;
  if (!telegram?.initData) {
    status.textContent = 'Открой Mini App в Telegram, чтобы сохранить заявку.';
    return;
  }
  const scenario = new FormData(form).get('scenario');
  if (pending?.rub !== amount || pending.scenario !== scenario) {
    pending = { rub: amount, scenario, requestId: crypto.randomUUID() };
  }
  busy = true;
  submit.textContent = 'Сохраняем…';
  update();
  try {
    await request('/api/orders', {
      method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify(pending),
    });
    pending = null;
    status.textContent = 'Тестовая заявка создана.';
    await showHistory(true);
  } catch (error) {
    status.textContent = error.message;
  } finally {
    busy = false;
    submit.textContent = 'Создать тестовую заявку';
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
    document.querySelector('#rate').textContent = 'Демо-курс: 1 ₽ = ' + number.format(config.rate) + ' ₫';
    document.querySelector('#limits').textContent = number.format(config.min) + '–' + number.format(config.max) + ' ₽';
    update();
  } catch {
    document.querySelector('#rate').textContent = 'Курс недоступен';
    status.textContent = 'Не удалось связаться с сервером. Попробуй обновить страницу.';
  }
}

loadConfig();
