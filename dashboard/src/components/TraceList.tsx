import { Trace } from '../api';
import './TraceList.css';

interface TraceListProps {
    traces: Trace[];
    onSelect: (trace: Trace) => void;
    selectedId?: string;
    loading: boolean;
}

export function TraceList({ traces, onSelect, selectedId, loading }: TraceListProps) {
    if (loading && traces.length === 0) {
        return (
            <div className="trace-list">
                {[1, 2, 3].map((i) => (
                    <div key={i} className="trace-item skeleton-item">
                        <div className="skeleton skeleton-badge" />
                        <div className="skeleton skeleton-text" />
                        <div className="skeleton skeleton-small" />
                    </div>
                ))}
            </div>
        );
    }

    if (traces.length === 0) {
        return (
            <div className="trace-list-empty">
                <span className="empty-icon">📭</span>
                <p>No traces yet</p>
                <p className="empty-hint">Execute a task to see traces here</p>
            </div>
        );
    }

    return (
        <div className="trace-list">
            {traces.map((trace) => (
                <button
                    key={trace.taskId}
                    className={`trace-item ${selectedId === trace.taskId ? 'selected' : ''}`}
                    onClick={() => onSelect(trace)}
                >
                    <div className="trace-item-header">
                        <span className={`trace-status ${trace.finalState.toLowerCase()}`}>
                            {trace.finalState === 'COMPLETED' ? '✓' : trace.finalState === 'FAILED' ? '✗' : '◌'}
                        </span>
                        <span className="trace-id">{trace.taskId.slice(0, 20)}...</span>
                    </div>

                    <div className="trace-item-meta">
                        <span className="trace-metric">
                            <span className="metric-icon">⚡</span>
                            {(trace.metrics.totalDurationMs / 1000).toFixed(1)}s
                        </span>
                        <span className="trace-metric">
                            <span className="metric-icon">🔧</span>
                            {trace.metrics.toolCallCount}
                        </span>
                        <span className="trace-metric">
                            <span className="metric-icon">💬</span>
                            {trace.metrics.totalTokens}
                        </span>
                    </div>

                    <div className="trace-item-time">
                        {formatTimeAgo(trace.startTime)}
                    </div>
                </button>
            ))}
        </div>
    );
}

function formatTimeAgo(timestamp: number): string {
    const seconds = Math.floor((Date.now() - timestamp) / 1000);

    if (seconds < 60) return `${seconds}s ago`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
}
