// ---------- Общее состояние ----------
export const state = {
  dishes: [],
  bought: {},
  excludedDishes: {},
  collapsedCategories: {},
  units: [],
  activeTab: 'dishes',
  theme: 'light',
  language: null,

  // Метаданные синхронизации
  meta: {
    updatedAt: null,
  },

  // Состояние автосинхронизации
  sync: {
    enabled: false,
    lastSyncAt: null,
    lastError: null,
    isSyncing: false,
    pending: false,
    accountEmail: null,
  },

  // Runtime (не сохраняется в localStorage)
  editing: null,
  editingUnits: null,
  pendingImport: null,
};