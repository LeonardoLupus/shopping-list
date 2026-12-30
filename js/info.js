// ---------- Модалка «Информация» ----------
import { openModal, closeModal } from './modal-history.js';

export function openInfoModal() {
  document.getElementById('info-modal').hidden = false;
  openModal('info', () => {
    document.getElementById('info-modal').hidden = true;
  });
}

export function closeInfoModal() {
  closeModal('info');
}

export function setupInfoModal() {
  const infoBtn = document.getElementById('info-btn');
  if (infoBtn) infoBtn.addEventListener('click', openInfoModal);

  const infoCancel = document.getElementById('info-cancel');
  if (infoCancel) infoCancel.addEventListener('click', closeInfoModal);
}