// ---------- Сохранение/загрузка ----------
import { state } from './state.js';
import { STORAGE_KEY, DEFAULT_UNITS } from './config.js';

export function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      state.units = DEFAULT_UNITS.map(u => ({ ...u }));
      state.theme = 'light';
      state.language = null;
      return;
    }
    const data = JSON.parse(raw);
    state.dishes = Array.isArray(data.dishes) ? data.dishes : [];
    state.bought = data.bought && typeof data.bought === 'object' ? data.bought : {};
    state.excludedDishes = data.excludedDishes && typeof data.excludedDishes === 'object'
      ? data.excludedDishes : {};
    state.collapsedCategories = data.collapsedCategories && typeof data.collapsedCategories === 'object'
      ? data.collapsedCategories : {};
    state.units = Array.isArray(data.units) && data.units.length
      ? data.units : DEFAULT_UNITS.map(u => ({ ...u }));

    state.theme = data.theme === 'dark' ? 'dark' : 'light';
    state.language = typeof data.language === 'string' ? data.language : null;

    state.meta = (data.meta && typeof data.meta === 'object')
      ? { updatedAt: data.meta.updatedAt || null }
      : { updatedAt: null };

    state.sync = {
      enabled: !!(data.sync && data.sync.enabled),
      lastSyncAt: (data.sync && data.sync.lastSyncAt) || null,
      lastError: null,
      isSyncing: false,
      pending: false,
      accountEmail: null,
    };
  } catch (e) {
    console.error('Ошибка загрузки:', e);
    state.units = DEFAULT_UNITS.map(u => ({ ...u }));
    state.theme = 'light';
    state.language = null;
  }
}

export function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      dishes: state.dishes,
      bought: state.bought,
      excludedDishes: state.excludedDishes,
      collapsedCategories: state.collapsedCategories,
      units: state.units,
      theme: state.theme || 'light',
      language: state.language || 'en',
      meta: state.meta,
      sync: { enabled: state.sync.enabled },
    }));
  } catch (e) {
    console.error('Ошибка сохранения:', e);
  }
}

/** Сохранить + отметить, что изменились «важные» данные (блюда/единицы/множители). */
export function saveData() {
  state.meta.updatedAt = new Date().toISOString();
  save();
  window.dispatchEvent(new CustomEvent('data:changed'));
}