// ---------- Список блюд ----------
import { state } from './state.js';
import { el, normalizeName } from './utils.js';
import { save, saveData } from './storage.js';
import { isDishSelected, dishMultiplier } from './data.js';
import { openDishModal } from './dish-modal.js';
import { t } from './i18n.js';

export function createDishCard(dish) {
  const count = (dish.ingredients || []).length;
  const summary = count
    ? t('ingredientsCount', { count }, '{count} ingredients')
    : t('dishNoIngredients', null, 'no ingredients');
  const selected = isDishSelected(dish.id);
  const mult = dishMultiplier(dish);

  const card = el('div', {
    class: 'dish-card' + (selected ? '' : ' dish-disabled') +
           (mult !== 1 ? ' has-multiplier' : ''),
  });

  const checkbox = el('input', {
    type: 'checkbox',
    class: 'dish-check',
    checked: selected,
    'aria-label': t('dishCheckAria', { name: dish.name }, 'Include “{name}” in shopping list'),
    onchange: (e) => {
      if (e.target.checked) delete state.excludedDishes[dish.id];
      else state.excludedDishes[dish.id] = true;
      save();
      card.classList.toggle('dish-disabled', !e.target.checked);
      refreshSelectionCheckboxes();
    },
  });

  const body = el('button', {
    type: 'button',
    class: 'dish-card-body',
    onclick: () => openDishModal(dish),
  },
    el('span', { class: 'dish-name' }, dish.name),
    el('span', { class: 'dish-summary' }, summary),
  );

  const multInput = el('input', {
    class: 'mult-input',
    type: 'number',
    inputmode: 'decimal',
    min: '0.01',
    step: 'any',
    value: String(mult),
    'aria-label': t('dishMultiplierAria', { name: dish.name }, 'Portion multiplier for “{name}”'),
    onfocus: (e) => e.target.select(),
    oninput: (e) => {
      const raw = e.target.value;
      const v = parseFloat(raw);
      if (raw !== '' && Number.isFinite(v) && v > 0) {
        dish.multiplier = v;
        saveData();
        card.classList.toggle('has-multiplier', v !== 1);
      }
    },
    onblur: (e) => {
      const raw = e.target.value;
      const v = parseFloat(raw);
      if (raw === '' || !Number.isFinite(v) || v <= 0) {
        e.target.value = '1';
        dish.multiplier = 1;
        saveData();
        card.classList.remove('has-multiplier');
      }
    },
  });

  const multWrap = el('div', { class: 'dish-multiplier' },
    el('span', { class: 'mult-symbol' }, '×'),
    multInput,
  );

  card.append(checkbox, body, multWrap);
  return card;
}

function selectAllText(selected, total) {
  if (selected === total || selected === 0) {
    return t('selectAll', null, 'Select all');
  }
  return t('selectedOfTotal', { n: selected, total }, 'Selected {n} of {total}');
}

export function refreshSelectionCheckboxes() {
  const total = state.dishes.length;
  const selected = state.dishes.filter(d => isDishSelected(d.id)).length;

  const selectAllCb = document.querySelector('.select-all-check');
  if (selectAllCb) {
    selectAllCb.checked = selected === total && total > 0;
    selectAllCb.indeterminate = selected > 0 && selected < total;
  }
  const selectAllLabel = document.querySelector('.select-all-label');
  if (selectAllLabel) {
    selectAllLabel.textContent = selectAllText(selected, total);
  }

  document.querySelectorAll('.dish-group').forEach(groupEl => {
    const dishCbs = groupEl.querySelectorAll('.dish-check');
    const groupTotal = dishCbs.length;
    const groupSelected = Array.from(dishCbs).filter(cb => cb.checked).length;
    const groupCb = groupEl.querySelector('.dish-group-check');
    if (groupCb) {
      groupCb.checked = groupSelected === groupTotal && groupTotal > 0;
      groupCb.indeterminate = groupSelected > 0 && groupSelected < groupTotal;
    }
  });
}

