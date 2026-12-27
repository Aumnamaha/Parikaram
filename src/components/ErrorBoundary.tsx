import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  name: string;
  onClose?: () => void;
}

interface State {
  failed: boolean;
}

/** Isolate rendering failures without concealing their diagnostics. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`${this.props.name} failed to render:`, error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="p-4 text-sm text-[var(--text-secondary)]">
        <p>{this.props.name} encountered an error.</p>
        {this.props.onClose ? (
          <button type="button" onClick={this.props.onClose}>Close</button>
        ) : (
          <button type="button" onClick={() => window.location.reload()}>Reload</button>
        )}
      </div>
    );
  }
}
