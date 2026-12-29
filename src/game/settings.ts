const STORE = 'espyro-flight', DEFAULTS = { assisted: true, cinema: false, blur: false, guide: true, invert: false, wind: true, aim: true, effects: true, music: true, mission: 'dekat' };
export type Settings = typeof DEFAULTS;
export type Switch = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, typeof saved?.[k] === typeof v ? saved[k] : v])) as Settings;
  } catch { return { ...DEFAULTS }; }
}
export const saveSettings = (s: Settings) => { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private mode: the choice lasts until the page closes */ } };