export function renderDishes() {
  const list = document.getElementById('dishes-list');
  list.innerHTML = '';

  if (!state.dishes.length) {
    list.append(el('p', { class: 'empty' },
      t('emptyNoDishes', null, 'No dishes yet. Tap “Add dish”.')));
    return;
  }

  const total = state.dishes.length;
  const selected = state.dishes.filter(d => isDishSelected(d.id)).length;

  const selectAllCb = el('input', {
    type: 'checkbox',
    class: 'select-all-check',
    onchange: (e) => {
      if (e.target.checked) {
        state.excludedDishes = {};
      } else {
        for (const d of state.dishes) state.excludedDishes[d.id] = true;
      }
      save();
      renderDishes();
    },
  });
  selectAllCb.checked = selected === total && total > 0;
  selectAllCb.indeterminate = selected > 0 && selected < total;

  const selectAllLabelText = selectAllText(selected, total);

  list.append(el('label', { class: 'select-all-row' },
    selectAllCb,
    el('span', { class: 'select-all-label' }, selectAllLabelText),
  ));

  const groups = new Map();
  for (const dish of state.dishes) {
    const cat = (dish.category || '').trim();
    const norm = cat ? normalizeName(cat) : '';
    let group = groups.get(norm);
    if (!group) {
      group = { name: cat, norm, dishes: [] };
      groups.set(norm, group);
    }
    group.dishes.push(dish);
  }

  for (const key of Object.keys(state.collapsedCategories)) {
    if (!groups.has(key)) delete state.collapsedCategories[key];
  }

  const sortedGroups = [...groups.entries()].sort((a, b) => {
    const aEmpty = a[1].name === '';
    const bEmpty = b[1].name === '';
    if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
    return a[1].name.localeCompare(b[1].name, 'ru');
  });

  for (const [, group] of sortedGroups) {
    group.dishes.sort((a, b) => a.name.localeCompare(b.name, 'ru'));

    const groupSelected = group.dishes.filter(d => isDishSelected(d.id)).length;
    const groupTotal = group.dishes.length;
    const collapsed = !!state.collapsedCategories[group.norm];
    const groupName = group.name || t('noCategory', null, 'No category');

    const groupEl = el('div', {
      class: 'dish-group' + (collapsed ? ' collapsed' : ''),
    });

    const groupCb = el('input', {
      type: 'checkbox',
      class: 'dish-group-check',
      'aria-label': t('dishGroupToggleAria', { category: groupName }, 'Include category “{category}”'),
      onchange: (e) => {
        if (e.target.checked) {
          for (const d of group.dishes) delete state.excludedDishes[d.id];
        } else {
          for (const d of group.dishes) state.excludedDishes[d.id] = true;
        }
        save();
        renderDishes();
      },
    });
    groupCb.checked = groupSelected === groupTotal && groupTotal > 0;
    groupCb.indeterminate = groupSelected > 0 && groupSelected < groupTotal;

    const toggleBtn = el('button', {
      type: 'button',
      class: 'dish-group-toggle',
      'aria-expanded': String(!collapsed),
      onclick: () => {
        const nowCollapsed = !state.collapsedCategories[group.norm];
        if (nowCollapsed) state.collapsedCategories[group.norm] = true;
        else delete state.collapsedCategories[group.norm];
        save();
        groupEl.classList.toggle('collapsed', nowCollapsed);
        toggleBtn.setAttribute('aria-expanded', String(!nowCollapsed));
      },
    },
      el('span', { class: 'dish-group-arrow' }, '▾'),
      el('span', { class: 'dish-group-name' }, groupName),
      el('span', { class: 'dish-group-count' }, `(${groupTotal})`),
    );

    const header = el('div', { class: 'dish-group-header' }, groupCb, toggleBtn);

    const body = el('div', { class: 'dish-group-body' });
    for (const dish of group.dishes) {
      body.append(createDishCard(dish));
    }

    groupEl.append(header, body);
    list.append(groupEl);
  }
}