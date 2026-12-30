// ---------- «Поделиться»: экспорт/импорт локальных JSON ----------
import { state } from './state.js';
import { openModal, closeModal, closeAllModals } from './modal-history.js';
import { dateStamp, downloadJson, uuid, normalizeName } from './utils.js';
import { saveData } from './storage.js';
import { getUnit, getUnitLabel, validateUnits } from './units.js';
import { recipesEqual } from './data.js';
import { renderAll } from './views.js';
import { t } from './i18n.js';

export function openShareModal() {
  document.getElementById('share-modal').hidden = false;
  openModal('share', () => {
    document.getElementById('share-modal').hidden = true;
  });
}

export function closeShareModal() {
  closeModal('share');
}

export function pickFile(callback) {
  state.pendingImport = callback;
  const input = document.getElementById('file-input');
  input.value = '';
  input.click();
}

export function handleFileInput(e) {
  const file = e.target.files && e.target.files[0];
  if (!file || !state.pendingImport) return;

  const cb = state.pendingImport;
  state.pendingImport = null;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      cb(data);
    } catch (err) {
      alert(t('jsonParseError', { message: err.message }, 'Failed to read JSON: {message}'));
    }
  };
  reader.onerror = () => alert(t('fileReadError', null, 'Failed to read file.'));
  reader.readAsText(file);
}

export function exportUnits() {
  const data = {
    type: 'shopping-list-settings',
    version: 1,
    exportedAt: new Date().toISOString(),
    units: state.units,
  };
  downloadJson(data, `shopping-list-settings-${dateStamp()}.json`);
}

export function exportDishes() {
  const data = {
    type: 'shopping-list-dishes',
    version: 1,
    exportedAt: new Date().toISOString(),
    dishes: state.dishes,
  };
  downloadJson(data, `shopping-list-dishes-${dateStamp()}.json`);
}

export function importUnits(data) {
  if (!data || !Array.isArray(data.units)) {
    alert(t('importUnitsNotExport', null, 'File does not look like settings export: no "units" field.'));
    return;
  }

  const units = [];
  for (const u of data.units) {
    if (!u || typeof u !== 'object') continue;
    if (typeof u.id !== 'string' || !u.id) continue;
    if (typeof u.label !== 'string' || !u.label.trim()) continue;
    units.push({
      id: u.id,
      label: u.label.trim(),
      baseId: (typeof u.baseId === 'string' && u.baseId) ? u.baseId : null,
      factor: (typeof u.factor === 'number' && u.factor > 0) ? u.factor : 1,
      builtin: !!u.builtin,
    });
  }

  if (!units.length) {
    alert(t('importUnitsNoValid', null, 'No valid units in file.'));
    return;
  }

  const err = validateUnits(units);
  if (err) {
    alert(t('importUnitsFileError', { error: err }, 'Settings file error: {error}'));
    return;
  }

  const usageCount = new Map();
  for (const dish of state.dishes) {
    for (const ing of dish.ingredients || []) {
      usageCount.set(ing.unit, (usageCount.get(ing.unit) || 0) + 1);
    }
  }
  const newIds = new Set(units.map(u => u.id));
  const lostIds = [...usageCount.keys()].filter(id => !newIds.has(id));

  let msg = t('importUnitsConfirmTitle', null, 'Import unit settings?') + '\n\n';
  msg += t('importUnitsCount', { count: units.length }, 'Units in file: {count}') + '\n';
  if (data.units.length !== units.length) {
    msg += t('importUnitsSkipped', { count: data.units.length - units.length }, 'Skipped invalid entries: {count}') + '\n';
  }

  if (lostIds.length) {
    msg += '\n' + t('importUnitsLostWarning', null, '⚠ Units used in dishes but missing in file:') + '\n';
    for (const id of lostIds.slice(0, 5)) {
      const existing = getUnit(id);
      const label = existing ? (getUnitLabel(existing) || existing.label || id) : id;
      msg += t('importUnitsLostItem', { label, count: usageCount.get(id) }, '• {label} (used in {count} ingredients)') + '\n';
    }
    if (lostIds.length > 5) {
      msg += t('importUnitsLostMore', { count: lostIds.length - 5 }, '... and {count} more') + '\n';
    }
    msg += '\n' + t('importUnitsLostNote', null, 'Ingredients with these units will not be counted in the shopping list.') + '\n';
  }

  msg += '\n' + t('importUnitsWillReplace', null, 'Current settings will be replaced.');
  if (!confirm(msg)) return;

  state.units = units;
  saveData();
  renderAll();
  closeAllModals();
  alert(t('importUnitsLoaded', { count: units.length }, 'Loaded {count} units.'));
}

