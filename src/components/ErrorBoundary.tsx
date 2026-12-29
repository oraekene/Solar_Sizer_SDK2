import React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

interface Props {
  children?: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="app-shell" style={{ justifyContent: "center", alignItems: "center", padding: 24 }}>
          <section className="panel" style={{ maxWidth: 540, width: "100%" }} aria-labelledby="error-title">
            <p className="sys-status status-risk" style={{ marginBottom: 10 }}>
              <AlertCircle className="w-4 h-4" aria-hidden="true" /> SolarSizer stopped
            </p>
            <h1 id="error-title" style={{ fontSize: "2rem", margin: "0 0 10px" }}>This page hit an error.</h1>
            <p style={{ margin: "0 0 20px", color: "var(--text-muted)", maxWidth: "48ch" }}>
              Reload to try again. Saved profiles and results stay in this browser.
            </p>
            <button type="button" onClick={() => window.location.reload()} className="btn btn-primary">
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Reload SolarSizer
            </button>
            {this.state.error && (
              <pre style={{ marginTop: 24, padding: 14, background: "var(--surface-2)", borderRadius: 8, overflow: "auto", maxHeight: 160, fontSize: "0.75rem", whiteSpace: "pre-wrap" }}>
                {this.state.error.toString()}
              </pre>
            )}
          </section>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
