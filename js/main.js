// ---------- Точка входа ----------
import { state } from './state.js';
import { load } from './storage.js';
import { loadUiConfig, applyUiConfig } from './ui-config.js';
import { initI18n, applyTranslations, setLanguage } from './i18n.js';
import { applyTheme, toggleTheme } from './theme.js';
import { setupInfoModal } from './info.js';
import { renderAll, setTab, switchTab } from './views.js';
import {
  openDishModal, closeDishModal, saveDish, deleteDish,
  newIngredient, createIngredientRow,
} from './dish-modal.js';
import {
  openSettingsModal, closeSettingsModal, saveSettings, addUnit, resetUnits,
} from './settings.js';
import {
  openShareModal, closeShareModal, exportUnits, exportDishes,
  importUnits, importDishes, pickFile, handleFileInput,
} from './share.js';
import {
  openSyncModal, closeSyncModal, setupSyncModal,
} from './sync-ui.js';
import { copyShoppingListToClipboard } from './shopping.js';
import { initGoogleDrive, restoreToken } from './gdrive.js';
import { initSync } from './sync.js';

async function init() {
  await loadUiConfig();
  load();
  // Сбрасываем потенциально «застрявший» history.state от прошлой сессии,
  // чтобы не появлялось лишних шагов при нажатии «Назад».
  if (history.state && (history.state.__modal || history.state.__tab)) {
    history.replaceState(null, '');
  }
  await initI18n();
  applyUiConfig();
  applyTranslations();
  applyTheme(state.theme || 'light');

  document.getElementById('add-dish-btn').addEventListener('click', () => openDishModal());
  document.getElementById('modal-cancel').addEventListener('click', closeDishModal);
  document.getElementById('modal-save').addEventListener('click', saveDish);
  document.getElementById('delete-dish-btn').addEventListener('click', deleteDish);

  document.getElementById('settings-btn').addEventListener('click', openSettingsModal);
  document.getElementById('settings-cancel').addEventListener('click', closeSettingsModal);
  document.getElementById('settings-save').addEventListener('click', saveSettings);
  document.getElementById('add-unit-btn').addEventListener('click', addUnit);
  document.getElementById('reset-units-btn').addEventListener('click', resetUnits);

  document.getElementById('copy-btn').addEventListener('click', copyShoppingListToClipboard);
  setupInfoModal();

  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);

  const langSelect = document.getElementById('language-select');
  if (langSelect) {
    langSelect.addEventListener('change', (e) => {
      setLanguage(e.target.value);
    });
  }

  document.getElementById('settings-share').addEventListener('click', openShareModal);
  document.getElementById('share-cancel').addEventListener('click', closeShareModal);

  document.getElementById('sync-btn').addEventListener('click', openSyncModal);
  document.getElementById('sync-cancel').addEventListener('click', closeSyncModal);

  document.getElementById('export-units-btn').addEventListener('click', exportUnits);
  document.getElementById('import-units-btn').addEventListener('click', () => pickFile(importUnits));
  document.getElementById('export-dishes-btn').addEventListener('click', exportDishes);
  document.getElementById('import-dishes-btn').addEventListener('click', () => pickFile(importDishes));
  document.getElementById('file-input').addEventListener('change', handleFileInput);

  document.getElementById('add-ingredient-btn').addEventListener('click', () => {
    const ing = newIngredient();
    state.editing.ingredients.push(ing);
    const row = createIngredientRow(ing);
    document.getElementById('ingredients-list').append(row);
    row.querySelector('.ing-name').focus();
  });

  document.querySelectorAll('.tabbar button').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  window.addEventListener('language:changed', () => {
    applyTheme(state.theme || 'light');
    renderAll();
  });

  restoreToken();
  initGoogleDrive();
  setupSyncModal();
  initSync();

  renderAll();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js')
        .catch(err => console.warn('Service Worker не зарегистрирован:', err));
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}