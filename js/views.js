// ---------- Вкладки и полный перерендер ----------
import { state } from './state.js';
import { renderDishes } from './dishes-list.js';
import { renderShopping } from './shopping.js';

let _backInFlight = false;

export function setTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.tabbar button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.getElementById('dishes-view').hidden = tab !== 'dishes';
  document.getElementById('shopping-view').hidden = tab !== 'shopping';

  const addBar = document.getElementById('add-dish-bar');
  if (addBar) addBar.hidden = tab !== 'dishes';

  const copyBtn = document.getElementById('copy-btn');
  if (copyBtn) copyBtn.hidden = tab !== 'shopping';

  const infoBtn = document.getElementById('info-btn');
  if (infoBtn) infoBtn.classList.toggle('shifted', tab === 'shopping');

  if (tab === 'shopping') renderShopping();
}

// Вызывается при клике по кнопке вкладки.
// Управляет историей: переход Блюда → Покупки пушит запись,
// чтобы системная кнопка «Назад» вернула на «Блюда».
export function switchTab(tab) {
  if (tab === state.activeTab) return;

  if (tab === 'shopping') {
    setTab('shopping');
    history.pushState({ __tab: 'shopping' }, '');
    return;
  }

  // tab === 'dishes'
  if (history.state && history.state.__tab === 'shopping') {
    if (_backInFlight) return;
    _backInFlight = true;
    history.back();
  } else {
    setTab('dishes');
  }
}

// Реакция на системную кнопку «Назад» (popstate).
window.addEventListener('popstate', () => {
  _backInFlight = false;
  const s = history.state;
  const tabFromState = s && s.__tab;

  if (tabFromState === 'shopping') {
    if (state.activeTab !== 'shopping') setTab('shopping');
  } else {
    if (state.activeTab === 'shopping') setTab('dishes');
  }
});

export function renderAll() {
  renderDishes();
  setTab(state.activeTab);
}