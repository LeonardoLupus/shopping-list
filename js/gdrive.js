// ---------- Google Drive интеграция ----------
import { state } from './state.js';
import { uiConfig } from './ui-config.js';

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const EMAIL_KEY = 'gdrive_email';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPE = 'openid email ' + DRIVE_SCOPE;

let tokenClient = null;
let accessToken = null;
let gisInitPromise = null;

function getClientId() {
  return (uiConfig.googleDrive?.clientId || '').trim();
}

function getFolderName() {
  return (uiConfig.googleDrive?.folderName || 'Список покупок').trim() || 'Список покупок';
}

export function isAuthorized() {
  return !!accessToken;
}

function clearStoredToken() {
  accessToken = null;
  state.sync.accountEmail = null;
  localStorage.removeItem('gdrive_token');
  localStorage.removeItem('gdrive_token_exp');
  localStorage.removeItem(EMAIL_KEY);
}

function dispatchAuthError(detail) {
  window.dispatchEvent(new CustomEvent('gdrive:error', { detail }));
}

function waitForGis() {
  return new Promise((resolve) => {
    if (window.google && google.accounts && google.accounts.oauth2) {
      resolve(true);
      return;
    }
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    window.addEventListener('gis:loaded', () => finish(true), { once: true });
    window.addEventListener('load', () => {
      if (window.google && google.accounts && google.accounts.oauth2) finish(true);
    }, { once: true });
    const started = Date.now();
    const timer = setInterval(() => {
      if (window.google && google.accounts && google.accounts.oauth2) {
        clearInterval(timer);
        finish(true);
      } else if (Date.now() - started > 10000) {
        clearInterval(timer);
        finish(false);
      }
    }, 100);
  });
}

async function fetchUserEmail(token) {
  try {
    const resp = await fetch(USERINFO_URL, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return data.email || null;
  } catch (e) {
    return null;
  }
}

export function initGoogleDrive() {
  if (tokenClient) return Promise.resolve(true);
  if (gisInitPromise) return gisInitPromise;

  gisInitPromise = (async () => {
    const clientId = getClientId();
    if (!clientId) {
      console.warn('Google Drive: не задан clientId в manifest.json (x-ui.googleDrive)');
      gisInitPromise = null;
      return false;
    }
    const ok = await waitForGis();
    if (!ok) {
      console.warn('Google Drive: Google Identity Services не загрузился');
      gisInitPromise = null;
      return false;
    }
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error) {
          console.error('Google Drive auth error:', resp.error);
          dispatchAuthError(resp.error);
          return;
        }
        // Проверяем, что пользователь отметил разрешение на Google Drive.
        // Если галочку сняли, Google выдаёт токен без drive.file.
        const grantedScope = resp.scope || '';
        const grantedList = grantedScope.split(/\s+/).filter(Boolean);
        if (!grantedList.includes(DRIVE_SCOPE)) {
          console.error('Google Drive: scope drive.file не выдан. Granted:', grantedScope);
          clearStoredToken();
          dispatchAuthError('missing_drive_scope');
          return;
        }
        accessToken = resp.access_token;
        const expiresIn = (resp.expires_in || 3600) * 1000;
        localStorage.setItem('gdrive_token', accessToken);
        localStorage.setItem('gdrive_token_exp', String(Date.now() + expiresIn));
        state.sync.accountEmail = null;
        window.dispatchEvent(new CustomEvent('gdrive:authorized'));
        fetchUserEmail(accessToken).then(email => {
          if (email) {
            state.sync.accountEmail = email;
            localStorage.setItem(EMAIL_KEY, email);
            window.dispatchEvent(new CustomEvent('gdrive:account'));
          }
        });
      },
      error_callback: (err) => {
        // Вызывается, когда попап закрыт пользователем до завершения,
        // или не удалось открыть окно. В отличие от callback, здесь приходит
        // объект вида { type: 'popup_closed' | 'popup_failed_to_open' | ... }
        console.error('Google Drive GIS error:', err);
        const type = (err && err.type) || 'popup_error';
        dispatchAuthError(type);
      },
    });
    return true;
  })();

  return gisInitPromise;
}

export async function authorizeGoogleDrive() {
  const ok = await initGoogleDrive();
  if (!ok || !tokenClient) {
    dispatchAuthError('not_initialized');
    return;
  }
  tokenClient.requestAccessToken({ prompt: 'select_account' });
}

