// ---------- Управление цветовой темой ----------
import { state } from './state.js';
import { save } from './storage.js';
import { uiConfig } from './ui-config.js';
import { t } from './i18n.js';

const LIGHT_DEFAULTS = {
  bg: '#f5f7fa',
  card: '#ffffff',
  text: '#1a202c',
  muted: '#718096',
  primary: '#2f855a',
  primaryHover: '#276749',
  danger: '#e53e3e',
  border: '#e2e8f0',
  headerBg: '#2f855a',
  headerText: '#ffffff',
  onPrimary: '#ffffff',
  hoverBg: '#edf2f7',
  disabledBg: '#f7fafc',
  multiplierBg: '#f0faf4',
  warning: '#b7791f',
};

const DARK_DEFAULTS = {
  bg: '#12161f',
  card: '#1e2532',
  text: '#f1f5f9',
  muted: '#94a3b8',
  primary: '#48bb78',
  primaryHover: '#38a169',
  danger: '#f87171',
  border: '#334155',
  headerBg: '#14532d',
  headerText: '#ffffff',
  onPrimary: '#0b1f14',
  hoverBg: '#334155',
  disabledBg: '#17202e',
  multiplierBg: 'rgba(72, 187, 120, 0.16)',
  warning: '#fbbf24',
};

const COLOR_MAP = {
  bg: '--bg',
  card: '--card',
  text: '--text',
  muted: '--muted',
  primary: '--primary',
  primaryHover: '--primary-hover',
  danger: '--danger',
  border: '--border',
  headerBg: '--header-bg',
  headerText: '--header-text',
  onPrimary: '--on-primary',
  hoverBg: '--hover-bg',
  disabledBg: '--disabled-bg',
  multiplierBg: '--multiplier-bg',
  warning: '--warning',
};

export function getActiveColors(theme) {
  if (theme === 'dark') {
    return { ...DARK_DEFAULTS, ...(uiConfig.darkColors || {}) };
  }
  const merged = { ...LIGHT_DEFAULTS, ...(uiConfig.colors || {}) };
  if (!uiConfig.colors?.headerBg && uiConfig.colors?.primary) {
    merged.headerBg = uiConfig.colors.primary;
  }
  return merged;
}

export function applyTheme(theme) {
  const activeTheme = theme === 'dark' ? 'dark' : 'light';
  const colors = getActiveColors(activeTheme);
  const root = document.documentElement;

  root.dataset.theme = activeTheme;
  root.style.colorScheme = activeTheme;

  for (const [key, cssVar] of Object.entries(COLOR_MAP)) {
    if (colors[key]) {
      root.style.setProperty(cssVar, colors[key]);
    }
  }

  const themeColor = colors.headerBg || colors.primary;
  if (themeColor) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeColor);
  }

  updateThemeToggleUI(activeTheme);
}

export function toggleTheme() {
  const next = state.theme === 'dark' ? 'light' : 'dark';
  state.theme = next;
  save();
  applyTheme(next);
  window.dispatchEvent(new CustomEvent('theme:changed', { detail: next }));
}

export function updateThemeToggleUI(themeOverride) {
  const theme = themeOverride || (state.theme === 'dark' ? 'dark' : 'light');
  const btn = document.getElementById('theme-toggle-btn');
  const icon = document.getElementById('theme-toggle-icon');
  if (!btn || !icon) return;

  const darkIcon = (uiConfig.images && uiConfig.images.darkModeIcon) || 'icons/icon-dark_mode.png';
  const lightIcon = (uiConfig.images && uiConfig.images.lightModeIcon) || 'icons/icon-light_mode.png';

  if (theme === 'dark') {
    icon.src = lightIcon;
    const text = t('themeToggleToLight', null, 'Switch to light theme');
    btn.setAttribute('aria-label', text);
    btn.title = text;
  } else {
    icon.src = darkIcon;
    const text = t('themeToggleToDark', null, 'Switch to dark theme');
    btn.setAttribute('aria-label', text);
    btn.title = text;
  }
}