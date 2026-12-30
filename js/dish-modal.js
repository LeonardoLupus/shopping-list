// ---------- Модалка блюда ----------
import { state } from './state.js';
import { el, uuid } from './utils.js';
import { saveData } from './storage.js';
import { getUnit, getUnitLabel } from './units.js';
import { openModal, closeModal } from './modal-history.js';
import { findSuggestions, bestUnit, findCategorySuggestions, dishMultiplier } from './data.js';
import { renderAll } from './views.js';
import { t } from './i18n.js';

export function newIngredient() {
  const defaultId = getUnit('g') ? 'g' : (state.units[0]?.id || '');
  return { id: uuid(), name: '', amount: '', unit: defaultId };
}

export function openDishModal(dish = null) {
  if (dish) {
    state.editing = {
      id: dish.id,
      name: dish.name,
      category: dish.category || '',
      description: dish.description || '',
      ingredients: (dish.ingredients || []).map(i => ({ ...i })),
      multiplier: dishMultiplier(dish),
    };
  } else {
    state.editing = {
      id: uuid(),
      name: '',
      category: '',
      description: '',
      ingredients: [newIngredient()],
      multiplier: 1,
    };
  }

  document.getElementById('dish-name').value = state.editing.name;
  document.getElementById('dish-description').value = state.editing.description || '';
  document.getElementById('modal-title').textContent = dish
    ? t('dishModalEdit', null, 'Edit dish')
    : t('dishModalNew', null, 'New dish');
  document.getElementById('delete-dish-btn').hidden = !dish;

  setupCategoryAutocomplete();
  renderIngredients();
  document.getElementById('dish-modal').hidden = false;
  openModal('dish', () => {
    state.editing = null;
    document.getElementById('dish-modal').hidden = true;
  });
}

export function closeDishModal() {
  closeModal('dish');
}

function renderIngredients() {
  const list = document.getElementById('ingredients-list');
  list.innerHTML = '';
  for (const ing of state.editing.ingredients) {
    list.append(createIngredientRow(ing));
  }
}

