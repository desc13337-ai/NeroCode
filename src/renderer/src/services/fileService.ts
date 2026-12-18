// Shape returned by `readDir`. Exported so consumers that cache or index the
// file tree share one definition instead of re-declaring it.
export interface Entry {
  name: string
  path: string
  isDir: boolean
}

class FileService {
  openFolder(): Promise<{ path: string; name: string } | null> {
    return window.api.fs.openFolder()
  }

  openFile(): Promise<{ path: string; name: string; content: string } | null> {
    return window.api.fs.openFile()
  }

  readDir(dir: string): Promise<Entry[]> {
    return window.api.fs.readDir(dir)
  }

  readFile(path: string): Promise<{ path: string; name: string; content: string } | null> {
    return window.api.fs.readFile(path)
  }

  save(payload: { path: string | null; content: string }): Promise<{ path: string; name: string } | null> {
    return window.api.fs.save(payload)
  }

  saveAs(payload: { content: string; suggestedName?: string }): Promise<{ path: string; name: string } | null> {
    return window.api.fs.saveAs(payload)
  }

  newTerminal(cwd: string | null): Promise<boolean> {
    return window.api.fs.newTerminal(cwd)
  }
}

export const fileService = new FileService()
