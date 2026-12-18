
import { getThemeDef, THEME_VAR_KEYS, type ThemeBase } from '../theme/themes'

export type Theme = ThemeBase

const ID_KEY = 'sreda.themeId'
const LEGACY_KEY = 'sreda.theme'

let currentId = 'crab-dark'
let storageSyncInstalled = false

try {
  const savedId = localStorage.getItem(ID_KEY)
  if (savedId) {
    currentId = savedId
  } else {
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy === 'light') currentId = 'crab-light'
    else if (legacy === 'dark') currentId = 'crab-dark'
  }
} catch {
}

export function getTheme(): Theme {
  return getThemeDef(currentId).base
}

export function getThemeId(): string {
  return currentId
}

export function applyThemeId(id: string,persist=true): void {
  const def = getThemeDef(id)
  if(persist)currentId = def.id
  const root = document.documentElement
  root.setAttribute('data-theme', def.base)
  
  root.setAttribute('data-theme-id', def.id)
  for (const key of THEME_VAR_KEYS) root.style.removeProperty(key)
  for (const [key, value] of Object.entries(def.vars)) root.style.setProperty(key, value)
  if(!persist)return
  try {
    localStorage.setItem(ID_KEY, def.id)
    localStorage.setItem(LEGACY_KEY, def.base)
  } catch {
  }
}

export function applyTheme(base: Theme): void {
  applyThemeId(base === 'light' ? 'crab-light' : 'crab-dark')
}

export function initTheme(): void {
  applyThemeId(currentId)
  if (storageSyncInstalled) return
  storageSyncInstalled = true
  window.addEventListener('storage', (event) => {
    if (event.key !== ID_KEY || !event.newValue || event.newValue === currentId) return
    applyThemeId(event.newValue)
  })
  window.addEventListener('focus', () => {
    try {
      const stored = localStorage.getItem(ID_KEY)
      if (stored && stored !== currentId) applyThemeId(stored)
    } catch {
      
    }
  })
}