export function createIngredientRow(ing) {
  if (!getUnit(ing.unit)) {
    const rootUnit = state.units.find(u => !u.baseId) || state.units[0];
    if (rootUnit) ing.unit = rootUnit.id;
  }

  let unitManuallySet = !!ing.name;
  let activeIndex = -1;
  let currentSuggestions = [];

  const suggestionsEl = el('ul', { class: 'suggestions', hidden: true });

  const nameInput = el('input', {
    class: 'ing-name',
    type: 'text',
    placeholder: t('ingredientPlaceholder', null, 'Ingredient'),
    value: ing.name || '',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: false,
    oninput: (e) => {
      ing.name = e.target.value;
      showSuggestions();
    },
    onfocus: () => {
      if (nameInput.value.trim()) showSuggestions();
    },
    onblur: () => {
      setTimeout(hideSuggestions, 150);
    },
    onkeydown: (e) => {
      if (suggestionsEl.hidden) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIndex = Math.min(activeIndex + 1, currentSuggestions.length - 1);
        highlight();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIndex = Math.max(activeIndex - 1, 0);
        highlight();
      } else if (e.key === 'Enter') {
        if (currentSuggestions.length) {
          e.preventDefault();
          const idx = activeIndex >= 0 ? activeIndex : 0;
          pick(currentSuggestions[idx].entry);
        }
      } else if (e.key === 'Escape') {
        hideSuggestions();
      }
    },
  });

  const amountInput = el('input', {
    class: 'ing-amount',
    type: 'number',
    inputmode: 'decimal',
    min: '0',
    step: 'any',
    placeholder: t('amountPlaceholder', null, 'Amount'),
    value: ing.amount ?? '',
    oninput: (e) => { ing.amount = e.target.value; },
  });

  const unitSelect = el('select', {
    class: 'ing-unit',
    onchange: (e) => {
      ing.unit = e.target.value;
      unitManuallySet = true;
    },
  });
  for (const u of state.units) {
    const opt = el('option', { value: u.id }, getUnitLabel(u));
    if (u.id === ing.unit) opt.selected = true;
    unitSelect.append(opt);
  }

  const row = el('div', { class: 'ingredient-row', dataset: { id: ing.id } });

  const removeBtn = el('button', {
    class: 'remove-row',
    type: 'button',
    'aria-label': t('removeIngredientAria', null, 'Remove ingredient'),
    onclick: () => {
      state.editing.ingredients = state.editing.ingredients.filter(x => x.id !== ing.id);
      row.remove();
    },
  }, '×');

  const nameWrap = el('div', { class: 'ing-name-wrap' }, nameInput, suggestionsEl);

  function showSuggestions() {
    currentSuggestions = findSuggestions(nameInput.value, ing.id);
    activeIndex = -1;
    suggestionsEl.innerHTML = '';

    if (!currentSuggestions.length) {
      suggestionsEl.hidden = true;
      return;
    }

    for (const { entry } of currentSuggestions) {
      const bu = bestUnit(entry);
      const unitObj = bu ? getUnit(bu) : null;
      const li = el('li', {
        onpointerdown: (e) => {
          e.preventDefault();
          pick(entry);
        },
      },
        entry.name,
        unitObj ? el('span', { class: 'sugg-hint' }, getUnitLabel(unitObj)) : null,
      );
      suggestionsEl.append(li);
    }
    suggestionsEl.hidden = false;
  }

  function hideSuggestions() {
    suggestionsEl.hidden = true;
    activeIndex = -1;
    currentSuggestions = [];
  }

  function highlight() {
    Array.from(suggestionsEl.children).forEach((li, i) => {
      li.classList.toggle('active', i === activeIndex);
    });
    const active = suggestionsEl.children[activeIndex];
    if (active && active.scrollIntoView) {
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  function pick(entry) {
    ing.name = entry.name;
    nameInput.value = entry.name;
    if (!unitManuallySet) {
      const bu = bestUnit(entry);
      if (bu && getUnit(bu)) {
        ing.unit = bu;
        unitSelect.value = bu;
      }
    }
    hideSuggestions();
    amountInput.focus();
  }

  row.append(nameWrap, amountInput, unitSelect, removeBtn);
  return row;
}

export function saveDish() {
  state.editing.name = document.getElementById('dish-name').value.trim();
  state.editing.category = document.getElementById('dish-category').value.trim();
  state.editing.description = document.getElementById('dish-description').value.trim();

  if (!state.editing.name) {
    alert(t('dishNameRequired', null, 'Enter dish name'));
    return;
  }

  const cleaned = [];
  for (const ing of state.editing.ingredients) {
    const name = (ing.name || '').trim();
    const amount = parseFloat(ing.amount);
    if (!name || !(amount > 0)) continue;
    if (!getUnit(ing.unit)) continue;
    cleaned.push({
      id: ing.id,
      name,
      amount,
      unit: ing.unit,
    });
  }
  state.editing.ingredients = cleaned;

  const idx = state.dishes.findIndex(d => d.id === state.editing.id);
  if (idx >= 0) state.dishes[idx] = state.editing;
  else state.dishes.push(state.editing);

  saveData();
  closeDishModal();
  renderAll();
}

export function deleteDish() {
  if (!state.editing) return;
  const name = state.editing.name || t('dishUntitled', null, 'untitled');
  if (!confirm(t('deleteDishConfirm', { name }, 'Delete dish “{name}”?'))) return;
  delete state.excludedDishes[state.editing.id];
  state.dishes = state.dishes.filter(d => d.id !== state.editing.id);
  saveData();
  closeDishModal();
  renderAll();
}

// ---------- Автодополнение категории (внутреннее) ----------
let _categoryListenersAttached = false;

function setupCategoryAutocomplete() {
  const input = document.getElementById('dish-category');
  const wrap = input.parentElement;

  let suggestionsEl = wrap.querySelector('.suggestions');
  if (!suggestionsEl) {
    suggestionsEl = el('ul', { class: 'suggestions', hidden: true });
    wrap.append(suggestionsEl);
  }

  if (!_categoryListenersAttached) {
    _categoryListenersAttached = true;
    attachCategoryListeners(input, suggestionsEl);
  }

  input.value = state.editing ? (state.editing.category || '') : '';
  suggestionsEl.hidden = true;
  suggestionsEl.innerHTML = '';
}

function attachCategoryListeners(input, suggestionsEl) {
  let activeIndex = -1;
  let currentSuggestions = [];

  function showSuggestions() {
    currentSuggestions = findCategorySuggestions(input.value);
    activeIndex = -1;
    suggestionsEl.innerHTML = '';

    if (!currentSuggestions.length) {
      suggestionsEl.hidden = true;
      return;
    }

    for (const cat of currentSuggestions) {
      const li = el('li', {
        onpointerdown: (e) => {
          e.preventDefault();
          pick(cat);
        },
      }, cat);
      suggestionsEl.append(li);
    }
    suggestionsEl.hidden = false;
  }

  function hideSuggestions() {
    suggestionsEl.hidden = true;
    activeIndex = -1;
    currentSuggestions = [];
  }

  function highlight() {
    Array.from(suggestionsEl.children).forEach((li, i) => {
      li.classList.toggle('active', i === activeIndex);
    });
    const active = suggestionsEl.children[activeIndex];
    if (active && active.scrollIntoView) {
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  function pick(cat) {
    input.value = cat;
    if (state.editing) state.editing.category = cat;
    hideSuggestions();
  }

  input.addEventListener('input', () => {
    if (state.editing) state.editing.category = input.value;
    showSuggestions();
  });

  input.addEventListener('focus', () => showSuggestions());
  input.addEventListener('blur', () => setTimeout(hideSuggestions, 150));

  input.addEventListener('keydown', (e) => {
    if (suggestionsEl.hidden) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIndex = Math.min(activeIndex + 1, currentSuggestions.length - 1);
      highlight();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIndex = Math.max(activeIndex - 1, 0);
      highlight();
    } else if (e.key === 'Enter') {
      if (currentSuggestions.length) {
        e.preventDefault();
        const idx = activeIndex >= 0 ? activeIndex : 0;
        pick(currentSuggestions[idx]);
      }
    } else if (e.key === 'Escape') {
      hideSuggestions();
    }
  });
}