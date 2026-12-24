// ---------- Единицы измерения по умолчанию ----------
const DEFAULT_UNITS = [
  { id: 'g',     label: 'г',       baseId: null,   factor: 1,    builtin: true },
  { id: 'kg',    label: 'кг',      baseId: 'g',    factor: 1000, builtin: true },
  { id: 'ml',    label: 'мл',      baseId: null,   factor: 1,    builtin: true },
  { id: 'l',     label: 'л',       baseId: 'ml',   factor: 1000, builtin: true },
  { id: 'tsp',   label: 'ч. л.',   baseId: 'ml',   factor: 5,    builtin: true },
  { id: 'tbsp',  label: 'ст. л.',  baseId: 'ml',   factor: 15,   builtin: true },
  { id: 'glass', label: 'стакан',  baseId: 'ml',   factor: 250,  builtin: true },
  { id: 'pcs',   label: 'шт',      baseId: null,   factor: 1,    builtin: true },
];

const STORAGE_KEY = 'shopping-list-v1';

// ---------- Состояние ----------
const state = {
  dishes: [],
  bought: {},
  excludedDishes: {},
  collapsedCategories: {},
  units: [],
  activeTab: 'dishes',
};

let editing = null;        // редактируемое блюдо
let editingUnits = null;   // редактируемый набор единиц
let pendingImport = null;  // колбэк для импорта файла

