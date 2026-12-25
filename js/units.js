// ---------- Единицы измерения ----------
import { state } from './state.js';
import { t } from './i18n.js';

export function getUnit(id) {
  return state.units.find(u => u.id === id) || null;
}

export function getUnitLabel(unit) {
  if (!unit) return '';
  if (unit.builtin) {
    return t('unit_' + unit.id, null, unit.label || unit.id);
  }
  return unit.label || '';
}

export function getUnitLabelById(id) {
  return getUnitLabel(getUnit(id));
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
    const displayLabel = getUnitLabel(u);
    const label = displayLabel.trim().toLowerCase();
    if (!label) return t('unitNoLabel', null, 'There is a unit without a name.');
    if (seenLabels.has(label)) {
      return t('unitDuplicateLabel', { label: displayLabel }, 'Duplicate unit name: “{label}”.');
    }
    seenLabels.add(label);
  }

  for (const u of units) {
    if (u.baseId && !(u.factor > 0)) {
      return t('unitFactorPositive', { label: getUnitLabel(u) || u.id }, 'Unit “{label}”: factor must be greater than 0.');
    }
  }

  for (const u of units) {
    if (!u.baseId) continue;
    let cur = u;
    const visited = new Set([u.id]);
    let guard = 0;
    while (cur.baseId && guard++ < 100) {
      if (visited.has(cur.baseId)) {
        return t('unitCycle', { label: getUnitLabel(u) || u.id }, 'Cyclic dependency in unit “{label}”.');
      }
      visited.add(cur.baseId);
      cur = units.find(x => x.id === cur.baseId);
      if (!cur) {
        return t('unitMissingBase', { label: getUnitLabel(u) || u.id }, 'Unit “{label}” references a missing base unit.');
      }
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