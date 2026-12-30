// ---------- UI модалки «Синхронизация» ----------
import { state } from './state.js';
import { save } from './storage.js';
import { openModal, closeModal } from './modal-history.js';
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
import { t, tPlural } from './i18n.js';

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

  if (btn && !btn.classList.contains('is-loading')) {
    btn.textContent = authorized
      ? t('gdriveConnected', null, 'Google Drive connected ✓')
      : t('gdriveAuth', null, 'Connect Google Drive');
  }
  if (disconnectBtn) {
    disconnectBtn.hidden = !authorized;
    if (!disconnectBtn.classList.contains('is-loading')) {
      disconnectBtn.textContent = t('gdriveDisconnect', null, 'Disconnect / change account');
    }
  }
  if (accountEl) {
    if (authorized) {
      accountEl.hidden = false;
      accountEl.textContent = state.sync.accountEmail
        ? t('gdriveAccountEmail', { email: state.sync.accountEmail }, 'Account: {email}')
        : t('gdriveAccountConnected', null, 'Account: connected');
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
    delete el.dataset.origText;
  });
  updateAuthButton();
  const saveAll = document.getElementById('gdrive-save-all-btn');
  if (saveAll) saveAll.textContent = t('gdriveSaveAll', null, 'Save to Drive');
  const load = document.getElementById('gdrive-load-btn');
  if (load) load.textContent = t('gdriveLoad', null, 'Load from Drive');
}

function ensureAuth() {
  if (!isAuthorized()) {
    alert(t('gdriveAuthFirst', null, 'First connect Google Drive (the “Connect Google Drive” button).'));
    return false;
  }
  return true;
}

