// ---------- Агрегация, автодополнение, сравнение рецептов ----------
import { state } from './state.js';
import { normalizeName, round2, uuid } from './utils.js';
import { getUnit, getRootId, getFactorToRoot, getUnitLabel } from './units.js';

export function isDishSelected(dishId) {
  return !state.excludedDishes[dishId];
}

export function dishMultiplier(dish) {
  return (typeof dish.multiplier === 'number' && dish.multiplier > 0)
    ? dish.multiplier : 1;
}

export function aggregate() {
  const map = new Map();

  for (const dish of state.dishes) {
    if (!isDishSelected(dish.id)) continue;
    const mult = dishMultiplier(dish);

    for (const ing of dish.ingredients || []) {
      const name = (ing.name || '').trim();
      const amount = parseFloat(ing.amount);
      if (!name || !(amount > 0)) continue;

      const unit = getUnit(ing.unit);
      if (!unit) continue;

      const rootId = getRootId(ing.unit);
      const factor = getFactorToRoot(ing.unit);

      const norm = normalizeName(name);
      const key = `${norm}|${rootId}`;

      let entry = map.get(key);
      if (!entry) {
        entry = { key, name, norm, rootId, amount: 0 };
        map.set(key, entry);
      }
      entry.amount += amount * factor * mult;
    }
  }

  const roots = new Map();
  for (const it of map.values()) {
    if (!roots.has(it.norm)) roots.set(it.norm, new Set());
    roots.get(it.norm).add(it.rootId);
  }
  const items = [...map.values()];
  for (const it of items) it.mixed = roots.get(it.norm).size > 1;

  items.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return items;
}

export function formatAmountParts(item) {
  const a = item.amount;
  const rootId = item.rootId;
  const root = getUnit(rootId);

  if (rootId === 'g') {
    const kg = getUnit('kg');
    if (kg && getRootId('kg') === 'g' && getFactorToRoot('kg') === 1000 && a >= 1000) {
      return { value: String(round2(a / 1000)), unit: getUnitLabel(kg) };
    }
  } else if (rootId === 'ml') {
    const l = getUnit('l');
    if (l && getRootId('l') === 'ml' && getFactorToRoot('l') === 1000 && a >= 1000) {
      return { value: String(round2(a / 1000)), unit: getUnitLabel(l) };
    }
  }

  return { value: String(round2(a)), unit: root ? (getUnitLabel(root) || rootId) : rootId };
}

export function formatAmount(item) {
  const { value, unit } = formatAmountParts(item);
  return `${value} ${unit}`;
}

// ---------- Автодополнение ингредиентов ----------
export function buildIngredientIndex(excludeId) {
  const map = new Map();

  const add = (ing) => {
    if (!ing || ing.id === excludeId) return;
    const name = (ing.name || '').trim();
    const norm = normalizeName(name);
    if (!norm) return;

    let entry = map.get(norm);
    if (!entry) {
      entry = { name, norm, unitCounts: {} };
      map.set(norm, entry);
    }
    if (ing.unit && getUnit(ing.unit)) {
      entry.unitCounts[ing.unit] = (entry.unitCounts[ing.unit] || 0) + 1;
    }
  };

  for (const dish of state.dishes) {
    for (const ing of dish.ingredients || []) add(ing);
  }
  if (state.editing) {
    for (const ing of state.editing.ingredients) add(ing);
  }
  return map;
}

export function bestUnit(entry) {
  let best = null;
  let max = 0;
  for (const [unit, count] of Object.entries(entry.unitCounts)) {
    if (count > max && getUnit(unit)) {
      max = count;
      best = unit;
    }
  }
  return best;
}

export function findSuggestions(query, excludeId, limit = 8) {
  const q = normalizeName(query);
  if (!q) return [];

  const index = buildIngredientIndex(excludeId);
  const results = [];

  for (const entry of index.values()) {
    let score = 0;
    if (entry.norm === q) score = 3;
    else if (entry.norm.startsWith(q)) score = 2;
    else if (entry.norm.includes(q)) score = 1;
    if (score > 0) results.push({ entry, score });
  }

  results.sort((a, b) =>
    b.score - a.score || a.entry.name.localeCompare(b.entry.name, 'ru')
  );
  return results.slice(0, limit);
}

