// ---------- Автосинхронизация с Google Drive ----------
import { state } from './state.js';
import { save } from './storage.js';
import { DEFAULT_UNITS } from './config.js';
import { isAuthorized, saveJsonToDrive, downloadFile, ensureFolder, findFile } from './gdrive.js';
import { renderAll } from './views.js';
import { t, getLanguage } from './i18n.js';
import { mergeUnitsData, mergeDishesData } from './data.js';

const SYNC_FILE = 'shopping-list.json';
const DEBOUNCE_MS = 2500;

let syncTimer = null;
let isApplyingRemote = false;
let pushInFlight = false;
let pushAgain = false;
let remoteAppliedThisSession = false;
let pendingRemote = null;

export function initSync() {
  window.addEventListener('data:changed', () => {
    if (isApplyingRemote) return;
    if (!isAutoSyncEnabled()) return;
    schedulePush();
  });

  window.addEventListener('gdrive:authorized', () => {
    updateSyncIndicator();
    checkSyncOnStartOrEnable({ notify: false });
  });

  window.addEventListener('gdrive:error', () => {
    updateSyncIndicator();
  });

  window.addEventListener('language:changed', () => {
    updateSyncIndicator();
  });

  window.addEventListener('online', () => {
    if (isAutoSyncEnabled() && state.sync.pending) {
      schedulePush();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!isAutoSyncEnabled()) return;
    if (state.sync.pending) {
      schedulePush();
    } else {
      syncFromRemoteIfNewer();
    }
  });

  if (state.sync.enabled && isAuthorized()) {
    checkSyncOnStartOrEnable({ notify: false });
  }

  updateSyncIndicator();
}

function isAutoSyncEnabled() {
  return !!state.sync.enabled && isAuthorized();
}

function unitsDifferFromDefault(units) {
  if (!Array.isArray(units)) return false;
  const def = DEFAULT_UNITS.map(u => ({
    id: u.id, label: u.label, baseId: u.baseId, factor: u.factor, builtin: u.builtin,
  }));
  try {
    return JSON.stringify(units) !== JSON.stringify(def);
  } catch (e) {
    return true;
  }
}

function hasLocalData() {
  return state.dishes.length > 0 || unitsDifferFromDefault(state.units);
}

function hasRemoteData(remote) {
  if (!remote) return false;
  const dishes = Array.isArray(remote.dishes) ? remote.dishes.length : 0;
  if (dishes > 0) return true;
  if (Array.isArray(remote.units) && unitsDifferFromDefault(remote.units)) return true;
  return false;
}

