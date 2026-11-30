import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export class ErrorBoundary extends React.Component {
  state = { hasError: false, error: null, errorInfo: null };

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error('Uncaught React application error:', error, errorInfo);
    (this as any).setState({ error, errorInfo });
  }

  render() {
    if ((this as any).state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-sans">
          <div className="max-w-md w-full bg-white rounded-3xl shadow-2xl p-8 border border-slate-200 text-center space-y-6">
            <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-black text-slate-900 tracking-tight">Application Encountered an Error</h1>
              <p className="text-xs text-slate-500 leading-relaxed">
                The application caught an unexpected runtime or rendering exception. Please try refreshing or reloading the page.
              </p>
            </div>
            {(this as any).state.error && (
              <div className="p-4 bg-slate-900 text-rose-300 rounded-2xl text-left font-mono text-[11px] overflow-x-auto max-h-40 border border-slate-800 shadow-inner">
                <p className="font-bold text-rose-400 mb-1">{String((this as any).state.error)}</p>
                {(this as any).state.errorInfo && (
                  <pre className="text-[10px] text-slate-400 whitespace-pre-wrap">
                    {String(((this as any).state.errorInfo as any).componentStack)}
                  </pre>
                )}
              </div>
            )}
            <button
              onClick={() => window.location.reload()}
              className="w-full h-11 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-xl shadow-lg shadow-orange-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 animate-spin" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return (this as any).props.children;
  }
}
