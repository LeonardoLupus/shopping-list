// ---------- Google Drive интеграция ----------
import { uiConfig } from './ui-config.js';

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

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
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (resp) => {
        if (resp.error) {
          console.error('Google Drive auth error:', resp.error);
          window.dispatchEvent(new CustomEvent('gdrive:error', { detail: resp.error }));
          return;
        }
        accessToken = resp.access_token;
        const expiresIn = (resp.expires_in || 3600) * 1000;
        localStorage.setItem('gdrive_token', accessToken);
        localStorage.setItem('gdrive_token_exp', String(Date.now() + expiresIn));
        window.dispatchEvent(new CustomEvent('gdrive:authorized'));
      },
    });
    return true;
  })();

  return gisInitPromise;
}

export async function authorizeGoogleDrive() {
  const ok = await initGoogleDrive();
  if (!ok || !tokenClient) {
    window.dispatchEvent(new CustomEvent('gdrive:error', {
      detail: 'Google Drive не инициализирован. Проверьте clientId в manifest.json.',
    }));
    return;
  }
  tokenClient.requestAccessToken({ prompt: '' });
}

export function restoreToken() {
  const token = localStorage.getItem('gdrive_token');
  const exp = parseInt(localStorage.getItem('gdrive_token_exp') || '0', 10);
  if (token && exp > Date.now()) {
    accessToken = token;
    return true;
  }
  if (token) {
    localStorage.removeItem('gdrive_token');
    localStorage.removeItem('gdrive_token_exp');
  }
  return false;
}

export function revokeGoogleDrive() {
  if (accessToken && window.google?.accounts?.oauth2) {
    google.accounts.oauth2.revoke(accessToken);
  }
  accessToken = null;
  localStorage.removeItem('gdrive_token');
  localStorage.removeItem('gdrive_token_exp');
}

async function driveFetch(url, options = {}) {
  if (!accessToken) throw new Error('Нет access token');
  const headers = {
    ...options.headers,
    'Authorization': `Bearer ${accessToken}`,
  };
  const resp = await fetch(url, { ...options, headers });
  if (resp.status === 401) {
    accessToken = null;
    localStorage.removeItem('gdrive_token');
    localStorage.removeItem('gdrive_token_exp');
    throw new Error('Токен Google Drive истёк. Нажмите «Подключить Google Drive» заново.');
  }
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Drive API ${resp.status}: ${text}`);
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