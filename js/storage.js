// ---------- Сохранение/загрузка ----------
import { state } from './state.js';
import { STORAGE_KEY, DEFAULT_UNITS } from './config.js';

export function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      state.units = DEFAULT_UNITS.map(u => ({ ...u }));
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
  } catch (e) {
    console.error('Ошибка загрузки:', e);
    state.units = DEFAULT_UNITS.map(u => ({ ...u }));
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
    }));
  } catch (e) {
    console.error('Ошибка сохранения:', e);
  }
}