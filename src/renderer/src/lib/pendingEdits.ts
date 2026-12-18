import { on as onAppEvent } from './appEvents'

export interface PendingEdit {
  id: string
  path: string
  name: string
  startLine: number
  endLine: number
   
  before: string
   
  after: string
   
  fileBefore: string
}

const KEY = 'crabcode.pendingEdits'

function load(): PendingEdit[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as PendingEdit[]) : []
  } catch {
    return []
  }
}

let items: PendingEdit[] = load()
const subs = new Set<(list: PendingEdit[]) => void>()

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      items = load()
      subs.forEach((fn) => fn(items))
    }
  })

  onAppEvent('editor:agentEdit', ({ path, before, after }) => {
    if (!path) return
    const name = path.split(/[/\\]/).pop() || path
    const oldText = before ?? ''
    const newText = after ?? ''
    if (oldText === newText && oldText !== '') return
    const oldLines = oldText ? oldText.split('\n').length : 1
    const newLines = newText ? newText.split('\n').length : 1
    const pending: PendingEdit = {
      id: `agent-${path}-${Date.now()}`,
      path,
      name,
      startLine: 1,
      endLine: newLines,
      before: oldText,
      after: newText,
      fileBefore: oldText
    }
    addPendingEdit(pending)
  })
}

function publish(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items))
  } catch {
     
  }
  subs.forEach((fn) => fn(items))
}

export function getPendingEdits(): PendingEdit[] {
  return items
}

export function getPendingEditFor(path: string): PendingEdit | undefined {
  return items.find((x) => x.path === path)
}

export function addPendingEdit(edit: PendingEdit): void {
  items = [...items.filter((x) => x.path !== edit.path), edit]
  publish()
}

export function removePendingEdit(id: string): void {
  const next = items.filter((x) => x.id !== id)
  if (next.length === items.length) return
  items = next
  publish()
}

export function clearPendingEdits(): void {
  if (items.length === 0) return
  items = []
  publish()
}

export function subscribePendingEdits(fn: (list: PendingEdit[]) => void): () => void {
  subs.add(fn)
  return () => subs.delete(fn)
}
