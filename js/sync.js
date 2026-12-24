// ---------- Автосинхронизация с Google Drive ----------
import { state } from './state.js';
import { save } from './storage.js';
import { isAuthorized, saveJsonToDrive, downloadFile, ensureFolder, findFile } from './gdrive.js';
import { renderAll } from './views.js';

const SYNC_FILE = 'shopping-list.json';
const DEBOUNCE_MS = 2500;

let syncTimer = null;
let isApplyingRemote = false;
let pushInFlight = false;
let pushAgain = false;
let remoteAppliedThisSession = false;

export function initSync() {
  window.addEventListener('data:changed', () => {
    if (isApplyingRemote) return;
    if (!isAutoSyncEnabled()) return;
    schedulePush();
  });

  window.addEventListener('gdrive:authorized', () => {
    updateSyncIndicator();
    if (state.sync.enabled) {
      pullAndMerge({ silent: true });
    }
  });

  window.addEventListener('gdrive:error', () => {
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
      pullIfRemoteNewer();
    }
  });

  if (state.sync.enabled && isAuthorized()) {
    pullIfRemoteNewer();
  }

  updateSyncIndicator();
}

function isAutoSyncEnabled() {
  return !!state.sync.enabled && isAuthorized();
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
    const now = state.meta.updatedAt || new Date().toISOString();
    await saveJsonToDrive(SYNC_FILE, {
      type: 'shopping-list-sync',
      version: 1,
      updatedAt: now,
      dishes: state.dishes,
      units: state.units,
    });
    state.sync.pending = false;
    state.sync.lastSyncAt = new Date().toISOString();
    save();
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

async function pullIfRemoteNewer() {
  if (!isAutoSyncEnabled()) return;
  if (pushInFlight) return;

  state.sync.isSyncing = true;
  updateSyncIndicator();

  try {
    const remote = await fetchRemoteData();
    if (!remote) {
      if (state.meta.updatedAt) {
        schedulePush();
      }
      return;
    }
    const remoteTime = remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
    const localTime = state.meta.updatedAt ? Date.parse(state.meta.updatedAt) : 0;
    const localIsEmpty = state.dishes.length === 0 && (!state.units || state.units.length === 0);

    if (remoteTime > localTime || (remote._isLegacy && localIsEmpty)) {
      applyRemoteData(remote);
      state.sync.lastSyncAt = new Date().toISOString();
      save();
    } else if (localTime > remoteTime) {
      schedulePush();
    }
  } catch (e) {
    state.sync.lastError = e.message;
    console.error('Sync pull error:', e);
  } finally {
    state.sync.isSyncing = false;
    updateSyncIndicator();
  }
}

async function pullAndMerge(opts = {}) {
  if (!isAuthorized()) return;
  state.sync.isSyncing = true;
  updateSyncIndicator();
  try {
    const remote = await fetchRemoteData();
    if (remote) {
      const remoteTime = remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
      const localTime = state.meta.updatedAt ? Date.parse(state.meta.updatedAt) : 0;
      const localIsEmpty = state.dishes.length === 0 && (!state.units || state.units.length === 0);

      if (remoteTime > localTime || (remote._isLegacy && localIsEmpty)) {
        applyRemoteData(remote, opts);
        state.sync.lastSyncAt = new Date().toISOString();
        save();
      } else if (localTime > remoteTime) {
        state.sync.pending = true;
        await pushIfNeeded();
      }
    } else if (state.meta.updatedAt) {
      state.sync.pending = true;
      await pushIfNeeded();
    }
  } catch (e) {
    state.sync.lastError = e.message;
    console.error('Sync pullAndMerge error:', e);
  } finally {
    state.sync.isSyncing = false;
    updateSyncIndicator();
  }
}

function applyRemoteData(remote, opts = {}) {
  isApplyingRemote = true;
  try {
    if (Array.isArray(remote.dishes)) state.dishes = remote.dishes;
    if (Array.isArray(remote.units)) state.units = remote.units;
    if (remote._isLegacy) {
      // Если подтянули старый формат — назначаем updatedAt,
      // чтобы следующий push создал уже единый shopping-list.json
      state.meta.updatedAt = new Date().toISOString();
    } else if (remote.updatedAt) {
      state.meta.updatedAt = remote.updatedAt;
    }
    save();
    renderAll();
    if (!opts.silent && !remoteAppliedThisSession) {
      remoteAppliedThisSession = true;
      alert('Данные загружены из Google Drive.');
    }
    if (remote._isLegacy && state.sync.enabled && isAuthorized()) {
      schedulePush();
    }
  } finally {
    isApplyingRemote = false;
  }
}

async function fetchRemoteData() {
  const folderId = await ensureFolder();

  // 1. Основной файл нового формата
  const fileId = await findFile(folderId, SYNC_FILE);
  if (fileId) {
    const text = await downloadFile(fileId);
    return JSON.parse(text);
  }

  // 2. Фолбэк: старые отдельные файлы dishes.json / settings.json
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
    return 'Автосинхронизация выключена.';
  }
  if (!isAuthorized()) {
    return 'Подключите Google Drive для синхронизации.';
  }
  if (state.sync.isSyncing) {
    return 'Синхронизация...';
  }
  if (state.sync.lastError) {
    return 'Ошибка: ' + state.sync.lastError;
  }
  if (state.sync.pending) {
    return 'Есть несохранённые изменения. Скоро синхронизируется.';
  }
  if (state.sync.lastSyncAt) {
    const d = new Date(state.sync.lastSyncAt);
    return 'Синхронизировано: ' + d.toLocaleString('ru');
  }
  return 'Готово к синхронизации.';
}

/** Явно запустить сравнение с Google Drive (при включении автосинхронизации) */
export function triggerSyncNow() {
  pullIfRemoteNewer();
}