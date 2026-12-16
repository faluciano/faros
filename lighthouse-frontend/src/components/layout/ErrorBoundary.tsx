import { Component, type ErrorInfo, type ReactNode } from "react";
import { isChunkLoadError } from "../../utils/chunkRecovery";
import PageState from "./PageState";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

// Prevents uncaught render or lazy-chunk failures from leaving the user on a
// blank screen, offering a direct reload action instead.
class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Uncaught application error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      const stale = isChunkLoadError(this.state.error);
      return (
        <PageState
          tone="error"
          title={stale ? "Faros was just updated" : "Something went off course"}
          message={
            stale
              ? "Reload the page to load the latest version of Faros."
              : "Something unexpected interrupted this view. Reload the page to try again."
          }
          retryLabel="Reload page"
          onRetry={() => window.location.reload()}
        />
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
