// ---------- UI модалки «Синхронизация» ----------
import { state } from './state.js';
import { save } from './storage.js';
import {
  authorizeGoogleDrive,
  isAuthorized,
  revokeGoogleDrive,
  saveJsonToDrive,
  downloadFile,
  ensureFolder,
  findFile,
} from './gdrive.js';
import {
  updateSyncIndicator,
  checkSyncOnStartOrEnable,
  resolveSyncConflict,
} from './sync.js';
import { renderAll } from './views.js';

const SYNC_FILE = 'shopping-list.json';
const AUTH_TIMEOUT_MS = 60000;

const DRIVE_BTN_IDS = [
  'gdrive-auth-btn',
  'gdrive-disconnect-btn',
  'gdrive-save-all-btn',
  'gdrive-load-btn',
];

let authTimeoutId = null;

function updateAuthButton() {
  const btn = document.getElementById('gdrive-auth-btn');
  const disconnectBtn = document.getElementById('gdrive-disconnect-btn');
  const accountEl = document.getElementById('gdrive-account');
  const authorized = isAuthorized();

  if (btn) {
    btn.textContent = authorized ? 'Google Drive подключён ✓' : 'Подключить Google Drive';
  }
  if (disconnectBtn) {
    disconnectBtn.hidden = !authorized;
  }
  if (accountEl) {
    if (authorized) {
      accountEl.hidden = false;
      accountEl.textContent = state.sync.accountEmail
        ? 'Аккаунт: ' + state.sync.accountEmail
        : 'Аккаунт: подключён';
    } else {
      accountEl.hidden = true;
      accountEl.textContent = '';
    }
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
  }, AUTH_TIMEOUT_MS);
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

  const choiceModal = document.getElementById('sync-choice-modal');
  const choiceText = document.getElementById('sync-choice-text');
  const choicePull = document.getElementById('sync-choice-pull');
  const choicePush = document.getElementById('sync-choice-push');
  const choiceCancel = document.getElementById('sync-choice-cancel');

  function closeChoiceModal() {
    if (choiceModal) choiceModal.hidden = true;
  }

  window.addEventListener('sync:conflict', (e) => {
    const d = e.detail || {};
    if (choiceText) {
      const legacyLabel = d.isLegacy ? ' (старый формат)' : '';
      choiceText.textContent =
        `В Google Drive есть данные: ${d.remoteCount} блюд${legacyLabel}. ` +
        `В приложении: ${d.localCount} блюд. ` +
        `Что сделать?`;
    }
    if (choiceModal) choiceModal.hidden = false;
  });

  window.addEventListener('sync:autosync-disabled', () => {
    const cb = document.getElementById('gdrive-autosync-check');
    if (cb) cb.checked = false;
    updateSyncIndicator();
  });

  if (choicePull) {
    choicePull.addEventListener('click', async () => {
      closeChoiceModal();
      await resolveSyncConflict('pull');
      updateSyncIndicator();
    });
  }
  if (choicePush) {
    choicePush.addEventListener('click', async () => {
      closeChoiceModal();
      await resolveSyncConflict('push');
      updateSyncIndicator();
    });
  }
  if (choiceCancel) {
    choiceCancel.addEventListener('click', async () => {
      closeChoiceModal();
      await resolveSyncConflict('cancel');
      updateSyncIndicator();
    });
  }

  window.addEventListener('gdrive:authorized', () => {
    finishAuthFlow();
    updateAuthButton();
    updateSyncIndicator();
    alert('Google Drive подключён!');
  });

  window.addEventListener('gdrive:account', () => {
    updateAuthButton();
  });

  window.addEventListener('gdrive:expired', () => {
    finishAuthFlow();
    updateAuthButton();
    updateSyncIndicator();
  });

  window.addEventListener('gdrive:error', (e) => {
    finishAuthFlow();
    const detail = e.detail || '';
    // Пользователь сам закрыл окно / отменил — тихо, кнопка просто разблокируется
    if (detail === 'popup_closed_by_user' || detail === 'popup_closed' || detail === 'access_denied') {
      return;
    }
    if (detail === 'missing_drive_scope' || detail === 'insufficient_permissions') {
      alert('Доступ к Google Drive не был предоставлен. Нажмите «Подключить Google Drive» ещё раз и обязательно отметьте галочку разрешения на доступ к Google Drive.');
      return;
    }
    if (detail === 'popup_failed_to_open') {
      alert('Не удалось открыть окно Google. Проверьте, что всплывающие окна не заблокированы.');
      return;
    }
    if (detail === 'not_initialized') {
      alert('Google Drive не инициализирован. Проверьте clientId в manifest.json.');
      return;
    }
    alert('Ошибка авторизации Google Drive: ' + detail);
  });

  const authBtn = document.getElementById('gdrive-auth-btn');
  if (authBtn) {
    authBtn.addEventListener('click', () => {
      if (isAuthorized()) {
        alert('Google Drive уже подключён. Чтобы сменить аккаунт, нажмите «Отключить / сменить аккаунт».');
        return;
      }
      beginAuthFlow(authBtn);
      authorizeGoogleDrive();
    });
  }

  const disconnectBtn = document.getElementById('gdrive-disconnect-btn');
  if (disconnectBtn) {
    disconnectBtn.addEventListener('click', async () => {
      if (!isAuthorized()) return;
      if (!confirm('Отключить Google Drive? Автосинхронизация будет выключена.')) return;

      setDriveBusy(disconnectBtn, 'Отключение...');

      state.sync.enabled = false;
      state.sync.pending = false;
      state.sync.lastError = null;
      state.sync.lastSyncAt = null;

      try {
        await revokeGoogleDrive();
      } catch (e) {
        console.warn('revoke error:', e);
      }

      save();
      clearDriveBusy();
      updateSyncIndicator();

      const autosyncCheck = document.getElementById('gdrive-autosync-check');
      if (autosyncCheck) autosyncCheck.checked = false;

      alert('Google Drive отключён. Теперь можно подключить другой аккаунт.');
    });
  }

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
        checkSyncOnStartOrEnable({ notify: true });
      }
    });
  }

  const saveAllBtn = document.getElementById('gdrive-save-all-btn');
  if (saveAllBtn) {
    saveAllBtn.addEventListener('click', async () => {
      if (!ensureAuth()) return;
      setDriveBusy(saveAllBtn, 'Сохранение...');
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
  }

  const loadBtn = document.getElementById('gdrive-load-btn');
  if (loadBtn) {
    loadBtn.addEventListener('click', async () => {
      if (!ensureAuth()) return;
      setDriveBusy(loadBtn, 'Загрузка...');
      try {
        const folderId = await ensureFolder();
        const fileId = await findFile(folderId, SYNC_FILE);

        let loadedData = null;

        if (fileId) {
          const text = await downloadFile(fileId);
          loadedData = JSON.parse(text);
        } else {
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
        setDriveBusy(loadBtn, 'Загрузка...');

        if (Array.isArray(loadedData.dishes)) state.dishes = loadedData.dishes;
        if (Array.isArray(loadedData.units)) state.units = loadedData.units;

        if (loadedData.updatedAt) {
          state.meta.updatedAt = loadedData.updatedAt;
        } else {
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
}