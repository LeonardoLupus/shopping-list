// ---------- UI модалки «Синхронизация» ----------
import { state } from './state.js';
import { save } from './storage.js';
import {
  authorizeGoogleDrive,
  isAuthorized,
  saveJsonToDrive,
  downloadFile,
  ensureFolder,
  findFile,
} from './gdrive.js';
import { updateSyncIndicator, triggerSyncNow } from './sync.js';
import { renderAll } from './views.js';

const SYNC_FILE = 'shopping-list.json';

const DRIVE_BTN_IDS = [
  'gdrive-auth-btn',
  'gdrive-save-all-btn',
  'gdrive-load-btn',
];

let authTimeoutId = null;

function updateAuthButton() {
  const btn = document.getElementById('gdrive-auth-btn');
  if (!btn) return;
  if (isAuthorized()) {
    btn.textContent = 'Google Drive подключён ✓';
  } else {
    btn.textContent = 'Подключить Google Drive';
  }
}

function setDriveBusy(activeBtn, loadingText) {
  DRIVE_BTN_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = true;
  });
  if (activeBtn) {
    if (!activeBtn.dataset.origText) {
      activeBtn.dataset.origText = activeBtn.textContent;
    }
    activeBtn.textContent = loadingText;
    activeBtn.classList.add('is-loading');
  }
}

function clearDriveBusy() {
  DRIVE_BTN_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = false;
    el.classList.remove('is-loading');
    if (el.dataset.origText) {
      el.textContent = el.dataset.origText;
      delete el.dataset.origText;
    }
  });
  updateAuthButton();
}

function ensureAuth() {
  if (!isAuthorized()) {
    alert('Сначала подключите Google Drive (кнопка «Подключить Google Drive»).');
    return false;
  }
  return true;
}

function beginAuthFlow(btn) {
  setDriveBusy(btn, 'Подключение...');
  if (authTimeoutId) clearTimeout(authTimeoutId);
  authTimeoutId = setTimeout(() => {
    authTimeoutId = null;
    clearDriveBusy();
    alert('Авторизация не завершена. Попробуйте ещё раз.');
  }, 90000);
}

function finishAuthFlow() {
  if (authTimeoutId) {
    clearTimeout(authTimeoutId);
    authTimeoutId = null;
  }
  clearDriveBusy();
}

export function openSyncModal() {
  document.getElementById('sync-modal').hidden = false;
  updateAuthButton();
  const autosyncCheck = document.getElementById('gdrive-autosync-check');
  if (autosyncCheck) autosyncCheck.checked = !!state.sync.enabled;
  updateSyncIndicator();
}

export function closeSyncModal() {
  document.getElementById('sync-modal').hidden = true;
}

export function setupSyncModal() {
  updateAuthButton();
  updateSyncIndicator();

  window.addEventListener('gdrive:authorized', () => {
    finishAuthFlow();
    updateAuthButton();
    updateSyncIndicator();
    alert('Google Drive подключён!');
  });

  window.addEventListener('gdrive:error', (e) => {
    finishAuthFlow();
    if (e.detail === 'popup_closed_by_user') return;
    alert('Ошибка авторизации Google Drive: ' + (e.detail || 'неизвестная ошибка'));
  });

  document.getElementById('gdrive-auth-btn').addEventListener('click', () => {
    if (isAuthorized()) {
      alert('Google Drive уже подключён.');
      return;
    }
    const btn = document.getElementById('gdrive-auth-btn');
    beginAuthFlow(btn);
    authorizeGoogleDrive();
  });

  const autosyncCheck = document.getElementById('gdrive-autosync-check');
  if (autosyncCheck) {
    autosyncCheck.checked = !!state.sync.enabled;
    autosyncCheck.addEventListener('change', () => {
      if (autosyncCheck.checked && !isAuthorized()) {
        autosyncCheck.checked = false;
        alert('Сначала подключите Google Drive.');
        return;
      }
      state.sync.enabled = autosyncCheck.checked;
      save();
      updateSyncIndicator();
      if (state.sync.enabled) {
        triggerSyncNow();
      }
    });
  }

  document.getElementById('gdrive-save-all-btn').addEventListener('click', async () => {
    if (!ensureAuth()) return;
    const btn = document.getElementById('gdrive-save-all-btn');
    setDriveBusy(btn, 'Сохранение...');
    try {
      const now = new Date().toISOString();
      state.meta.updatedAt = now;
      await saveJsonToDrive(SYNC_FILE, {
        type: 'shopping-list-sync',
        version: 1,
        updatedAt: now,
        dishes: state.dishes,
        units: state.units,
      });
      state.sync.lastSyncAt = now;
      state.sync.lastError = null;
      state.sync.pending = false;
      save();
      clearDriveBusy();
      updateSyncIndicator();
      alert('Данные сохранены в Google Drive.');
    } catch (err) {
      clearDriveBusy();
      updateSyncIndicator();
      alert('Ошибка: ' + err.message);
    }
  });

  document.getElementById('gdrive-load-btn').addEventListener('click', async () => {
    if (!ensureAuth()) return;
    const btn = document.getElementById('gdrive-load-btn');
    setDriveBusy(btn, 'Загрузка...');
    try {
      const folderId = await ensureFolder();
      const fileId = await findFile(folderId, SYNC_FILE);

      let loadedData = null;

      if (fileId) {
        const text = await downloadFile(fileId);
        loadedData = JSON.parse(text);
      } else {
        // Фолбэк на старый формат: dishes.json + settings.json
        const dishesId = await findFile(folderId, 'dishes.json');
        const settingsId = await findFile(folderId, 'settings.json');
        if (dishesId || settingsId) {
          const legacy = { _isLegacy: true };
          if (dishesId) {
            try {
              const dData = JSON.parse(await downloadFile(dishesId));
              if (Array.isArray(dData.dishes)) legacy.dishes = dData.dishes;
            } catch (e) {
              console.warn('Не удалось прочитать старый dishes.json:', e);
            }
          }
          if (settingsId) {
            try {
              const sData = JSON.parse(await downloadFile(settingsId));
              if (Array.isArray(sData.units)) legacy.units = sData.units;
            } catch (e) {
              console.warn('Не удалось прочитать старый settings.json:', e);
            }
          }
          if (legacy.dishes || legacy.units) {
            loadedData = legacy;
          }
        }
      }

      clearDriveBusy();

      if (!loadedData) {
        alert('В папке Drive пока нет файлов для загрузки (ни shopping-list.json, ни старых dishes.json / settings.json).');
        return;
      }

      if (!confirm('Загрузить данные из Google Drive? Текущие блюда и настройки будут заменены.')) return;
      setDriveBusy(btn, 'Загрузка...');

      if (Array.isArray(loadedData.dishes)) state.dishes = loadedData.dishes;
      if (Array.isArray(loadedData.units)) state.units = loadedData.units;

      if (loadedData.updatedAt) {
        state.meta.updatedAt = loadedData.updatedAt;
      } else {
        // Старый формат — ставим текущее время, чтобы потом пересохраниться в единый файл
        state.meta.updatedAt = new Date().toISOString();
      }

      state.sync.lastSyncAt = new Date().toISOString();
      state.sync.lastError = null;
      state.sync.pending = false;
      save();
      renderAll();
      clearDriveBusy();
      updateSyncIndicator();
      alert('Данные загружены из Google Drive.');
    } catch (err) {
      clearDriveBusy();
      updateSyncIndicator();
      alert('Ошибка: ' + err.message);
    }
  });
}