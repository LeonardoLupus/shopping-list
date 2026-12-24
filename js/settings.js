// ---------- Модалка настроек: управление единицами ----------
import { state } from './state.js';
import { el, uuid, plural } from './utils.js';
import { save, saveData } from './storage.js';
import { DEFAULT_UNITS } from './config.js';
import { validateUnits, countUnitUsages } from './units.js';
import { renderAll } from './views.js';
import { updateThemeToggleUI } from './theme.js';

export function openSettingsModal() {
  state.editingUnits = state.units.map(u => ({ ...u }));
  renderUnits();
  updateThemeToggleUI();
  document.getElementById('settings-modal').hidden = false;
}

export function closeSettingsModal() {
  state.editingUnits = null;
  document.getElementById('settings-modal').hidden = true;
}

function renderUnits() {
  const list = document.getElementById('units-list');
  list.innerHTML = '';
  for (const unit of state.editingUnits) {
    list.append(createUnitRow(unit));
  }
}

function createUnitRow(unit) {
  const labelInput = el('input', {
    class: 'unit-label',
    type: 'text',
    placeholder: 'Название',
    value: unit.label || '',
    oninput: (e) => { unit.label = e.target.value; },
  });

  const factorInput = el('input', {
    class: 'unit-factor',
    type: 'number',
    inputmode: 'decimal',
    min: '0',
    step: 'any',
    placeholder: '—',
    value: unit.baseId ? String(unit.factor ?? '') : '',
    oninput: (e) => {
      const v = parseFloat(e.target.value);
      if (!isNaN(v)) unit.factor = v;
    },
  });
  if (!unit.baseId) factorInput.disabled = true;

  const baseSelect = el('select', {
    class: 'unit-base',
    onchange: (e) => {
      unit.baseId = e.target.value || null;
      if (unit.baseId) {
        factorInput.disabled = false;
        if (!factorInput.value) {
          if (!(unit.factor > 0)) unit.factor = 1;
          factorInput.value = String(unit.factor);
        }
      } else {
        factorInput.disabled = true;
        factorInput.value = '';
      }
    },
  });

  const noneOpt = el('option', { value: '' }, '— базовая');
  if (!unit.baseId) noneOpt.selected = true;
  baseSelect.append(noneOpt);

  for (const u of state.editingUnits) {
    if (u.id === unit.id) continue;
    const opt = el('option', { value: u.id }, u.label || '(без названия)');
    if (u.id === unit.baseId) opt.selected = true;
    baseSelect.append(opt);
  }

  if (unit.builtin) baseSelect.disabled = true;

  const removeBtn = el('button', {
    class: 'remove-row',
    type: 'button',
    'aria-label': 'Удалить единицу',
    onclick: () => {
      if (unit.builtin) return;

      const dependents = state.editingUnits.filter(u => u.baseId === unit.id);
      if (dependents.length) {
        alert(`Нельзя удалить: на «${unit.label}» ссылаются другие единицы: ` +
              dependents.map(u => u.label || '(без названия)').join(', '));
        return;
      }

      const usages = countUnitUsages(unit.id);
      if (usages > 0) {
        alert(`Нельзя удалить: единица используется в ${usages} ` +
              plural(usages, 'ингредиенте', 'ингредиентах', 'ингредиентах') + '.');
        return;
      }

      state.editingUnits = state.editingUnits.filter(u => u.id !== unit.id);
      row.remove();
    },
  }, '×');

  if (unit.builtin) {
    removeBtn.disabled = true;
    removeBtn.style.visibility = 'hidden';
  }

  return el('div', { class: 'unit-row' },
    labelInput, baseSelect, factorInput, removeBtn
  );
}

export function addUnit() {
  const newUnit = {
    id: uuid(),
    label: '',
    baseId: null,
    factor: 1,
    builtin: false,
  };
  state.editingUnits.push(newUnit);
  const row = createUnitRow(newUnit);
  document.getElementById('units-list').append(row);
  row.querySelector('.unit-label').focus();
}

export function saveSettings() {
  const err = validateUnits(state.editingUnits);
  if (err) {
    alert(err);
    return;
  }

  state.units = state.editingUnits.map(u => ({ ...u }));
  saveData();
  closeSettingsModal();
  renderAll();
}

export function resetUnits() {
  const ok = confirm(
    'Сбросить единицы к стандартным? Все ваши единицы будут удалены. ' +
    'Блюда, где использовались удалённые единицы, перестанут учитываться в списке покупок.'
  );
  if (!ok) return;
  state.editingUnits = DEFAULT_UNITS.map(u => ({ ...u }));
  renderUnits();
}