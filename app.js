// ---------- Единицы измерения ----------
// 1 стакан = 250 мл, 1 ст.л. = 15 мл, 1 ч.л. = 5 мл — стандартные допущения.
const UNITS = {
  g:     { family: 'mass',   toBase: 1,    label: 'г' },
  kg:    { family: 'mass',   toBase: 1000, label: 'кг' },
  ml:    { family: 'volume', toBase: 1,    label: 'мл' },
  tsp:   { family: 'volume', toBase: 5,    label: 'ч. л.' },
  tbsp:  { family: 'volume', toBase: 15,   label: 'ст. л.' },
  glass: { family: 'volume', toBase: 250,  label: 'стакан' },
  pcs:   { family: 'count',  toBase: 1,    label: 'шт' },
};

const STORAGE_KEY = 'shopping-list-v1';

// ---------- Состояние ----------
const state = {
  dishes: [],   // [{ id, name, ingredients: [{ id, name, amount, unit }] }]
  bought: {},   // { 'мука|mass': true }
  activeTab: 'dishes',
};

let editing = null; // редактируемое блюдо (копия) или null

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
    if (!raw) return;
    const data = JSON.parse(raw);
    state.dishes = Array.isArray(data.dishes) ? data.dishes : [];
    state.bought = data.bought && typeof data.bought === 'object' ? data.bought : {};
  } catch (e) {
    console.error('Ошибка загрузки:', e);
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      dishes: state.dishes,
      bought: state.bought,
    }));
  } catch (e) {
    console.error('Ошибка сохранения:', e);
  }
}

// ---------- Агрегация ----------
function aggregate() {
  const map = new Map();

  for (const dish of state.dishes) {
    for (const ing of dish.ingredients || []) {
      const name = (ing.name || '').trim();
      const amount = parseFloat(ing.amount);
      const unit = UNITS[ing.unit];
      if (!name || !(amount > 0) || !unit) continue;

      const norm = normalizeName(name);
      const key = `${norm}|${unit.family}`;

      let entry = map.get(key);
      if (!entry) {
        entry = { key, name, norm, family: unit.family, amount: 0 };
        map.set(key, entry);
      }
      entry.amount += amount * unit.toBase;
    }
  }

  // Один и тот же ингредиент в разных семействах (г vs стаканы) — помечаем
  const families = new Map();
  for (const it of map.values()) {
    if (!families.has(it.norm)) families.set(it.norm, new Set());
    families.get(it.norm).add(it.family);
  }
  const items = [...map.values()];
  for (const it of items) it.mixed = families.get(it.norm).size > 1;

  items.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return items;
}

function formatAmount(item) {
  const a = item.amount;
  if (item.family === 'mass') {
    return a >= 1000 ? `${round2(a / 1000)} кг` : `${round2(a)} г`;
  }
  if (item.family === 'volume') {
    return a >= 1000 ? `${round2(a / 1000)} л` : `${round2(a)} мл`;
  }
  return `${round2(a)} шт`;
}

// ---------- Автодополнение ----------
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
    if (ing.unit && UNITS[ing.unit]) {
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
    if (count > max && UNITS[unit]) {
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

// ---------- Рендер ----------
function renderDishes() {
  const list = document.getElementById('dishes-list');
  list.innerHTML = '';

  if (!state.dishes.length) {
    list.append(el('p', { class: 'empty' }, 'Пока нет блюд. Нажмите «Добавить блюдо».'));
    return;
  }

  for (const dish of state.dishes) {
    const count = (dish.ingredients || []).length;
    const summary = count
      ? `${count} ${plural(count, 'ингредиент', 'ингредиента', 'ингредиентов')}`
      : 'без ингредиентов';

    list.append(el('button', {
      class: 'dish-card',
      type: 'button',
      onclick: () => openDishModal(dish),
    },
      el('span', { class: 'dish-name' }, dish.name),
      el('span', { class: 'dish-summary' }, summary),
    ));
  }
}

function renderShopping() {
  const list = document.getElementById('shopping-list');
  list.innerHTML = '';

  const items = aggregate();
  if (!items.length) {
    list.append(el('p', { class: 'empty' }, 'Список пуст. Добавьте блюда с ингредиентами.'));
    return;
  }

  for (const item of items) {
    const checked = !!state.bought[item.key];
    const li = el('div', { class: 'shopping-item' + (checked ? ' bought' : '') });

    const cb = el('input', {
      type: 'checkbox',
      checked,
      onchange: (e) => {
        if (e.target.checked) state.bought[item.key] = true;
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
        title: 'Ингредиент указан в разных единицах (например, граммы и стаканы). Сложить без плотности нельзя.',
      }, '⚠'));
    }

    list.append(li);
  }
}

// ---------- Модальное окно блюда ----------
function newIngredient() {
  return { id: uuid(), name: '', amount: '', unit: 'g' };
}

function openDishModal(dish = null) {
  if (dish) {
    editing = {
      id: dish.id,
      name: dish.name,
      ingredients: (dish.ingredients || []).map(i => ({ ...i })),
    };
  } else {
    editing = { id: uuid(), name: '', ingredients: [newIngredient()] };
  }

  document.getElementById('dish-name').value = editing.name;
  document.getElementById('modal-title').textContent = dish ? 'Редактировать блюдо' : 'Новое блюдо';
  document.getElementById('delete-dish-btn').hidden = !dish;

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
  // Для существующего ингредиента считаем, что единицу уже выбирал пользователь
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
      // Даём клику по подсказке сработать до скрытия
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
  for (const [key, u] of Object.entries(UNITS)) {
    const opt = el('option', { value: key }, u.label);
    if (key === ing.unit) opt.selected = true;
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
      const li = el('li', {
        onpointerdown: (e) => {
          e.preventDefault();
          pick(entry);
        },
      },
        entry.name,
        bu ? el('span', { class: 'sugg-hint' }, UNITS[bu].label) : null,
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
      if (bu) {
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
  if (!editing.name) {
    alert('Введите название блюда');
    return;
  }

  const cleaned = [];
  for (const ing of editing.ingredients) {
    const name = (ing.name || '').trim();
    const amount = parseFloat(ing.amount);
    if (!name || !(amount > 0)) continue;
    cleaned.push({
      id: ing.id,
      name,
      amount,
      unit: UNITS[ing.unit] ? ing.unit : 'g',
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
  state.dishes = state.dishes.filter(d => d.id !== editing.id);
  save();
  closeDishModal();
  renderAll();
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