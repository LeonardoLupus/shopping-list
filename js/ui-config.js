// ---------- UI-конфигурация из manifest.json (секция x-ui) ----------
export const uiConfig = {
  labels: {},
  colors: {},
  images: {},
};

export async function loadUiConfig() {
  try {
    const resp = await fetch('./manifest.json', { cache: 'no-store' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    const ui = data && data['x-ui'];
    if (!ui || typeof ui !== 'object') return;
    if (ui.labels && typeof ui.labels === 'object') Object.assign(uiConfig.labels, ui.labels);
    if (ui.colors && typeof ui.colors === 'object') Object.assign(uiConfig.colors, ui.colors);
    if (ui.images && typeof ui.images === 'object') Object.assign(uiConfig.images, ui.images);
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
  // Цвета → CSS-переменные
  const colorMap = {
    bg: '--bg',
    card: '--card',
    text: '--text',
    muted: '--muted',
    primary: '--primary',
    primaryHover: '--primary-hover',
    danger: '--danger',
    border: '--border',
  };
  const root = document.documentElement;
  for (const [key, cssVar] of Object.entries(colorMap)) {
    const val = uiConfig.colors[key];
    if (typeof val === 'string' && val) root.style.setProperty(cssVar, val);
  }

  // Синхронизируем <meta name="theme-color"> с primary (живой предпросмотр)
  if (uiConfig.colors.primary) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', uiConfig.colors.primary);
  }

  // Тексты (textContent)
  document.querySelectorAll('[data-label]').forEach(node => {
    const v = uiConfig.labels[node.getAttribute('data-label')];
    if (v != null) node.textContent = v;
  });

  // Тексты с HTML-разметкой (для подсказок с <b>)
  document.querySelectorAll('[data-label-html]').forEach(node => {
    const v = uiConfig.labels[node.getAttribute('data-label-html')];
    if (v != null) node.innerHTML = v;
  });

  // Placeholder
  document.querySelectorAll('[data-label-placeholder]').forEach(node => {
    const v = uiConfig.labels[node.getAttribute('data-label-placeholder')];
    if (v != null) node.setAttribute('placeholder', v);
  });

  // aria-label
  document.querySelectorAll('[data-label-aria]').forEach(node => {
    const v = uiConfig.labels[node.getAttribute('data-label-aria')];
    if (v != null) node.setAttribute('aria-label', v);
  });

  // Картинки (img, link[rel=icon], link[rel=apple-touch-icon])
  document.querySelectorAll('[data-img]').forEach(node => {
    const src = uiConfig.images[node.getAttribute('data-img')];
    if (!src) return;
    if (node.tagName === 'IMG') node.src = src;
    else if (node.tagName === 'LINK') node.href = src;
  });

  // Заголовок вкладки
  if (uiConfig.labels.appTitle) document.title = uiConfig.labels.appTitle;
}