function beginAuthFlow(btn) {
  setDriveBusy(btn, t('gdriveConnecting', null, 'Connecting...'));
  if (authTimeoutId) clearTimeout(authTimeoutId);
  authTimeoutId = setTimeout(() => {
    authTimeoutId = null;
    clearDriveBusy();
    alert(t('gdriveAuthTimeout', null, 'Authorization not completed. Try again.'));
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
  updateAuthButton();
  const autosyncCheck = document.getElementById('gdrive-autosync-check');
  if (autosyncCheck) autosyncCheck.checked = !!state.sync.enabled;
  updateSyncIndicator();
  document.getElementById('sync-modal').hidden = false;
  openModal('sync', () => {
    document.getElementById('sync-modal').hidden = true;
  });
}

export function closeSyncModal() {
  closeModal('sync');
}

export function setupSyncModal() {
  updateAuthButton();
  updateSyncIndicator();

  const choiceModal = document.getElementById('sync-choice-modal');
  const choiceText = document.getElementById('sync-choice-text');
  const choiceMerge = document.getElementById('sync-choice-merge');
  const choicePull = document.getElementById('sync-choice-pull');
  const choicePush = document.getElementById('sync-choice-push');
  const choiceCancel = document.getElementById('sync-choice-cancel');

  let lastConflictDetail = null;
  let pendingChoice = null;

  function closeChoiceModal() {
    if (choiceModal) choiceModal.hidden = true;
  }

  function renderConflictText(detail) {
    if (!choiceText || !detail) return;
    const remoteStr = tPlural('dishesCount', detail.remoteCount || 0);
    const localStr = tPlural('dishesCount', detail.localCount || 0);
    const legacy = detail.isLegacy ? t('syncConflictLegacy', null, ' (old format)') : '';
    choiceText.textContent = t('syncConflictText', {
      remote: remoteStr + legacy,
      local: localStr,
    }, 'Google Drive: {remote}. This app: {local}. What should we do?');
  }

  window.addEventListener('sync:conflict', (e) => {
    const d = e.detail || {};
    lastConflictDetail = d;
    renderConflictText(d);
    if (!choiceModal) return;
    choiceModal.hidden = false;
    openModal('sync-choice', () => {
      const choice = pendingChoice || 'cancel';
      pendingChoice = null;
      // closeChoiceModal();
      // resolveSyncConflict(choice);
    });
  });

  window.addEventListener('sync:autosync-disabled', () => {
    const cb = document.getElementById('gdrive-autosync-check');
    if (cb) cb.checked = false;
    updateSyncIndicator();
  });

  window.addEventListener('language:changed', () => {
    updateAuthButton();
    updateSyncIndicator();
    if (lastConflictDetail && choiceModal && !choiceModal.hidden) {
      renderConflictText(lastConflictDetail);
    }
  });

  if (choiceMerge) {
    choiceMerge.addEventListener('click', () => {
      pendingChoice = 'merge';
      closeModal('sync-choice');
    });
  }
  if (choicePull) {
    choicePull.addEventListener('click', () => {
      pendingChoice = 'pull';
      closeModal('sync-choice');
    });
  }
  if (choicePush) {
    choicePush.addEventListener('click', () => {
      pendingChoice = 'push';
      closeModal('sync-choice');
    });
  }
  if (choiceCancel) {
    choiceCancel.addEventListener('click', () => {
      pendingChoice = 'cancel';
      closeModal('sync-choice');
    });
  }

  window.addEventListener('gdrive:authorized', () => {
    finishAuthFlow();
    updateAuthButton();
    updateSyncIndicator();
    alert(t('gdriveConnectedAlert', null, 'Google Drive connected!'));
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
    if (detail === 'popup_closed_by_user' || detail === 'popup_closed' || detail === 'access_denied') {
      return;
    }
    if (detail === 'missing_drive_scope' || detail === 'insufficient_permissions') {
      alert(t('authMissingScopeAlert', null, 'Google Drive access was not granted. Press “Connect Google Drive” again and make sure to check the permission checkbox for Google Drive access.'));
      return;
    }
    if (detail === 'popup_failed_to_open') {
      alert(t('authPopupFailedAlert', null, 'Could not open Google window. Check that pop-ups are not blocked.'));
      return;
    }
    if (detail === 'not_initialized') {
      alert(t('authNotInitializedAlert', null, 'Google Drive is not initialized. Check clientId in manifest.json.'));
      return;
    }
    alert(t('authGenericErrorAlert', { detail }, 'Google Drive authorization error: {detail}'));
  });

  const authBtn = document.getElementById('gdrive-auth-btn');
  if (authBtn) {
    authBtn.addEventListener('click', () => {
      if (isAuthorized()) {
        alert(t('gdriveAlreadyConnected', null, 'Google Drive is already connected. To change account, press “Disconnect / change account”.'));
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
      if (!confirm(t('gdriveDisconnectConfirm', null, 'Disconnect Google Drive? Auto-sync will be turned off.'))) return;

      setDriveBusy(disconnectBtn, t('gdriveDisconnecting', null, 'Disconnecting...'));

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

      alert(t('gdriveDisconnectedAlert', null, 'Google Drive disconnected. You can now connect another account.'));
    });
  }

  const autosyncCheck = document.getElementById('gdrive-autosync-check');
  if (autosyncCheck) {
    autosyncCheck.checked = !!state.sync.enabled;
    autosyncCheck.addEventListener('change', () => {
      if (autosyncCheck.checked && !isAuthorized()) {
        autosyncCheck.checked = false;
        alert(t('gdriveConnectFirst', null, 'First connect Google Drive.'));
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
      setDriveBusy(saveAllBtn, t('gdriveSaving', null, 'Saving...'));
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
        alert(t('gdriveDataSaved', null, 'Data saved to Google Drive.'));
      } catch (err) {
        clearDriveBusy();
        updateSyncIndicator();
        alert(t('gdriveErrorPrefix', { message: err.message }, 'Error: {message}'));
      }
    });
  }

  const loadBtn = document.getElementById('gdrive-load-btn');
  if (loadBtn) {
    loadBtn.addEventListener('click', async () => {
      if (!ensureAuth()) return;
      setDriveBusy(loadBtn, t('gdriveLoading', null, 'Loading...'));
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
          alert(t('gdriveNoFiles', null, 'There are no files to load in the Drive folder (neither shopping-list.json nor old dishes.json / settings.json).'));
          return;
        }

        if (!confirm(t('gdriveLoadConfirm', null, 'Load data from Google Drive? Current dishes and settings will be replaced.'))) return;
        setDriveBusy(loadBtn, t('gdriveLoading', null, 'Loading...'));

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
        alert(t('gdriveDataLoaded', null, 'Data loaded from Google Drive.'));
      } catch (err) {
        clearDriveBusy();
        updateSyncIndicator();
        alert(t('gdriveErrorPrefix', { message: err.message }, 'Error: {message}'));
      }
    });
  }
}