// ---------- Общее состояние ----------
// Импортируется всеми модулями. Менять через state.<prop> = ...
export const state = {
  dishes: [],
  bought: {},
  excludedDishes: {},
  collapsedCategories: {},
  units: [],
  activeTab: 'dishes',

  // runtime (не сохраняется в localStorage)
  editing: null,
  editingUnits: null,
  pendingImport: null,
};