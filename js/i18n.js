// ---------- i18n ----------
import { state } from './state.js';
import { save } from './storage.js';

const fallbackLang = 'en';
let currentLang = 'en';
let availableLanguages = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Русский' },
  { code: 'de', name: 'Deutsch' },
];
const dictionaries = {};

export function getAvailableLanguages() {
  return availableLanguages.slice();
}

export function getLanguage() {
  return currentLang;
}

async function fetchJson(url) {
  const sep = url.includes('?') ? '&' : '?';
  const resp = await fetch(url + sep + 't=' + Date.now(), { cache: 'no-store' });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  return resp.json();
}

async function loadDictionary(code) {
  if (dictionaries[code]) return dictionaries[code];
  try {
    const data = await fetchJson('./locales/' + code + '.json');
    if (data && typeof data === 'object') {
      dictionaries[code] = data;
      return data;
    }
  } catch (e) {
    console.warn('Failed to load locale:', code, e);
  }
  return null;
}

export async function initI18n() {
  try {
    const list = await fetchJson('./locales/languages.json');
    if (Array.isArray(list) && list.length) {
      availableLanguages = list
        .filter(x => x && typeof x.code === 'string')
        .map(x => ({ code: x.code, name: x.name || x.code }));
    }
  } catch (e) {
    console.warn('Failed to load language list:', e);
  }

  await loadDictionary(fallbackLang);

  let lang = state.language;
  if (!lang || !availableLanguages.some(l => l.code === lang)) {
    const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
    lang = availableLanguages.some(l => l.code === nav) ? nav : fallbackLang;
    if (!availableLanguages.some(l => l.code === lang)) lang = fallbackLang;
  }

  await setLanguage(lang, {
    saveState: !state.language,
    apply: false,
    dispatch: false,
  });
}

export async function setLanguage(code, opts = {}) {
  if (!code) code = fallbackLang;
  if (!availableLanguages.some(l => l.code === code)) {
    code = fallbackLang;
  }

  await loadDictionary(code);
  currentLang = code;
  state.language = code;

  if (opts.saveState !== false) save();

  if (opts.apply !== false) applyTranslations();

  if (opts.dispatch !== false) {
    window.dispatchEvent(new CustomEvent('language:changed', { detail: code }));
  }
}

function getDictValue(dict, key) {
  if (!dict) return undefined;
  if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];

  const parts = key.split('.');
  let cur = dict;
  for (const p of parts) {
    if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
    else return undefined;
  }
  return cur;
}

function interpolate(str, params) {
  if (typeof str !== 'string' || !params) return str;
  return str.replace(/\{(\w+)\}/g, (m, name) => {
    return params[name] != null ? String(params[name]) : m;
  });
}

function resolveValue(value, params) {
  if (value == null) return undefined;

  if (typeof value === 'string') {
    return interpolate(value, params);
  }

  if (typeof value === 'object') {
    const count = params && params.count != null ? Number(params.count) : undefined;
    if (count !== undefined && Number.isFinite(count)) {
      let rule;
      try {
        rule = new Intl.PluralRules(currentLang).select(count);
      } catch (e) {
        rule = count === 1 ? 'one' : 'other';
      }
      const candidates = [rule, 'few', 'many', 'other', 'one'];
      for (const c of candidates) {
        if (value[c] != null) {
          return interpolate(String(value[c]), params);
        }
      }
      for (const k of Object.keys(value)) {
        if (typeof value[k] === 'string') {
          return interpolate(value[k], params);
        }
      }
    } else if (value.other != null) {
      return interpolate(String(value.other), params);
    }
  }

  return undefined;
}

export function t(key, params, fallback) {
  const cur = resolveValue(getDictValue(dictionaries[currentLang], key), params);
  if (cur != null) return cur;

  const fb = resolveValue(getDictValue(dictionaries[fallbackLang], key), params);
  if (fb != null) return fb;

  if (fallback != null) return fallback;
  return key;
}

export function tPlural(key, count, params) {
  return t(key, { ...(params || {}), count });
}

export function populateLanguageSelect(select) {
  if (!select) return;
  const current = getLanguage();
  select.innerHTML = '';
  for (const lang of availableLanguages) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = lang.name;
    if (lang.code === current) opt.selected = true;
    select.append(opt);
  }
}

export function applyTranslations() {
  document.documentElement.lang = currentLang;

  document.querySelectorAll('[data-label]').forEach(node => {
    const key = node.getAttribute('data-label');
    if (!key) return;
    node.textContent = t(key, null, node.textContent);
  });

  document.querySelectorAll('[data-label-html]').forEach(node => {
    const key = node.getAttribute('data-label-html');
    if (!key) return;
    node.innerHTML = t(key, null, node.innerHTML);
  });

  document.querySelectorAll('[data-label-placeholder]').forEach(node => {
    const key = node.getAttribute('data-label-placeholder');
    if (!key) return;
    node.setAttribute('placeholder', t(key, null, node.getAttribute('placeholder') || ''));
  });

  document.querySelectorAll('[data-label-aria]').forEach(node => {
    const key = node.getAttribute('data-label-aria');
    if (!key) return;
    node.setAttribute('aria-label', t(key, null, node.getAttribute('aria-label') || ''));
  });

  document.title = t('appTitle', null, 'Shopping List');

  const select = document.getElementById('language-select');
  if (select) populateLanguageSelect(select);
}