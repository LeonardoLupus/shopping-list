// ---------- UI-конфигурация из manifest.json (секция x-ui) ----------
export const uiConfig = {
  labels: {},
  colors: {},
  darkColors: {},
  images: {},
  googleDrive: {},
};

export async function loadUiConfig() {
  try {
    const resp = await fetch('./manifest.json?t=' + Date.now(), { cache: 'no-store' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    const ui = data && data['x-ui'];
    if (!ui || typeof ui !== 'object') return;
    if (ui.labels && typeof ui.labels === 'object') Object.assign(uiConfig.labels, ui.labels);
    if (ui.colors && typeof ui.colors === 'object') Object.assign(uiConfig.colors, ui.colors);
    if (ui.darkColors && typeof ui.darkColors === 'object') Object.assign(uiConfig.darkColors, ui.darkColors);
    if (ui.images && typeof ui.images === 'object') Object.assign(uiConfig.images, ui.images);
    if (ui.googleDrive && typeof ui.googleDrive === 'object') Object.assign(uiConfig.googleDrive, ui.googleDrive);
  } catch (e) {
    console.warn('Не удалось загрузить UI-конфиг из manifest.json:', e);
  }
}

export function label(key, fallback) {
  const v = uiConfig.labels[key];
  return v != null ? v : fallback;
}

export function labelT(key, fallback, vars) {
  let s = label(key, fallback);
  if (vars) {
    for (const k of Object.keys(vars)) {
      s = s.split('{' + k + '}').join(String(vars[k]));
    }
  }
  return s;
}

export function applyUiConfig() {
  document.querySelectorAll('[data-label]').forEach(node => {
    const v = uiConfig.labels[node.getAttribute('data-label')];
    if (v != null) node.textContent = v;
  });

  document.querySelectorAll('[data-label-html]').forEach(node => {
    const v = uiConfig.labels[node.getAttribute('data-label-html')];
    if (v != null) node.innerHTML = v;
  });

  document.querySelectorAll('[data-label-placeholder]').forEach(node => {
    const v = uiConfig.labels[node.getAttribute('data-label-placeholder')];
    if (v != null) node.setAttribute('placeholder', v);
  });

  document.querySelectorAll('[data-label-aria]').forEach(node => {
    const v = uiConfig.labels[node.getAttribute('data-label-aria')];
    if (v != null) node.setAttribute('aria-label', v);
  });

  document.querySelectorAll('[data-img]').forEach(node => {
    const src = uiConfig.images[node.getAttribute('data-img')];
    if (!src) return;
    if (node.tagName === 'IMG') node.src = src;
    else if (node.tagName === 'LINK') node.href = src;
  });

  if (uiConfig.labels.appTitle) document.title = uiConfig.labels.appTitle;
}