export function restoreToken() {
  const token = localStorage.getItem('gdrive_token');
  const exp = parseInt(localStorage.getItem('gdrive_token_exp') || '0', 10);
  if (token && exp > Date.now()) {
    accessToken = token;
    state.sync.accountEmail = localStorage.getItem(EMAIL_KEY) || null;
    return true;
  }
  clearStoredToken();
  return false;
}

export async function revokeGoogleDrive() {
  const token = accessToken;
  clearStoredToken();
  if (token && window.google?.accounts?.oauth2) {
    try {
      google.accounts.oauth2.revoke(token, () => {});
    } catch (e) {
      console.warn('Google revoke error:', e);
    }
  }
}

function parseDriveErrorBody(text) {
  try {
    const obj = JSON.parse(text);
    const err = obj && obj.error;
    if (!err) return null;
    const reasons = Array.isArray(err.errors) ? err.errors.map(x => x.reason).filter(Boolean) : [];
    return {
      code: err.code || 0,
      status: err.status || '',
      message: err.message || '',
      reasons,
    };
  } catch (e) {
    return null;
  }
}

async function driveFetch(url, options = {}) {
  if (!accessToken) throw new Error('Нет access token');
  const headers = {
    ...options.headers,
    'Authorization': `Bearer ${accessToken}`,
  };
  const resp = await fetch(url, { ...options, headers });

  if (resp.status === 401) {
    clearStoredToken();
    window.dispatchEvent(new CustomEvent('gdrive:expired'));
    throw new Error('Токен Google Drive истёк. Нажмите «Подключить Google Drive» заново.');
  }

  if (resp.status === 403) {
    const text = await resp.text();
    const parsed = parseDriveErrorBody(text);
    const reasons = parsed ? parsed.reasons : [];
    const status = parsed ? parsed.status : '';
    const msg = parsed ? parsed.message : '';
    const isScopeIssue =
      status === 'PERMISSION_DENIED' ||
      reasons.includes('insufficientPermissions') ||
      reasons.includes('insufficientFilePermissions') ||
      /insufficient/i.test(msg);
    if (isScopeIssue) {
      clearStoredToken();
      throw new Error('Нет доступа к Google Drive. Подключите Google Drive заново и разрешите доступ к файлам.');
    }
    throw new Error(`Drive API 403: ${msg || text}`);
  }

  if (!resp.ok) {
    const text = await resp.text();
    const parsed = parseDriveErrorBody(text);
    throw new Error(`Drive API ${resp.status}: ${parsed?.message || text}`);
  }
  return resp;
}

export async function ensureFolder() {
  const name = getFolderName();
  const q = encodeURIComponent(
    `name='${name.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const resp = await driveFetch(`${DRIVE_API}?q=${q}&fields=files(id,name)&spaces=drive`);
  const data = await resp.json();
  if (data.files && data.files.length) {
    return data.files[0].id;
  }
  const createResp = await driveFetch(DRIVE_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = await createResp.json();
  return created.id;
}

export async function findFile(folderId, fileName) {
  const q = encodeURIComponent(
    `name='${fileName.replace(/'/g, "\\'")}' and '${folderId}' in parents and trashed=false`
  );
  const resp = await driveFetch(`${DRIVE_API}?q=${q}&fields=files(id,name)&spaces=drive`);
  const data = await resp.json();
  return data.files && data.files.length ? data.files[0].id : null;
}

export async function uploadNewFile(folderId, fileName, content) {
  const boundary = '-------' + Math.random().toString(36).slice(2);
  const metadata = JSON.stringify({
    name: fileName,
    parents: [folderId],
    mimeType: 'application/json',
  });
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const resp = await driveFetch(`${UPLOAD_API}?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  const data = await resp.json();
  return data.id;
}

export async function updateFile(fileId, content) {
  await driveFetch(`${UPLOAD_API}/${fileId}?uploadType=media`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: content,
  });
  return fileId;
}

export async function downloadFile(fileId) {
  const resp = await driveFetch(`${DRIVE_API}/${fileId}?alt=media`);
  return resp.text();
}

export async function saveJsonToDrive(fileName, data) {
  const folderId = await ensureFolder();
  const content = JSON.stringify(data, null, 2);
  const fileId = await findFile(folderId, fileName);
  if (fileId) {
    return updateFile(fileId, content);
  }
  return uploadNewFile(folderId, fileName, content);
}