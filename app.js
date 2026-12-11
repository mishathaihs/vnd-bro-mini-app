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
let apiBase = '';
let config;
let busy = false;
let pending;

telegram?.ready();
telegram?.expand();

function update() {
  const amount = /^\d{1,6}$/.test(rub.value.trim()) ? Number(rub.value) : NaN;
  const valid = Boolean(config && amount >= config.min && amount <= config.max);
  vnd.value = valid ? number.format(amount * config.rate) : '—';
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
  try {
    const { orders: entries } = await request('/api/orders', { headers: headers() });
    for (const entry of entries) {
      const row = document.createElement('li');
      const amount = document.createElement('strong');
      const details = document.createElement('small');
      amount.textContent = number.format(entry.rub) + ' ₽ → ' + number.format(entry.vnd) + ' ₫';
      details.textContent = 'Тестовая заявка · ' + date.format(entry.created);
      row.append(amount, details);
      orders.append(row);
    }
    historyStatus.textContent = entries.length ? '' : 'Заявок пока нет.';
  } catch (error) {
    historyStatus.textContent = error.message;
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
  if (pending?.rub !== amount) pending = { rub: amount, requestId: crypto.randomUUID() };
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
    document.querySelector('#rate').textContent = 'Демо-курс: 1 ₽ = ' + number.format(config.rate) + ' ₫';
    document.querySelector('#limits').textContent = number.format(config.min) + '–' + number.format(config.max) + ' ₽';
    update();
  } catch {
    document.querySelector('#rate').textContent = 'Курс недоступен';
    status.textContent = 'Не удалось связаться с сервером. Попробуй обновить страницу.';
  }
}

loadConfig();
