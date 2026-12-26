/** Everything it remembers. Storage may be turned off, so nothing depends on it. */
export const load = (key: string) => { try { return localStorage.getItem(`embers:${key}`) } catch { return null } }
export const save = (key: string, value: string | number) => { try { localStorage.setItem(`embers:${key}`, String(value)) } catch { /* Playing on is fine. */ } }
export const best = (key: string) => { const n = Number(load(key)); return Number.isFinite(n) && n > 0 ? n : 0 }
