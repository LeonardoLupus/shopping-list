// ---------- Модалка настроек: управление единицами ----------
import { state } from './state.js';
import { el, uuid } from './utils.js';
import { saveData } from './storage.js';
import { DEFAULT_UNITS } from './config.js';
import { openModal, closeModal } from './modal-history.js';
import { validateUnits, countUnitUsages, getUnitLabel } from './units.js';
import { renderAll } from './views.js';
import { t, populateLanguageSelect } from './i18n.js';
import { updateThemeToggleUI } from './theme.js';

window.addEventListener('language:changed', () => {
  if (state.editingUnits) renderUnits();
});

export function openSettingsModal() {
  state.editingUnits = state.units.map(u => ({ ...u }));
  renderUnits();
  populateLanguageSelect(document.getElementById('language-select'));
  updateThemeToggleUI();
  document.getElementById('settings-modal').hidden = false;
  openModal('settings', () => {
    state.editingUnits = null;
    document.getElementById('settings-modal').hidden = true;
  });
}

export function closeSettingsModal() {
  closeModal('settings');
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
    placeholder: t('unitLabelPlaceholder', null, 'Name'),
    value: unit.builtin ? getUnitLabel(unit) : (unit.label || ''),
    disabled: !!unit.builtin,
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

  const noneOpt = el('option', { value: '' }, t('unitBaseNone', null, '— base'));
  if (!unit.baseId) noneOpt.selected = true;
  baseSelect.append(noneOpt);

  for (const u of state.editingUnits) {
    if (u.id === unit.id) continue;
    const opt = el('option', { value: u.id }, getUnitLabel(u) || t('unitNoName', null, '(no name)'));
    if (u.id === unit.baseId) opt.selected = true;
    baseSelect.append(opt);
  }

  if (unit.builtin) baseSelect.disabled = true;

  const removeBtn = el('button', {
    class: 'remove-row',
    type: 'button',
    'aria-label': t('removeUnitAria', null, 'Delete unit'),
    onclick: () => {
      if (unit.builtin) return;

      const dependents = state.editingUnits.filter(u => u.baseId === unit.id);
      if (dependents.length) {
        alert(t('unitCannotDeleteDependents', {
          label: getUnitLabel(unit) || t('unitNoName', null, '(no name)'),
          dependents: dependents.map(u => getUnitLabel(u) || t('unitNoName', null, '(no name)')).join(', '),
        }, 'Cannot delete: other units reference “{label}”: {dependents}'));
        return;
      }

      const usages = countUnitUsages(unit.id);
      if (usages > 0) {
        alert(t('unitCannotDeleteUsed', { count: usages }, 'Cannot delete: unit is used in {count} ingredients.'));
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

  const row = el('div', { class: 'unit-row' },
    labelInput, baseSelect, factorInput, removeBtn
  );
  return row;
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
  const ok = confirm(t('resetUnitsConfirm', null,
    'Reset units to defaults? All your units will be removed. Dishes that used removed units will no longer be counted in the shopping list.'));
  if (!ok) return;
  state.editingUnits = DEFAULT_UNITS.map(u => ({ ...u }));
  renderUnits();
}