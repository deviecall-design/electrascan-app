import React from "react";

interface State {
  error: Error | null;
}

/**
 * A render crash used to unmount the whole app, which looked like a blank page.
 * This keeps the shell and says what happened.
 */
export default class RouteErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{ maxWidth: 560, margin: "24px auto", padding: 24 }}>
        <h1 style={{ margin: "0 0 8px", fontSize: 22 }}>This page could not be opened</h1>
        <p style={{ margin: "0 0 16px", lineHeight: 1.5 }}>
          ElectraScan hit a problem loading this view. The rest of the workspace is still available.
        </p>
        <p style={{ margin: "0 0 16px", fontSize: 14 }}>{this.state.error.message}</p>
        <button
          type="button"
          onClick={() => this.setState({ error: null })}
          style={{ minHeight: 44, padding: "0 16px", borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff", fontWeight: 700 }}
        >
          Try again
        </button>
      </div>
    );
  }
}
