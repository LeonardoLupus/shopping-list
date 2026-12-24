// ---------- Единицы измерения ----------
import { state } from './state.js';

export function getUnit(id) {
  return state.units.find(u => u.id === id) || null;
}

export function getRootId(unitId) {
  let u = getUnit(unitId);
  let guard = 0;
  while (u && u.baseId && guard++ < 100) {
    u = getUnit(u.baseId);
  }
  return u ? u.id : unitId;
}

export function getFactorToRoot(unitId) {
  let factor = 1;
  let u = getUnit(unitId);
  let guard = 0;
  while (u && u.baseId && guard++ < 100) {
    factor *= u.factor;
    u = getUnit(u.baseId);
  }
  return factor;
}

export function validateUnits(units) {
  const seenLabels = new Set();
  for (const u of units) {
    const label = (u.label || '').trim().toLowerCase();
    if (!label) return 'Есть единица без названия.';
    if (seenLabels.has(label)) return `Дублируется название единицы: «${u.label}».`;
    seenLabels.add(label);
  }

  for (const u of units) {
    if (u.baseId && !(u.factor > 0)) {
      return `Единица «${u.label}»: коэффициент должен быть больше 0.`;
    }
  }

  for (const u of units) {
    if (!u.baseId) continue;
    let cur = u;
    const visited = new Set([u.id]);
    let guard = 0;
    while (cur.baseId && guard++ < 100) {
      if (visited.has(cur.baseId)) {
        return `Циклическая зависимость у единицы «${u.label}».`;
      }
      visited.add(cur.baseId);
      cur = units.find(x => x.id === cur.baseId);
      if (!cur) return `Единица «${u.label}» ссылается на несуществующую базовую.`;
    }
  }

  return null;
}

export function countUnitUsages(unitId) {
  let count = 0;
  for (const dish of state.dishes) {
    for (const ing of dish.ingredients || []) {
      if (ing.unit === unitId) count++;
    }
  }
  return count;
}