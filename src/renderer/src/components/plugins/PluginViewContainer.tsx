import React, { useEffect, useState, useCallback } from 'react'
import * as ReactDOMClient from 'react-dom/client'
import { ExternalLink, RotateCw, Bug, Folder, AlertTriangle, Code, Terminal, FileText, X, Copy, Check } from '../icons/lucide'
import ts from 'typescript'
import { usePlugins } from '../../state/PluginContext'

interface PluginViewContainerProps {
  pluginPath: string
  entryFile: string
  title: string
  minimal?: boolean
}

interface PluginLogMessage {
  id: string
  type: 'log' | 'warn' | 'error' | 'main'
  text: string
  time: string
}

interface ErrorBoundaryProps {
  children: React.ReactNode
  onReload: () => void
  onOpenFolder: () => void
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
  errorInfo: React.ErrorInfo | null
}

class PluginErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null, errorInfo: null }
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    this.setState({ errorInfo })
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 16, background: '#181825', color: '#f38ba8', borderRadius: 8, margin: 8, border: '1px solid rgba(243, 139, 168, 0.4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.95rem', marginBottom: 8 }}>
            <AlertTriangle size={18} /> Plugin Runtime Exception
          </div>
          <div style={{ background: '#11111b', padding: 12, borderRadius: 6, fontFamily: 'monospace', fontSize: '0.8rem', whiteSpace: 'pre-wrap', color: '#f38ba8', maxHeight: 220, overflow: 'auto', marginBottom: 12, border: '1px solid #313244' }}>
            {this.state.error?.toString()}
            {'\n\n'}
            {this.state.errorInfo?.componentStack}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null, errorInfo: null })
                this.props.onReload()
              }}
              style={{ background: '#89b4fa', color: '#11111b', border: 'none', padding: '6px 12px', borderRadius: 4, cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}
            >
              <RotateCw size={14} /> Reload View
            </button>
            <button
              onClick={this.props.onOpenFolder}
              style={{ background: 'rgba(255,255,255,0.08)', color: '#cdd6f4', border: '1px solid rgba(255,255,255,0.1)', padding: '6px 12px', borderRadius: 4, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}
            >
              <Folder size={14} /> Open Plugin Directory
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export const PluginViewContainer: React.FC<PluginViewContainerProps> = ({
  pluginPath,
  entryFile,
  title,
  minimal = false
}) => {
  const { reloadNonce, pluginDebugMode } = usePlugins()
  const [localReloadCount, setLocalReloadCount] = useState(0)
  const [ReactComponent, setReactComponent] = useState<React.ComponentType | null>(null)
  const [htmlContent, setHtmlContent] = useState<string | null>(null)
  const [cssContent, setCssContent] = useState<string | null>(null)
  const [transpiledJs, setTranspiledJs] = useState<string>('')
  const [manifestJson, setManifestJson] = useState<string>('')
  const [error, setError] = useState<string | null>(null)

  
  const [isDebugOpen, setIsDebugOpen] = useState(false)
  const [debugTab, setDebugTab] = useState<'logs' | 'manifest' | 'code'>('logs')
  const [logs, setLogs] = useState<PluginLogMessage[]>([])
  const [copied, setCopied] = useState(false)

  const addLog = useCallback((type: 'log' | 'warn' | 'error' | 'main', text: string) => {
    const entry: PluginLogMessage = {
      id: Math.random().toString(36).slice(2, 9),
      type,
      text,
      time: new Date().toLocaleTimeString()
    }
    setLogs((prev) => [...prev.slice(-100), entry])
  }, [])

  
  useEffect(() => {
    if (window.api?.plugins?.onDebugLog) {
      const unsub = window.api.plugins.onDebugLog((rawEntry: any) => {
        if (rawEntry && typeof rawEntry === 'object') {
          addLog('main', `[Main Process] ${rawEntry.message} ${rawEntry.details ? JSON.stringify(rawEntry.details) : ''}`)
        }
      })
      return unsub
    }
    return undefined
  }, [addLog])

  const loadPluginView = useCallback(async () => {
    try {
      const ext = entryFile.split('.').pop()?.toLowerCase()
      const fullPath = `${pluginPath}/${entryFile}`

      
      try {
        if (window.api?.plugins?.readFile) {
          const rawManifest = await window.api.plugins.readFile(`${pluginPath}/plugin.json`)
          setManifestJson(rawManifest)
        }
      } catch {}

      if (ext === 'html') {
        if (window.api?.plugins?.readFile) {
          const rawHtml = await window.api.plugins.readFile(fullPath)
          setHtmlContent(rawHtml)
          setReactComponent(null)
          setError(null)
          setTranspiledJs('/* Raw HTML Entry View */')
        }
      } else {
        
        let css: string | null = null
        const cssPath = fullPath.replace(/\.(tsx|jsx|js|ts)$/, '.css')
        if (window.api?.plugins?.readFile) {
          try {
            css = await window.api.plugins.readFile(cssPath)
          } catch {
            
          }
        }

        if (window.api?.plugins?.readFile) {
          const rawContent = await window.api.plugins.readFile(fullPath)

          if (ext === 'tsx' || ext === 'jsx' || ext === 'ts' || ext === 'js') {
            const jsCode = ts.transpileModule(rawContent, {
              compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                jsx: ts.JsxEmit.React,
                target: ts.ScriptTarget.ES2020,
                removeComments: false
              }
            }).outputText

            setTranspiledJs(jsCode)

            const exports: Record<string, any> = {}
            const module = { exports }

            const customConsole = {
              log: (...args: any[]) => {
                console.log(`[Plugin: ${title}]`, ...args)
                addLog('log', args.map((a) => (typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a))).join(' '))
              },
              warn: (...args: any[]) => {
                console.warn(`[Plugin: ${title}]`, ...args)
                addLog('warn', args.map((a) => (typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a))).join(' '))
              },
              error: (...args: any[]) => {
                console.error(`[Plugin: ${title}]`, ...args)
                addLog('error', args.map((a) => (typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a))).join(' '))
              }
            }

            const customRequire = (name: string) => {
              if (name === 'react') return Object.assign({}, React, { default: React, __esModule: true })
              if (name === 'react-dom' || name === 'react-dom/client') return Object.assign({}, ReactDOMClient, { default: ReactDOMClient, __esModule: true })
              return {}
            }

            const fn = new Function(
              'React',
              'ReactDOM',
              'module',
              'exports',
              'require',
              'console',
              jsCode + '\n return module.exports.default || exports.default || Object.values(exports).find(v => typeof v === "function") || Object.values(module.exports).find(v => typeof v === "function");'
            )
            const TargetComp = fn(React, ReactDOMClient, module, exports, customRequire, customConsole)

            if (TargetComp) {
              setReactComponent(() => TargetComp)
              setHtmlContent(null)
              setCssContent(css)
              setError(null)
              addLog('log', `Loaded plugin view ${entryFile} successfully`)
            } else {
              setError(`Could not find exported React component in ${entryFile}`)
              addLog('error', `Could not find exported React component in ${entryFile}`)
            }
          } else {
            setReactComponent(null)
            setHtmlContent(rawContent)
            setError(null)
          }
        } else {
          setError(`Could not read plugin file: ${fullPath}`)
        }
      }
    } catch (err) {
      setError((err as Error).message)
      addLog('error', (err as Error).message)
    }
  }, [pluginPath, entryFile, title, addLog])

  useEffect(() => {
    void loadPluginView()
  }, [loadPluginView, reloadNonce, localReloadCount])

  const handleOpenFolder = () => {
    if (window.api?.fs?.showInFolder) {
      window.api.fs.showInFolder(pluginPath)
    } else if (window.api?.fs?.revealInFinder) {
      window.api.fs.revealInFinder(pluginPath)
    }
  }

  const handleCopyLogs = () => {
    const text = logs.map((l) => `[${l.time}] [${l.type.toUpperCase()}] ${l.text}`).join('\n')
    if (window.api?.app?.copy) {
      window.api.app.copy(text)
    } else {
      navigator.clipboard.writeText(text)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const openInNewWindow = () => {
    if (!ReactComponent && !htmlContent) return
    const win = window.open('', title, 'width=700,height=500')
    if (!win) return

    const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark'
    const currentThemeId = document.documentElement.getAttribute('data-theme-id') || 'crab-dark'
    const styleAttr = document.documentElement.getAttribute('style') || ''

    win.document.open()
    win.document.write(`<!DOCTYPE html>
<html data-theme="${currentTheme}" data-theme-id="${currentThemeId}" style="${styleAttr.replace(/"/g, '&quot;')}">
<head>
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    body { background: var(--color-bg, #1e1e2e); color: var(--color-text, #cdd6f4); padding: 12px; font-size: 13px; }
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: var(--color-border, #45475a); border-radius: 3px; }
    button, input, select, textarea { font-family: inherit; }
    ${cssContent || ''}
  </style>
</head>
<body>
  <div id="root"></div>
</body>
</html>`)
    win.document.close()

    if (ReactComponent) {
      const rootEl = win.document.getElementById('root')
      if (rootEl) {
        const root = ReactDOMClient.createRoot(rootEl)
        root.render(React.createElement(ReactComponent))
      }
    } else if (htmlContent) {
      win.document.body.innerHTML = htmlContent
    }
  }

  if (minimal) {
    return (
      <div style={{ display: 'inline-flex', alignItems: 'center' }}>
        {cssContent && <style>{cssContent}</style>}
        <PluginErrorBoundary onReload={() => setLocalReloadCount((c) => c + 1)} onOpenFolder={handleOpenFolder}>
          {ReactComponent ? (
            <ReactComponent />
          ) : (
            <iframe
              srcDoc={htmlContent || ''}
              title={title}
              sandbox="allow-scripts allow-modals allow-forms"
              style={{ border: 'none', background: 'transparent' }}
            />
          )}
        </PluginErrorBoundary>
      </div>
    )
  }

  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--color-bg, #1e1e2e)', color: 'var(--color-text, #cdd6f4)', position: 'relative' }}>
      {cssContent && <style>{cssContent}</style>}
      
      
      <div
        style={{
          padding: '4px 10px',
          background: 'var(--color-chrome, #181825)',
          borderBottom: '1px solid var(--color-border, #313244)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          userSelect: 'none',
          fontSize: '0.78rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontWeight: 600, color: 'var(--color-text, #cdd6f4)' }}>{title}</span>
          <span style={{ fontSize: '0.68rem', color: '#a6adc8', background: 'rgba(255,255,255,0.06)', padding: '1px 5px', borderRadius: 3 }}>
            {entryFile}
          </span>
        </div>

        
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {pluginDebugMode && (
            <>
              <button
                style={{
                  background: isDebugOpen ? '#89b4fa' : 'transparent',
                  color: isDebugOpen ? '#11111b' : 'var(--color-text-secondary, #a6adc8)',
                  border: 'none',
                  padding: '3px 6px',
                  borderRadius: 4,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: '0.72rem',
                  fontWeight: 500
                }}
                title="Toggle Plugin Debug Inspector"
                onClick={() => setIsDebugOpen(!isDebugOpen)}
              >
                <Bug size={13} /> Inspect
              </button>

              <button
                style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary, #a6adc8)', cursor: 'pointer', padding: 3, borderRadius: 4, display: 'flex', alignItems: 'center' }}
                title="Reload Plugin View (Re-transpile & Re-mount)"
                onClick={() => setLocalReloadCount((c) => c + 1)}
              >
                <RotateCw size={13} />
              </button>

              <button
                style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary, #a6adc8)', cursor: 'pointer', padding: 3, borderRadius: 4, display: 'flex', alignItems: 'center' }}
                title="Open Plugin Directory"
                onClick={handleOpenFolder}
              >
                <Folder size={13} />
              </button>
            </>
          )}

          <button
            style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary, #a6adc8)', cursor: 'pointer', padding: 3, borderRadius: 4, display: 'flex', alignItems: 'center' }}
            title="Open in separate external window"
            onClick={openInNewWindow}
          >
            <ExternalLink size={13} />
          </button>
        </div>
      </div>

      
      <div style={{ flex: 1, overflow: 'auto', padding: 8 }}>
        {error ? (
          <div style={{ padding: 16, color: '#f38ba8', background: '#11111b', borderRadius: 6, border: '1px solid #f38ba8', fontSize: '0.85rem' }}>
            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
              <AlertTriangle size={16} /> Plugin Compilation / Load Error:
            </div>
            <pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontFamily: 'monospace', fontSize: '0.8rem' }}>{error}</pre>
          </div>
        ) : ReactComponent === null && htmlContent === null ? (
          <div style={{ padding: 16, color: '#a6adc8', fontSize: '0.85rem' }}>Loading plugin view...</div>
        ) : (
          <PluginErrorBoundary onReload={() => setLocalReloadCount((c) => c + 1)} onOpenFolder={handleOpenFolder}>
            {ReactComponent ? (
              <ReactComponent />
            ) : (
              <iframe
                srcDoc={htmlContent || ''}
                title={title}
                sandbox="allow-scripts allow-modals allow-forms"
                style={{
                  width: '100%',
                  height: '100%',
                  border: 'none',
                  background: 'transparent'
                }}
              />
            )}
          </PluginErrorBoundary>
        )}
      </div>

      
      {pluginDebugMode && isDebugOpen && (
        <div
          style={{
            height: 220,
            background: '#11111b',
            borderTop: '1px solid var(--color-border, #313244)',
            display: 'flex',
            flexDirection: 'column',
            fontSize: '0.75rem'
          }}
        >
          
          <div
            style={{
              padding: '4px 8px',
              background: '#181825',
              borderBottom: '1px solid #313244',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}
          >
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                onClick={() => setDebugTab('logs')}
                style={{
                  background: debugTab === 'logs' ? '#313244' : 'transparent',
                  color: debugTab === 'logs' ? '#cba6f7' : '#a6adc8',
                  border: 'none',
                  padding: '3px 8px',
                  borderRadius: 4,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontWeight: 600
                }}
              >
                <Terminal size={12} /> Console Logs ({logs.length})
              </button>
              <button
                onClick={() => setDebugTab('manifest')}
                style={{
                  background: debugTab === 'manifest' ? '#313244' : 'transparent',
                  color: debugTab === 'manifest' ? '#cba6f7' : '#a6adc8',
                  border: 'none',
                  padding: '3px 8px',
                  borderRadius: 4,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontWeight: 600
                }}
              >
                <FileText size={12} /> Manifest JSON
              </button>
              <button
                onClick={() => setDebugTab('code')}
                style={{
                  background: debugTab === 'code' ? '#313244' : 'transparent',
                  color: debugTab === 'code' ? '#cba6f7' : '#a6adc8',
                  border: 'none',
                  padding: '3px 8px',
                  borderRadius: 4,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontWeight: 600
                }}
              >
                <Code size={12} /> Transpiled JS
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {debugTab === 'logs' && (
                <button
                  onClick={handleCopyLogs}
                  style={{ background: 'none', border: 'none', color: '#a6adc8', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3 }}
                  title="Copy log text"
                >
                  {copied ? <Check size={12} color="#a6e3a1" /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
                </button>
              )}
              <button
                onClick={() => setIsDebugOpen(false)}
                style={{ background: 'none', border: 'none', color: '#a6adc8', cursor: 'pointer', padding: 2 }}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          
          <div style={{ flex: 1, overflow: 'auto', padding: 8, fontFamily: 'monospace' }}>
            {debugTab === 'logs' && (
              logs.length === 0 ? (
                <div style={{ color: '#6c7086', fontStyle: 'italic', padding: 8 }}>No logs captured yet.</div>
              ) : (
                logs.map((l) => (
                  <div
                    key={l.id}
                    style={{
                      padding: '2px 0',
                      borderBottom: '1px solid rgba(255,255,255,0.03)',
                      color: l.type === 'error' ? '#f38ba8' : l.type === 'warn' ? '#f9e2af' : l.type === 'main' ? '#cba6f7' : '#cdd6f4',
                      display: 'flex',
                      gap: 8,
                      wordBreak: 'break-all'
                    }}
                  >
                    <span style={{ color: '#585b70', userSelect: 'none' }}>[{l.time}]</span>
                    <span>{l.text}</span>
                  </div>
                ))
              )
            )}

            {debugTab === 'manifest' && (
              <pre style={{ margin: 0, color: '#a6e3a1', fontSize: '0.75rem', whiteSpace: 'pre-wrap' }}>
                {manifestJson || '// Manifest empty or not found'}
              </pre>
            )}

            {debugTab === 'code' && (
              <pre style={{ margin: 0, color: '#89b4fa', fontSize: '0.75rem', whiteSpace: 'pre-wrap' }}>
                {transpiledJs || '// Transpiled output empty'}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