// ---------- Автодополнение категорий ----------
export function getAllCategories() {
  const counts = new Map();
  for (const dish of state.dishes) {
    const cat = (dish.category || '').trim();
    if (!cat) continue;
    const norm = normalizeName(cat);
    let entry = counts.get(norm);
    if (!entry) {
      entry = { name: cat, count: 0 };
      counts.set(norm, entry);
    }
    entry.count++;
  }
  return counts;
}

export function findCategorySuggestions(query, limit = 8) {
  const q = normalizeName(query);
  const all = getAllCategories();

  const results = [];
  for (const [norm, entry] of all.entries()) {
    let score = 0;
    if (!q) score = 1;
    else if (norm === q) score = 3;
    else if (norm.startsWith(q)) score = 2;
    else if (norm.includes(q)) score = 1;
    if (score > 0) results.push({ entry, score });
  }

  results.sort((a, b) =>
    b.score - a.score ||
    b.entry.count - a.entry.count ||
    a.entry.name.localeCompare(b.entry.name, 'ru')
  );
  return results.slice(0, limit).map(r => r.entry.name);
}

// ---------- Сравнение рецептов (для импорта) ----------
export function aggregateIngredients(ingredients) {
  const map = new Map();
  for (const ing of ingredients || []) {
    const name = normalizeName(ing.name);
    const amount = parseFloat(ing.amount) || 0;
    if (!name || !(amount > 0)) continue;
    const key = `${name}|${ing.unit}`;
    let entry = map.get(key);
    if (!entry) {
      entry = { name, unit: ing.unit, amount: 0 };
      map.set(key, entry);
    }
    entry.amount += amount;
  }
  return [...map.values()].sort((a, b) =>
    a.name.localeCompare(b.name) || a.unit.localeCompare(b.unit)
  );
}

export function recipesEqual(a, b) {
  if (normalizeName(a.category) !== normalizeName(b.category)) return false;
  if (Math.abs(dishMultiplier(a) - dishMultiplier(b)) > 0.0001) return false;

  const aggA = aggregateIngredients(a.ingredients);
  const aggB = aggregateIngredients(b.ingredients);

  if (aggA.length !== aggB.length) return false;
  for (let i = 0; i < aggA.length; i++) {
    if (aggA[i].name !== aggB[i].name) return false;
    if (aggA[i].unit !== aggB[i].unit) return false;
    if (Math.abs(aggA[i].amount - aggB[i].amount) > 0.001) return false;
  }
  return true;
}

// ---------- Объединение данных из Drive ----------
export function mergeUnitsData(localUnits, remoteUnits) {
  const map = new Map();

  for (const u of localUnits || []) {
    if (u && typeof u === 'object' && typeof u.id === 'string' && u.id) {
      map.set(u.id, { ...u });
    }
  }

  for (const u of remoteUnits || []) {
    if (!u || typeof u !== 'object') continue;
    if (typeof u.id !== 'string' || !u.id) continue;
    if (typeof u.label !== 'string' || !u.label.trim()) continue;
    if (map.has(u.id)) continue;

    map.set(u.id, {
      id: u.id,
      label: u.label.trim(),
      baseId: (typeof u.baseId === 'string' && u.baseId) ? u.baseId : null,
      factor: (typeof u.factor === 'number' && u.factor > 0) ? u.factor : 1,
      builtin: !!u.builtin,
    });
  }

  return [...map.values()];
}

export function mergeDishesData(localDishes, remoteDishes) {
  const stats = { added: 0, renamed: 0, skipped: 0, invalid: 0, unknownUnits: 0 };
  const renamedNames = [];

  const result = Array.isArray(localDishes) ? [...localDishes] : [];

  const existingByName = new Map();
  for (const dish of result) {
    existingByName.set(normalizeName(dish.name), dish);
  }

  for (const imported of remoteDishes || []) {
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
      result.push(dish);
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
      result.push(dish);
      existingByName.set(normalizeName(newName), dish);
      stats.renamed++;
    }
  }

  return { dishes: result, stats, renamedNames };
}