export function importDishes(data) {
  if (!data || !Array.isArray(data.dishes)) {
    alert(t('importDishesNotExport', null, 'File does not look like dishes export: no "dishes" field.'));
    return;
  }

  const stats = { added: 0, renamed: 0, skipped: 0, invalid: 0, unknownUnits: 0 };
  const renamedNames = [];

  const existingByName = new Map();
  for (const dish of state.dishes) {
    existingByName.set(normalizeName(dish.name), dish);
  }

  for (const imported of data.dishes) {
    if (!imported || typeof imported !== 'object') { stats.invalid++; continue; }
    if (typeof imported.name !== 'string' || !imported.name.trim()) { stats.invalid++; continue; }

    const dish = {
      id: uuid(),
      name: imported.name.trim(),
      category: typeof imported.category === 'string' ? imported.category.trim() : '',
      description: typeof imported.description === 'string' ? imported.description.trim() : '',
      multiplier: (typeof imported.multiplier === 'number' && imported.multiplier > 0)
        ? imported.multiplier : 1,
      ingredients: [],
    };

    for (const ing of imported.ingredients || []) {
      if (!ing || typeof ing !== 'object') continue;
      if (typeof ing.name !== 'string' || !ing.name.trim()) continue;
      const amount = parseFloat(ing.amount);
      if (!(amount > 0) || !isFinite(amount)) continue;
      if (typeof ing.unit !== 'string' || !ing.unit) continue;

      if (!getUnit(ing.unit)) stats.unknownUnits++;

      dish.ingredients.push({
        id: uuid(),
        name: ing.name.trim(),
        amount,
        unit: ing.unit,
      });
    }

    const norm = normalizeName(dish.name);
    const existing = existingByName.get(norm);

    if (!existing) {
      state.dishes.push(dish);
      existingByName.set(norm, dish);
      stats.added++;
    } else if (recipesEqual(existing, dish)) {
      stats.skipped++;
    } else {
      let counter = 2;
      let newName;
      do {
        newName = `${dish.name} (${counter})`;
        counter++;
      } while (existingByName.has(normalizeName(newName)));

      renamedNames.push(`${dish.name} → ${newName}`);
      dish.name = newName;
      state.dishes.push(dish);
      existingByName.set(normalizeName(newName), dish);
      stats.renamed++;
    }
  }

  saveData();
  renderAll();
  closeAllModals();

  let msg = t('importDishesDone', null, 'Dish import complete.') + '\n\n';
  msg += t('importDishesAdded', { count: stats.added }, 'Added: {count}') + '\n';
  msg += t('importDishesRenamed', { count: stats.renamed }, 'Added with rename: {count}') + '\n';
  msg += t('importDishesSkipped', { count: stats.skipped }, 'Skipped (exact duplicates): {count}');
  if (stats.invalid) {
    msg += '\n' + t('importDishesInvalid', { count: stats.invalid }, 'Invalid entries: {count}');
  }
  if (stats.unknownUnits) {
    msg += '\n\n' + t('importDishesUnknownUnits', { count: stats.unknownUnits },
      '⚠ Ingredients with unknown units: {count}\nThey are not counted in the shopping list. Import unit settings or create the needed units in settings.');
  }
  if (renamedNames.length) {
    msg += '\n\n' + t('importDishesRenamedList', { list: renamedNames.slice(0, 10).join('\n') }, 'Renamed:\n{list}');
    if (renamedNames.length > 10) {
      msg += '\n' + t('importDishesMore', { count: renamedNames.length - 10 }, '... and {count} more');
    }
  }

  alert(msg);
}