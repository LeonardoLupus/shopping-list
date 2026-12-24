// ---------- Вкладки и полный перерендер ----------
import { state } from './state.js';
import { renderDishes } from './dishes-list.js';
import { renderShopping } from './shopping.js';

export function setTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.tabbar button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.getElementById('dishes-view').hidden = tab !== 'dishes';
  document.getElementById('shopping-view').hidden = tab !== 'shopping';
  if (tab === 'shopping') renderShopping();
}

export function renderAll() {
  renderDishes();
  setTab(state.activeTab);
}