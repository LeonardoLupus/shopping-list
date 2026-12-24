// ---------- UI-конфигурация из manifest.json (секция x-ui) ----------
export const uiConfig = {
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

    if (ui.colors && typeof ui.colors === 'object') Object.assign(uiConfig.colors, ui.colors);
    if (ui.darkColors && typeof ui.darkColors === 'object') Object.assign(uiConfig.darkColors, ui.darkColors);
    if (ui.images && typeof ui.images === 'object') Object.assign(uiConfig.images, ui.images);
    if (ui.googleDrive && typeof ui.googleDrive === 'object') Object.assign(uiConfig.googleDrive, ui.googleDrive);
  } catch (e) {
    console.warn('Не удалось загрузить UI-конфиг из manifest.json:', e);
  }
}

export function applyUiConfig() {
  document.querySelectorAll('[data-img]').forEach(node => {
    const src = uiConfig.images[node.getAttribute('data-img')];
    if (!src) return;
    if (node.tagName === 'IMG') node.src = src;
    else if (node.tagName === 'LINK') node.href = src;
  });
}