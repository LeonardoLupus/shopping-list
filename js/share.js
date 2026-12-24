// ---------- «Поделиться»: экспорт/импорт локальных JSON ----------
import { state } from './state.js';
import { dateStamp, downloadJson, uuid, normalizeName } from './utils.js';
import { saveData } from './storage.js';
import { getUnit, validateUnits } from './units.js';
import { recipesEqual } from './data.js';
import { renderAll } from './views.js';

export function openShareModal() {
  document.getElementById('share-modal').hidden = false;
}

export function closeShareModal() {
  document.getElementById('share-modal').hidden = true;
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
      alert('Не удалось прочитать JSON: ' + err.message);
    }
  };
  reader.onerror = () => alert('Не удалось прочитать файл.');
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
    alert('Файл не похож на экспорт настроек: нет поля "units".');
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
    alert('В файле нет валидных единиц.');
    return;
  }

  const err = validateUnits(units);
  if (err) {
    alert('Ошибка в файле настроек: ' + err);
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

  let msg = `Импортировать настройки единиц?\n\n`;
  msg += `Единиц в файле: ${units.length}\n`;
  if (data.units.length !== units.length) {
    msg += `Пропущено некорректных записей: ${data.units.length - units.length}\n`;
  }

  if (lostIds.length) {
    msg += `\n⚠ Единицы, которые используются в блюдах, но отсутствуют в файле:\n`;
    for (const id of lostIds.slice(0, 5)) {
      const existing = getUnit(id);
      const label = existing ? existing.label : id;
      msg += `• ${label} (используется в ${usageCount.get(id)} ингр.)\n`;
    }
    if (lostIds.length > 5) msg += `... и ещё ${lostIds.length - 5}\n`;
    msg += `\nИнгредиенты с этими единицами не будут учитываться в списке покупок.\n`;
  }

  msg += `\nТекущие настройки будут заменены.`;
  if (!confirm(msg)) return;

  state.units = units;
  saveData();
  closeShareModal();
  document.getElementById('settings-modal').hidden = true;
  renderAll();
  alert(`Загружено ${units.length} единиц.`);
}

export function importDishes(data) {
  if (!data || !Array.isArray(data.dishes)) {
    alert('Файл не похож на экспорт блюд: нет поля "dishes".');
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
  closeShareModal();
  document.getElementById('settings-modal').hidden = true;
  renderAll();

  let msg = `Импорт блюд завершён.\n\n`;
  msg += `Добавлено: ${stats.added}\n`;
  msg += `Добавлено с переименованием: ${stats.renamed}\n`;
  msg += `Пропущено (точные дубликаты): ${stats.skipped}`;
  if (stats.invalid) msg += `\nНекорректных записей: ${stats.invalid}`;
  if (stats.unknownUnits) {
    msg += `\n\n⚠ Ингредиентов с неизвестными единицами: ${stats.unknownUnits}\n`;
    msg += `Они не учитываются в списке покупок. Импортируйте настройки единиц или создайте нужные единицы в настройках.`;
  }
  if (renamedNames.length) {
    msg += `\n\nПереименованы:\n${renamedNames.slice(0, 10).join('\n')}`;
    if (renamedNames.length > 10) {
      msg += `\n... и ещё ${renamedNames.length - 10}`;
    }
  }

  alert(msg);
}