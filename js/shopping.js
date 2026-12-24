// ---------- Список покупок ----------
import { state } from './state.js';
import { el, round2 } from './utils.js';
import { save } from './storage.js';
import { aggregate, formatAmount, isDishSelected } from './data.js';
import { label } from './ui-config.js';

export function renderShopping() {
  const list = document.getElementById('shopping-list');
  list.innerHTML = '';

  const items = aggregate();
  if (!items.length) {
    let msg;
    if (state.dishes.length === 0) {
      msg = label('emptyShoppingEmpty', 'Список пуст. Добавьте блюда с ингредиентами.');
    } else {
      const selectedCount = state.dishes.filter(d => isDishSelected(d.id)).length;
      msg = selectedCount === 0
        ? label('emptyShoppingNoneSelected', 'Нет выбранных блюд. Отметьте галочками на вкладке «Блюда».')
        : label('emptyShoppingNoIngredients', 'У выбранных блюд нет ингредиентов.');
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