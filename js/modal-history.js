// ---------- История модальных окон ----------
// Позволяет системной кнопке «Назад» закрывать верхнее модальное окно,
// а не выходить из приложения.
//
// Каждая открытая модалка = одна pushState-запись в истории.
// Системный «Назад» = popstate = закрытие верхней модалки.

const stack = []; // [{ id, onClose }]

function findByIndex(id) {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].id === id) return i;
  }
  return -1;
}

export function isModalOpen(id) {
  return findByIndex(id) >= 0;
}

export function openModal(id, onClose) {
  if (isModalOpen(id)) return;
  stack.push({ id, onClose });
  history.pushState({ __modal: id }, '');
}

export function closeModal(id) {
  const idx = findByIndex(id);
  if (idx < 0) return;
  const steps = stack.length - idx;
  history.go(-steps);
}

export function closeAllModals() {
  if (stack.length === 0) return;
  history.go(-stack.length);
}

window.addEventListener('popstate', () => {
  const state = history.state;
  const targetId = state && state.__modal;

  if (!targetId) {
    while (stack.length) {
      const entry = stack.pop();
      try { entry.onClose(); } catch (e) { console.error('onClose error:', e); }
    }
    return;
  }

  const targetIdx = findByIndex(targetId);
  if (targetIdx < 0) {
    while (stack.length) {
      const entry = stack.pop();
      try { entry.onClose(); } catch (e) { console.error('onClose error:', e); }
    }
    return;
  }

  while (stack.length > targetIdx + 1) {
    const entry = stack.pop();
    try { entry.onClose(); } catch (e) { console.error('onClose error:', e); }
  }
});