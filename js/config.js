// ---------- Константы ----------
export const DEFAULT_UNITS = [
  { id: 'pcs', label: 'pcs', baseId: null, factor: 1,    builtin: true },
  { id: 'g',   label: 'g',   baseId: null, factor: 1,    builtin: true },
  { id: 'kg',  label: 'kg',  baseId: 'g',  factor: 1000, builtin: true },
  { id: 'ml',  label: 'ml',  baseId: null, factor: 1,    builtin: true },
  { id: 'l',   label: 'l',   baseId: 'ml', factor: 1000, builtin: true },
];

export const STORAGE_KEY = 'shopping-list-v2';