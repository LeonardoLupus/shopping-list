// ---------- Список покупок ----------
import { state } from './state.js';
import { el, round2 } from './utils.js';
import { save } from './storage.js';
import { aggregate, formatAmountParts, isDishSelected } from './data.js';
import { t } from './i18n.js';

export function renderShopping() {
  const list = document.getElementById('shopping-list');
  list.innerHTML = '';

  const items = aggregate();
  if (!items.length) {
    let msg;
    if (state.dishes.length === 0) {
      msg = t('emptyShoppingEmpty', null, 'The list is empty. Add dishes with ingredients.');
    } else {
      const selectedCount = state.dishes.filter(d => isDishSelected(d.id)).length;
      msg = selectedCount === 0
        ? t('emptyShoppingNoneSelected', null, 'No dishes selected. Check dishes on the “Dishes” tab.')
        : t('emptyShoppingNoIngredients', null, 'Selected dishes have no ingredients.');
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

    const parts = formatAmountParts(item);

    li.append(
      cb,
      el('span', { class: 'shopping-name' }, item.name),
      el('span', { class: 'shopping-amount' }, `${parts.value} ${parts.unit}`),
    );

    if (item.mixed) {
      li.append(el('span', {
        class: 'badge',
        title: t('mixedUnitsTooltip', null, 'Ingredient is specified in different units. Cannot sum without density.'),
      }, '⚠'));
    }

    list.append(li);
  }
}

// ---------- Копирование списка покупок ----------
async function copyTextToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // fallback ниже
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  } catch (e) {
    return false;
  }
}

export async function copyShoppingListToClipboard() {
  const items = aggregate();
  if (!items.length) {
    alert(t('copyEmpty', null, 'Shopping list is empty.'));
    return;
  }

  const lines = items.map(item => {
    const { value, unit } = formatAmountParts(item);
    return `${item.name} - ${value} (${unit})`;
  });

  const text = lines.join('\n');
  const ok = await copyTextToClipboard(text);

  if (ok) {
    alert(t('copyDone', null, 'Shopping list copied to clipboard.'));
  } else {
    alert(t('copyFailed', null, 'Could not copy to clipboard.'));
  }
}