// ---------- Утилиты ----------
function uuid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function normalizeName(s) {
  return (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

// ---------- Хранилище ----------
function load() {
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

function save() {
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

// ---------- Единицы ----------
function getUnit(id) {
  return state.units.find(u => u.id === id) || null;
}

function getRootId(unitId) {
  let u = getUnit(unitId);
  let guard = 0;
  while (u && u.baseId && guard++ < 100) {
    u = getUnit(u.baseId);
  }
  return u ? u.id : unitId;
}

function getFactorToRoot(unitId) {
  let factor = 1;
  let u = getUnit(unitId);
  let guard = 0;
  while (u && u.baseId && guard++ < 100) {
    factor *= u.factor;
    u = getUnit(u.baseId);
  }
  return factor;
}

// ---------- Выбор блюд и множитель ----------
function isDishSelected(dishId) {
  return !state.excludedDishes[dishId];
}

function dishMultiplier(dish) {
  return (typeof dish.multiplier === 'number' && dish.multiplier > 0)
    ? dish.multiplier : 1;
}

// ---------- Агрегация ----------
function aggregate() {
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

function formatAmount(item) {
  const a = item.amount;
  const rootId = item.rootId;
  const root = getUnit(rootId);

  if (rootId === 'g') {
    const kg = getUnit('kg');
    if (kg && getRootId('kg') === 'g' && getFactorToRoot('kg') === 1000 && a >= 1000) {
      return `${round2(a / 1000)} ${kg.label}`;
    }
  } else if (rootId === 'ml') {
    const l = getUnit('l');
    if (l && getRootId('l') === 'ml' && getFactorToRoot('l') === 1000 && a >= 1000) {
      return `${round2(a / 1000)} ${l.label}`;
    }
  }

  return `${round2(a)} ${root ? root.label : rootId}`;
}

// ---------- Автодополнение ингредиентов ----------
function buildIngredientIndex(excludeId) {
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
  if (editing) {
    for (const ing of editing.ingredients) add(ing);
  }
  return map;
}

function bestUnit(entry) {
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

function findSuggestions(query, excludeId, limit = 8) {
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
function getAllCategories() {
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

function findCategorySuggestions(query, limit = 8) {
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

  input.value = editing ? (editing.category || '') : '';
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
    if (editing) editing.category = cat;
    hideSuggestions();
  }

  input.addEventListener('input', () => {
    if (editing) editing.category = input.value;
    showSuggestions();
  });

  input.addEventListener('focus', () => {
    showSuggestions();
  });

  input.addEventListener('blur', () => {
    setTimeout(hideSuggestions, 150);
  });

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

// ---------- Рендер: блюда ----------
function createDishCard(dish) {
  const count = (dish.ingredients || []).length;
  const summary = count
    ? `${count} ${plural(count, 'ингредиент', 'ингредиента', 'ингредиентов')}`
    : 'без ингредиентов';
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
    'aria-label': `Включить «${dish.name}» в список покупок`,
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
    'aria-label': `Количество порций для «${dish.name}»`,
    onfocus: (e) => e.target.select(),
    oninput: (e) => {
      const raw = e.target.value;
      const v = parseFloat(raw);
      if (raw !== '' && Number.isFinite(v) && v > 0) {
        dish.multiplier = v;
        save();
        card.classList.toggle('has-multiplier', v !== 1);
      }
    },
    onblur: (e) => {
      const raw = e.target.value;
      const v = parseFloat(raw);
      if (raw === '' || !Number.isFinite(v) || v <= 0) {
        e.target.value = '1';
        dish.multiplier = 1;
        save();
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

function refreshSelectionCheckboxes() {
  const total = state.dishes.length;
  const selected = state.dishes.filter(d => isDishSelected(d.id)).length;

  const selectAllCb = document.querySelector('.select-all-check');
  if (selectAllCb) {
    selectAllCb.checked = selected === total && total > 0;
    selectAllCb.indeterminate = selected > 0 && selected < total;
  }
  const selectAllLabel = document.querySelector('.select-all-label');
  if (selectAllLabel) {
    selectAllLabel.textContent = (selected === total || selected === 0)
      ? 'Выбрать всё'
      : `Выбрано ${selected} из ${total}`;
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

function renderDishes() {
  const list = document.getElementById('dishes-list');
  list.innerHTML = '';

  if (!state.dishes.length) {
    list.append(el('p', { class: 'empty' }, 'Пока нет блюд. Нажмите «Добавить блюдо».'));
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

  const selectAllLabelText = (selected === total || selected === 0)
    ? 'Выбрать всё'
    : `Выбрано ${selected} из ${total}`;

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

    const groupEl = el('div', {
      class: 'dish-group' + (collapsed ? ' collapsed' : ''),
    });

    const groupCb = el('input', {
      type: 'checkbox',
      class: 'dish-group-check',
      'aria-label': `Включить категорию «${group.name || 'Без категории'}»`,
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
      el('span', { class: 'dish-group-name' }, group.name || 'Без категории'),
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

// ---------- Рендер: покупки ----------
function renderShopping() {
  const list = document.getElementById('shopping-list');
  list.innerHTML = '';

  const items = aggregate();
  if (!items.length) {
    let msg;
    if (state.dishes.length === 0) {
      msg = 'Список пуст. Добавьте блюда с ингредиентами.';
    } else {
      const selectedCount = state.dishes.filter(d => isDishSelected(d.id)).length;
      msg = selectedCount === 0
        ? 'Нет выбранных блюд. Отметьте галочками на вкладке «Блюда».'
        : 'У выбранных блюд нет ингредиентов.';
    }
    list.append(el('p', { class: 'empty' }, msg));
    return;
  }

  for (const item of items) {
    const roundedAmount = round2(item.amount);
    const checked = state.bought[item.key] === roundedAmount;
    const li = el('div', { class: 'shopping-item' + (checked ? ' bought' : '') });

    const cb = el('input', {
      type: 'checkbox',
      checked,
      onchange: (e) => {
        if (e.target.checked) state.bought[item.key] = roundedAmount;
        else delete state.bought[item.key];
        save();
        li.classList.toggle('bought', e.target.checked);
      },
    });

    li.append(
      cb,
      el('span', { class: 'shopping-name' }, item.name),
      el('span', { class: 'shopping-amount' }, formatAmount(item)),
    );

    if (item.mixed) {
      li.append(el('span', {
        class: 'badge',
        title: 'Ингредиент указан в разных единицах. Сложить без плотности нельзя.',
      }, '⚠'));
    }

    list.append(li);
  }
}

// ---------- Модалка блюда ----------
function newIngredient() {
  const defaultId = getUnit('g') ? 'g' : (state.units[0]?.id || '');
  return { id: uuid(), name: '', amount: '', unit: defaultId };
}

function openDishModal(dish = null) {
  if (dish) {
    editing = {
      id: dish.id,
      name: dish.name,
      category: dish.category || '',
      ingredients: (dish.ingredients || []).map(i => ({ ...i })),
      multiplier: dishMultiplier(dish),
    };
  } else {
    editing = {
      id: uuid(),
      name: '',
      category: '',
      ingredients: [newIngredient()],
      multiplier: 1,
    };
  }

  document.getElementById('dish-name').value = editing.name;
  document.getElementById('modal-title').textContent = dish ? 'Редактировать блюдо' : 'Новое блюдо';
  document.getElementById('delete-dish-btn').hidden = !dish;

  setupCategoryAutocomplete();
  renderIngredients();
  document.getElementById('dish-modal').hidden = false;
}

function closeDishModal() {
  editing = null;
  document.getElementById('dish-modal').hidden = true;
}

function renderIngredients() {
  const list = document.getElementById('ingredients-list');
  list.innerHTML = '';
  for (const ing of editing.ingredients) {
    list.append(createIngredientRow(ing));
  }
}

function createIngredientRow(ing) {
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
    placeholder: 'Ингредиент',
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
    placeholder: 'Кол-во',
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
    const opt = el('option', { value: u.id }, u.label);
    if (u.id === ing.unit) opt.selected = true;
    unitSelect.append(opt);
  }

  const row = el('div', { class: 'ingredient-row', dataset: { id: ing.id } });

  const removeBtn = el('button', {
    class: 'remove-row',
    type: 'button',
    'aria-label': 'Удалить ингредиент',
    onclick: () => {
      editing.ingredients = editing.ingredients.filter(x => x.id !== ing.id);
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
        unitObj ? el('span', { class: 'sugg-hint' }, unitObj.label) : null,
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

function saveDish() {
  editing.name = document.getElementById('dish-name').value.trim();
  editing.category = document.getElementById('dish-category').value.trim();

  if (!editing.name) {
    alert('Введите название блюда');
    return;
  }

  const cleaned = [];
  for (const ing of editing.ingredients) {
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
  editing.ingredients = cleaned;

  const idx = state.dishes.findIndex(d => d.id === editing.id);
  if (idx >= 0) state.dishes[idx] = editing;
  else state.dishes.push(editing);

  save();
  closeDishModal();
  renderAll();
}

function deleteDish() {
  if (!editing) return;
  if (!confirm(`Удалить блюдо «${editing.name || 'без названия'}»?`)) return;
  delete state.excludedDishes[editing.id];
  state.dishes = state.dishes.filter(d => d.id !== editing.id);
  save();
  closeDishModal();
  renderAll();
}

// ---------- Настройки ----------
function openSettingsModal() {
  editingUnits = state.units.map(u => ({ ...u }));
  renderUnits();
  document.getElementById('settings-modal').hidden = false;
}

function closeSettingsModal() {
  editingUnits = null;
  document.getElementById('settings-modal').hidden = true;
}

function openShareModal() {
  document.getElementById('share-modal').hidden = false;
}

function closeShareModal() {
  document.getElementById('share-modal').hidden = true;
}

function renderUnits() {
  const list = document.getElementById('units-list');
  list.innerHTML = '';
  for (const unit of editingUnits) {
    list.append(createUnitRow(unit));
  }
}

function countUnitUsages(unitId) {
  let count = 0;
  for (const dish of state.dishes) {
    for (const ing of dish.ingredients || []) {
      if (ing.unit === unitId) count++;
    }
  }
  return count;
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

  for (const u of editingUnits) {
    if (u.id === unit.id) continue;
    const opt = el('option', { value: u.id }, u.label || '(без названия)');
    if (u.id === unit.baseId) opt.selected = true;
    baseSelect.append(opt);
  }

  if (unit.builtin) {
    baseSelect.disabled = true;
  }

  const removeBtn = el('button', {
    class: 'remove-row',
    type: 'button',
    'aria-label': 'Удалить единицу',
    onclick: () => {
      if (unit.builtin) return;

      const dependents = editingUnits.filter(u => u.baseId === unit.id);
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

      editingUnits = editingUnits.filter(u => u.id !== unit.id);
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

function addUnit() {
  const newUnit = {
    id: uuid(),
    label: '',
    baseId: null,
    factor: 1,
    builtin: false,
  };
  editingUnits.push(newUnit);
  const row = createUnitRow(newUnit);
  document.getElementById('units-list').append(row);
  row.querySelector('.unit-label').focus();
}

function validateUnits(units) {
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

function saveSettings() {
  const err = validateUnits(editingUnits);
  if (err) {
    alert(err);
    return;
  }

  state.units = editingUnits.map(u => ({ ...u }));
  save();
  closeSettingsModal();
  renderAll();
}

function resetUnits() {
  const ok = confirm(
    'Сбросить единицы к стандартным? Все ваши единицы будут удалены. ' +
    'Блюда, где использовались удалённые единицы, перестанут учитываться в списке покупок.'
  );
  if (!ok) return;
  editingUnits = DEFAULT_UNITS.map(u => ({ ...u }));
  renderUnits();
}

// ---------- Экспорт / импорт JSON ----------
function dateStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_` +
         `${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function downloadJson(data, filename) {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickFile(callback) {
  pendingImport = callback;
  const input = document.getElementById('file-input');
  input.value = '';
  input.click();
}

function handleFileInput(e) {
  const file = e.target.files && e.target.files[0];
  if (!file || !pendingImport) return;

  const cb = pendingImport;
  pendingImport = null;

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

function exportUnits() {
  const data = {
    type: 'shopping-list-settings',
    version: 1,
    exportedAt: new Date().toISOString(),
    units: state.units,
  };
  downloadJson(data, `shopping-list-settings-${dateStamp()}.json`);
}

function exportDishes() {
  const data = {
    type: 'shopping-list-dishes',
    version: 1,
    exportedAt: new Date().toISOString(),
    dishes: state.dishes,
  };
  downloadJson(data, `shopping-list-dishes-${dateStamp()}.json`);
}

function aggregateIngredients(ingredients) {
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

function recipesEqual(a, b) {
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

function importUnits(data) {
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
  save();
  closeShareModal();
  closeSettingsModal();
  renderAll();
  alert(`Загружено ${units.length} единиц.`);
}

function importDishes(data) {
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

  save();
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

  save();
  closeShareModal();
  closeSettingsModal();
  renderAll();
  alert(msg);

  alert(msg);
}

// ---------- Вкладки ----------
function setTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.tabbar button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.getElementById('dishes-view').hidden = tab !== 'dishes';
  document.getElementById('shopping-view').hidden = tab !== 'shopping';
  if (tab === 'shopping') renderShopping();
}

function renderAll() {
  renderDishes();
  setTab(state.activeTab);
}

// ---------- Инициализация ----------
function init() {
  load();

  document.getElementById('add-dish-btn').addEventListener('click', () => openDishModal());
  document.getElementById('modal-cancel').addEventListener('click', closeDishModal);
  document.getElementById('modal-save').addEventListener('click', saveDish);
  document.getElementById('delete-dish-btn').addEventListener('click', deleteDish);

  document.getElementById('settings-btn').addEventListener('click', openSettingsModal);
  document.getElementById('settings-cancel').addEventListener('click', closeSettingsModal);
  document.getElementById('settings-save').addEventListener('click', saveSettings);
  document.getElementById('add-unit-btn').addEventListener('click', addUnit);
  document.getElementById('reset-units-btn').addEventListener('click', resetUnits);

  document.getElementById('settings-share').addEventListener('click', openShareModal);
  document.getElementById('share-cancel').addEventListener('click', closeShareModal);

  document.getElementById('export-units-btn').addEventListener('click', exportUnits);
  document.getElementById('import-units-btn').addEventListener('click', () => pickFile(importUnits));
  document.getElementById('export-dishes-btn').addEventListener('click', exportDishes);
  document.getElementById('import-dishes-btn').addEventListener('click', () => pickFile(importDishes));
  document.getElementById('file-input').addEventListener('change', handleFileInput);

  document.getElementById('add-ingredient-btn').addEventListener('click', () => {
    const ing = newIngredient();
    editing.ingredients.push(ing);
    const row = createIngredientRow(ing);
    document.getElementById('ingredients-list').append(row);
    row.querySelector('.ing-name').focus();
  });

  document.querySelectorAll('.tabbar button').forEach(btn => {
    btn.addEventListener('click', () => setTab(btn.dataset.tab));
  });

  renderAll();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js')
        .catch(err => console.warn('Service Worker не зарегистрирован:', err));
    });
  }
}

document.addEventListener('DOMContentLoaded', init);