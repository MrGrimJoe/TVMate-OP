import React from 'react';

/** A page that crashes, or fails to download, offers a way out instead of a blank screen. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  declare props: Readonly<{ children: React.ReactNode }>;
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex flex-col items-center gap-4 px-6 py-20 text-center">
        <p className="text-sm text-label">This screen stopped working. Your saved connections are safe.</p>
        <button type="button" onClick={() => window.location.reload()} className="min-h-[44px] rounded-lg bg-label px-5 text-sm font-medium text-canvas">
          Reload TVMate
        </button>
      </div>
    );
  }
}
