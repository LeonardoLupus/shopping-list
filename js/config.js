// ---------- Константы ----------
export const DEFAULT_UNITS = [
  { id: 'pcs',   label: 'шт',      baseId: null,   factor: 1,    builtin: true },
  { id: 'g',     label: 'г',       baseId: null,   factor: 1,    builtin: true },
  { id: 'kg',    label: 'кг',      baseId: 'g',    factor: 1000, builtin: true },
  { id: 'ml',    label: 'мл',      baseId: null,   factor: 1,    builtin: true },
  { id: 'l',     label: 'л',       baseId: 'ml',   factor: 1000, builtin: true },
];

export const STORAGE_KEY = 'shopping-list-v2';