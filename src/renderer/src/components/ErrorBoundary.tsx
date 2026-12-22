import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { error: Error | null }

/** Keeps the overlay alive when a render error occurs instead of unmounting the whole tree. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[renderer] render error', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="overlay">
        <header className="titlebar">
          <span className="brand">PoE2 Craft Overlay</span>
          <button className="icon" title="Schließen" onClick={() => window.overlay.hide()}>
            ✕
          </button>
        </header>
        <main className="content">
          <div className="empty error">
            <p>Anzeige-Fehler: {this.state.error.message}</p>
            <button onClick={() => this.setState({ error: null })}>Zurück</button>
          </div>
        </main>
      </div>
    )
  }
}