function normalizeUnitsForCompare(units) {
  return (Array.isArray(units) ? units : [])
    .map(u => ({
      id: u && u.id,
      baseId: (u && u.baseId) || null,
      factor: u && u.factor,
      builtin: !!(u && u.builtin),
      label: (u && u.builtin) ? '' : ((u && u.label) || ''),
    }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

function dataEqual(remote) {
  try {
    const localDishes = JSON.stringify(state.dishes);
    const remoteDishes = JSON.stringify(remote.dishes || []);
    if (localDishes !== remoteDishes) return false;
    return JSON.stringify(normalizeUnitsForCompare(state.units)) ===
           JSON.stringify(normalizeUnitsForCompare(remote.units || []));
  } catch (e) {
    return false;
  }
}

function schedulePush() {
  state.sync.pending = true;
  updateSyncIndicator();
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    pushIfNeeded();
  }, DEBOUNCE_MS);
}

async function pushLocalToDriveInternal() {
  const now = new Date().toISOString();
  await saveJsonToDrive(SYNC_FILE, {
    type: 'shopping-list-sync',
    version: 1,
    updatedAt: now,
    dishes: state.dishes,
    units: state.units,
  });
  state.meta.updatedAt = now;
  state.sync.pending = false;
  state.sync.lastSyncAt = now;
  state.sync.lastError = null;
  save();
}

async function pushIfNeeded() {
  if (!isAutoSyncEnabled()) return;
  if (pushInFlight) {
    pushAgain = true;
    return;
  }
  pushInFlight = true;
  state.sync.isSyncing = true;
  state.sync.lastError = null;
  updateSyncIndicator();

  try {
    await pushLocalToDriveInternal();
  } catch (e) {
    state.sync.lastError = e.message;
    console.error('Sync push error:', e);
  } finally {
    pushInFlight = false;
    state.sync.isSyncing = false;
    updateSyncIndicator();
    if (pushAgain) {
      pushAgain = false;
      schedulePush();
    }
  }
}

export async function checkSyncOnStartOrEnable(opts = {}) {
  if (!isAuthorized()) return;
  if (state.sync.isSyncing) return;
  if (pendingRemote) return;

  state.sync.isSyncing = true;
  state.sync.lastError = null;
  updateSyncIndicator();

  try {
    const remote = await fetchRemoteData();
    const localHas = hasLocalData();
    const remoteHas = hasRemoteData(remote);

    if (!remoteHas) {
      if (localHas) {
        await pushLocalToDriveInternal();
        if (opts.notify) alert(t('syncDataSavedToDrive', null, 'Data saved to Google Drive.'));
      } else {
        state.sync.pending = false;
        save();
      }
      return;
    }

    if (!localHas) {
      await applyRemoteData(remote, { silent: true });
      state.sync.lastSyncAt = new Date().toISOString();
      state.sync.pending = false;
      state.sync.lastError = null;
      save();
      if (opts.notify) alert(t('syncDataLoadedFromDrive', null, 'Data loaded from Google Drive.'));
      return;
    }

    if (dataEqual(remote)) {
      if (remote._isLegacy) {
        await pushLocalToDriveInternal();
      } else {
        state.sync.lastSyncAt = new Date().toISOString();
        state.sync.pending = false;
        state.sync.lastError = null;
        save();
      }
      return;
    }

    pendingRemote = remote;
    const detail = {
      localCount: state.dishes.length,
      remoteCount: Array.isArray(remote.dishes) ? remote.dishes.length : 0,
      localUpdatedAt: state.meta.updatedAt,
      remoteUpdatedAt: remote.updatedAt || null,
      isLegacy: !!remote._isLegacy,
    };
    window.dispatchEvent(new CustomEvent('sync:conflict', { detail }));
  } catch (e) {
    state.sync.lastError = e.message;
    console.error('Sync check error:', e);
  } finally {
    state.sync.isSyncing = false;
    updateSyncIndicator();
  }
}

export async function resolveSyncConflict(choice) {
  const remote = pendingRemote;
  pendingRemote = null;

  if (choice === 'cancel') {
    state.sync.enabled = false;
    save();
    window.dispatchEvent(new CustomEvent('sync:autosync-disabled'));
    updateSyncIndicator();
    return;
  }

  if (choice === 'merge' && remote) {
    state.sync.isSyncing = true;
    updateSyncIndicator();
    try {
      const mergedUnits = mergeUnitsData(state.units, remote.units || []);
      const mergedResult = mergeDishesData(state.dishes, remote.dishes || []);

      state.units = mergedUnits;
      state.dishes = mergedResult.dishes;
      state.meta.updatedAt = new Date().toISOString();

      save();
      renderAll();

      await pushLocalToDriveInternal();

      state.sync.lastSyncAt = new Date().toISOString();
      state.sync.pending = false;
      state.sync.lastError = null;
      save();

      alert(t('syncMergedAlert', {
        added: mergedResult.stats.added,
        renamed: mergedResult.stats.renamed,
        skipped: mergedResult.stats.skipped,
      }, 'Data merged and saved to Google Drive.\nAdded: {added}\nRenamed: {renamed}\nSkipped duplicates: {skipped}'));
    } catch (e) {
      state.sync.lastError = e.message;
      alert(t('syncErrorPrefix', { message: e.message }, 'Error: {message}'));
    } finally {
      state.sync.isSyncing = false;
      updateSyncIndicator();
    }
    return;
  }

  if (choice === 'pull' && remote) {
    state.sync.isSyncing = true;
    updateSyncIndicator();
    try {
      await applyRemoteData(remote, { silent: true });
      state.sync.lastSyncAt = new Date().toISOString();
      state.sync.pending = false;
      state.sync.lastError = null;
      save();
      alert(t('syncDataLoadedFromDrive', null, 'Data loaded from Google Drive.'));
    } catch (e) {
      state.sync.lastError = e.message;
      alert(t('syncErrorPrefix', { message: e.message }, 'Error: {message}'));
    } finally {
      state.sync.isSyncing = false;
      updateSyncIndicator();
    }
    return;
  }

  if (choice === 'push') {
    state.sync.isSyncing = true;
    updateSyncIndicator();
    try {
      await pushLocalToDriveInternal();
      alert(t('syncLocalSavedToDrive', null, 'Local data saved to Google Drive.'));
    } catch (e) {
      state.sync.lastError = e.message;
      alert(t('syncErrorPrefix', { message: e.message }, 'Error: {message}'));
    } finally {
      state.sync.isSyncing = false;
      updateSyncIndicator();
    }
  }
}

async function syncFromRemoteIfNewer() {
  if (!isAutoSyncEnabled()) return;
  if (pushInFlight) return;
  if (pendingRemote) return;

  state.sync.isSyncing = true;
  updateSyncIndicator();

  try {
    const remote = await fetchRemoteData();
    if (!remote) return;

    if (remote._isLegacy) {
      if (!hasLocalData()) {
        await applyRemoteData(remote, { silent: true });
        state.sync.lastSyncAt = new Date().toISOString();
        save();
      }
      return;
    }

    const remoteTime = remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
    const localTime = state.meta.updatedAt ? Date.parse(state.meta.updatedAt) : 0;

    if (remoteTime > localTime) {
      await applyRemoteData(remote, { silent: true });
      state.sync.lastSyncAt = new Date().toISOString();
      save();
    }
  } catch (e) {
    state.sync.lastError = e.message;
    console.error('Sync pull error:', e);
  } finally {
    state.sync.isSyncing = false;
    updateSyncIndicator();
  }
}

async function applyRemoteData(remote, opts = {}) {
  isApplyingRemote = true;
  try {
    if (Array.isArray(remote.dishes)) state.dishes = remote.dishes;
    if (Array.isArray(remote.units)) state.units = remote.units;

    if (remote._isLegacy) {
      state.meta.updatedAt = new Date().toISOString();
    } else if (remote.updatedAt) {
      state.meta.updatedAt = remote.updatedAt;
    }

    save();
    renderAll();

    if (!opts.silent && !remoteAppliedThisSession) {
      remoteAppliedThisSession = true;
      alert(t('syncDataLoadedFromDrive', null, 'Data loaded from Google Drive.'));
    }

    if (remote._isLegacy) {
      try {
        await pushLocalToDriveInternal();
      } catch (e) {
        console.warn('Failed to convert legacy format to shopping-list.json:', e);
      }
    }
  } finally {
    isApplyingRemote = false;
  }
}

async function fetchRemoteData() {
  const folderId = await ensureFolder();

  const fileId = await findFile(folderId, SYNC_FILE);
  if (fileId) {
    const text = await downloadFile(fileId);
    return JSON.parse(text);
  }

  const dishesId = await findFile(folderId, 'dishes.json');
  const settingsId = await findFile(folderId, 'settings.json');
  if (!dishesId && !settingsId) return null;

  const legacy = { _isLegacy: true, updatedAt: null };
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
  return legacy;
}

export function updateSyncIndicator() {
  const dot = document.getElementById('sync-indicator');
  const status = document.getElementById('sync-status');

  const authorized = isAuthorized();
  const enabled = !!state.sync.enabled;

  if (dot) {
    if (!enabled || !authorized) {
      dot.hidden = true;
    } else {
      dot.hidden = false;
      let s;
      if (state.sync.isSyncing) s = 'syncing';
      else if (state.sync.lastError) s = 'error';
      else if (state.sync.pending) s = 'pending';
      else if (state.sync.lastSyncAt) s = 'synced';
      else s = 'pending';
      dot.dataset.state = s;
      dot.title = syncStatusText();
    }
  }

  if (status) {
    status.textContent = syncStatusText();
    if (!enabled || !authorized) {
      status.dataset.state = '';
    } else if (state.sync.isSyncing) {
      status.dataset.state = 'syncing';
    } else if (state.sync.lastError) {
      status.dataset.state = 'error';
    } else if (state.sync.pending) {
      status.dataset.state = 'pending';
    } else if (state.sync.lastSyncAt) {
      status.dataset.state = 'synced';
    } else {
      status.dataset.state = '';
    }
  }
}

function syncStatusText() {
  if (!state.sync.enabled) {
    return t('syncStatusDisabled', null, 'Auto-sync is off.');
  }
  if (!isAuthorized()) {
    return t('syncStatusConnect', null, 'Connect Google Drive for synchronization.');
  }
  if (state.sync.isSyncing) {
    return t('syncStatusSyncing', null, 'Syncing...');
  }
  if (state.sync.lastError) {
    return t('syncStatusError', { message: state.sync.lastError }, 'Error: {message}');
  }
  if (state.sync.pending) {
    return t('syncStatusPending', null, 'There are unsaved changes. Syncing soon.');
  }
  if (state.sync.lastSyncAt) {
    const d = new Date(state.sync.lastSyncAt);
    return t('syncStatusSynced', { date: d.toLocaleString(getLanguage()) }, 'Synced: {date}');
  }
  return t('syncStatusReady', null, 'Ready to sync.');
}

export function triggerSyncNow() {
  checkSyncOnStartOrEnable({ notify: true });
}