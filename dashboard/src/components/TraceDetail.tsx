import { Trace } from '../api';
import './TraceDetail.css';

interface TraceDetailProps {
    trace: Trace;
}

export function TraceDetail({ trace }: TraceDetailProps) {
    const duration = trace.metrics.totalDurationMs / 1000;

    // Calculate latency attribution percentages
    const llmPercent = (trace.metrics.llmDurationMs / trace.metrics.totalDurationMs) * 100 || 0;
    const toolPercent = (trace.metrics.toolDurationMs / trace.metrics.totalDurationMs) * 100 || 0;
    const overheadPercent = (trace.metrics.overheadMs / trace.metrics.totalDurationMs) * 100 || 0;

    // Extract events by type
    const stateChanges = trace.events.filter(e => e.eventType === 'state_change');
    const toolCalls = trace.events.filter(e => e.eventType === 'tool_call');
    const llmCalls = trace.events.filter(e => e.eventType === 'llm_call');
    const errors = trace.events.filter(e => e.eventType === 'error');
    const retries = trace.events.filter(e => e.eventType === 'retry');
    const replans = trace.events.filter(e => e.eventType === 'replan');

    return (
        <div className="trace-detail">
            <div className="trace-detail-header">
                <div className="trace-detail-title">
                    <span className={`status-badge ${trace.finalState.toLowerCase()}`}>
                        {trace.finalState}
                    </span>
                    <h3>{trace.taskId}</h3>
                </div>
                <div className="trace-detail-time">
                    {new Date(trace.startTime).toLocaleString()}
                </div>
            </div>

            {/* Key Metrics Grid */}
            <div className="metrics-grid">
                <MetricCard label="Duration" value={`${duration.toFixed(2)}s`} icon="⏱️" />
                <MetricCard label="Tool Calls" value={trace.metrics.toolCallCount} icon="🔧" />
                <MetricCard label="Retries" value={trace.metrics.retryCount} icon="🔄" />
                <MetricCard label="Tokens" value={trace.metrics.totalTokens.toLocaleString()} icon="💬" />
                <MetricCard label="Est. Cost" value={`$${trace.metrics.estimatedCost.toFixed(4)}`} icon="💰" />
                <MetricCard
                    label="Overhead"
                    value={`${trace.metrics.overheadMs}ms`}
                    icon="📊"
                    highlight={trace.metrics.overheadMs > 150}
                />
            </div>

            {/* Latency Attribution - Visual Breakdown */}
            <div className="section-card">
                <h4>⚡ Latency Attribution</h4>
                <p className="section-hint">Where time was spent during execution</p>

                <div className="latency-breakdown">
                    <div className="breakdown-bar">
                        <div
                            className="breakdown-segment llm"
                            style={{ width: `${llmPercent}%` }}
                        />
                        <div
                            className="breakdown-segment tool"
                            style={{ width: `${toolPercent}%` }}
                        />
                        <div
                            className="breakdown-segment overhead"
                            style={{ width: `${overheadPercent}%` }}
                        />
                    </div>

                    <div className="latency-details">
                        <div className="latency-row">
                            <span className="latency-label"><span className="dot llm" /> LLM Processing</span>
                            <span className="latency-value">{(trace.metrics.llmDurationMs / 1000).toFixed(2)}s</span>
                            <span className="latency-percent">{llmPercent.toFixed(1)}%</span>
                        </div>
                        <div className="latency-row">
                            <span className="latency-label"><span className="dot tool" /> Tool Execution</span>
                            <span className="latency-value">{(trace.metrics.toolDurationMs / 1000).toFixed(2)}s</span>
                            <span className="latency-percent">{toolPercent.toFixed(1)}%</span>
                        </div>
                        <div className="latency-row">
                            <span className="latency-label"><span className="dot overhead" /> Orchestration Overhead</span>
                            <span className="latency-value">{trace.metrics.overheadMs}ms</span>
                            <span className={`latency-percent ${trace.metrics.overheadMs > 150 ? 'warning' : 'success'}`}>
                                {overheadPercent.toFixed(1)}% {trace.metrics.overheadMs <= 150 ? '✓' : '⚠️'}
                            </span>
                        </div>
                    </div>

                    <div className="latency-target">
                        Target: &lt;150ms overhead • Current: {trace.metrics.overheadMs}ms
                        {trace.metrics.overheadMs <= 150
                            ? <span className="badge success">✓ Within Budget</span>
                            : <span className="badge warning">⚠️ Over Budget</span>
                        }
                    </div>
                </div>
            </div>

            {/* Cost Accounting */}
            {llmCalls.length > 0 && (
                <div className="section-card">
                    <h4>💰 Cost Accounting</h4>
                    <p className="section-hint">Token usage and estimated costs per LLM call</p>

                    <div className="cost-table">
                        <div className="cost-header">
                            <span>Provider</span>
                            <span>Model</span>
                            <span>Tokens</span>
                            <span>Latency</span>
                        </div>
                        {llmCalls.map((call, i) => (
                            <div key={i} className="cost-row">
                                <span className="provider-badge">{String(call.data.provider)}</span>
                                <span className="model-name">{String(call.data.model)}</span>
                                <span>{Number(call.data.tokens).toLocaleString()}</span>
                                <span>{Number(call.data.durationMs)}ms</span>
                            </div>
                        ))}
                        <div className="cost-total">
                            <span>Total Cost:</span>
                            <span className="cost-value">${trace.metrics.estimatedCost.toFixed(6)}</span>
                        </div>
                    </div>
                </div>
            )}

            {/* Retry & Replan Tracking */}
            {(retries.length > 0 || replans.length > 0) && (
                <div className="section-card recovery">
                    <h4>🔄 Failure Recovery</h4>
                    <p className="section-hint">Automatic retries and replanning actions</p>

                    <div className="recovery-grid">
                        <div className="recovery-stat">
                            <span className="recovery-number">{retries.length}</span>
                            <span className="recovery-label">Retries</span>
                        </div>
                        <div className="recovery-stat">
                            <span className="recovery-number">{replans.length}</span>
                            <span className="recovery-label">Replans</span>
                        </div>
                        <div className="recovery-stat">
                            <span className="recovery-number">{trace.metrics.retryCount}</span>
                            <span className="recovery-label">Total Attempts</span>
                        </div>
                    </div>

                    {retries.map((retry, i) => (
                        <div key={i} className="recovery-event retry">
                            <span className="recovery-icon">🔁</span>
                            <div className="recovery-content">
                                <span className="recovery-title">Retry #{Number(retry.data.attempt)}</span>
                                <span className="recovery-reason">{String(retry.data.reason)}</span>
                            </div>
                            <span className="recovery-time">{formatTimeDiff(trace.startTime, retry.timestamp)}</span>
                        </div>
                    ))}

                    {replans.map((replan, i) => (
                        <div key={i} className="recovery-event replan">
                            <span className="recovery-icon">📝</span>
                            <div className="recovery-content">
                                <span className="recovery-title">Replan Triggered</span>
                                <span className="recovery-reason">{String(replan.data.reason)}</span>
                            </div>
                            <span className="recovery-time">{formatTimeDiff(trace.startTime, replan.timestamp)}</span>
                        </div>
                    ))}
                </div>
            )}

            {/* Error Classification */}
            {errors.length > 0 && (
                <div className="section-card errors">
                    <h4>❌ Error Classification</h4>
                    <p className="section-hint">Classified errors with recovery status</p>

                    {errors.map((error, i) => (
                        <div key={i} className="error-item">
                            <div className="error-header">
                                <span className={`error-type ${getErrorClass(String(error.data.errorType))}`}>
                                    {String(error.data.errorType)}
                                </span>
                                <span className="error-time">{formatTimeDiff(trace.startTime, error.timestamp)}</span>
                            </div>
                            <p className="error-message">{String(error.data.message)}</p>
                            <div className="error-meta">
                                <span className={`badge ${isRetryable(String(error.data.errorType)) ? 'retryable' : 'terminal'}`}>
                                    {isRetryable(String(error.data.errorType)) ? '🔄 Retryable' : '⛔ Terminal'}
                                </span>
                                <span className={`badge ${shouldReplan(String(error.data.errorType)) ? 'replan' : ''}`}>
                                    {shouldReplan(String(error.data.errorType)) ? '📝 Triggers Replan' : ''}
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Tool Execution DAG */}
            {toolCalls.length > 0 && (
                <div className="section-card">
                    <h4>🔧 Tool Execution Flow</h4>
                    <p className="section-hint">Sequential tool calls with input/output validation</p>

                    <div className="tool-dag">
                        {toolCalls.map((tool, i) => (
                            <div key={i} className="dag-node">
                                <div className="dag-connector">
                                    {i > 0 && <div className="dag-line" />}
                                    <div className={`dag-dot ${tool.data.success ? 'success' : 'failed'}`} />
                                </div>
                                <div className={`dag-card ${tool.data.success ? 'success' : 'failed'}`}>
                                    <div className="dag-header">
                                        <span className="dag-tool-name">{String(tool.data.toolName)}</span>
                                        <span className="dag-latency">{Number(tool.data.durationMs)}ms</span>
                                    </div>
                                    <div className="dag-body">
                                        <div className="dag-io">
                                            <span className="dag-label">Input:</span>
                                            <pre className="dag-code">{JSON.stringify(tool.data.input, null, 2)}</pre>
                                        </div>
                                        <div className="dag-io">
                                            <span className="dag-label">Output:</span>
                                            <pre className="dag-code">{JSON.stringify(tool.data.output, null, 2)}</pre>
                                        </div>
                                    </div>
                                    <div className="dag-footer">
                                        <span className={`validation-badge ${tool.data.success ? 'valid' : 'invalid'}`}>
                                            {tool.data.success ? '✓ Schema Valid' : '✗ Validation Failed'}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* State Machine Visualization */}
            <div className="section-card">
                <h4>🔀 Execution State Machine</h4>
                <p className="section-hint">State transitions during execution</p>

                <div className="state-flow">
                    {stateChanges.map((change, i) => (
                        <div key={i} className="state-transition">
                            <span className={`state-badge ${String(change.data.from).toLowerCase()}`}>
                                {String(change.data.from)}
                            </span>
                            <span className="state-arrow">→</span>
                            <span className={`state-badge ${String(change.data.to).toLowerCase()}`}>
                                {String(change.data.to)}
                            </span>
                            <span className="state-time">{formatTimeDiff(trace.startTime, change.timestamp)}</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Full Event Timeline */}
            <div className="section-card">
                <h4>📋 Event Timeline ({trace.events.length})</h4>
                <p className="section-hint">Complete execution trace</p>

                <div className="events-list">
                    {trace.events.map((event, i) => (
                        <div key={i} className="event-item">
                            <div className="event-header">
                                <span className={`event-type ${event.eventType.replace('_', '-')}`}>
                                    {getEventIcon(event.eventType)} {event.eventType}
                                </span>
                                <span className="event-time">
                                    {formatTimeDiff(trace.startTime, event.timestamp)}
                                </span>
                            </div>
                            <pre className="event-data">{JSON.stringify(event.data, null, 2)}</pre>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function MetricCard({ label, value, icon, highlight }: {
    label: string;
    value: string | number;
    icon: string;
    highlight?: boolean;
}) {
    return (
        <div className={`metric-card ${highlight ? 'highlight' : ''}`}>
            <span className="metric-card-icon">{icon}</span>
            <div className="metric-card-content">
                <span className="metric-card-value">{value}</span>
                <span className="metric-card-label">{label}</span>
            </div>
        </div>
    );
}

function getEventIcon(type: string): string {
    switch (type) {
        case 'state_change': return '🔄';
        case 'tool_call': return '🔧';
        case 'llm_call': return '🤖';
        case 'error': return '❌';
        case 'retry': return '🔁';
        case 'replan': return '📝';
        default: return '📌';
    }
}

function formatTimeDiff(start: number, current: number): string {
    const diff = current - start;
    if (diff < 1000) return `+${diff}ms`;
    return `+${(diff / 1000).toFixed(2)}s`;
}

function getErrorClass(errorType: string): string {
    if (errorType.includes('VALIDATION') || errorType.includes('SCHEMA')) return 'validation';
    if (errorType.includes('TIMEOUT')) return 'timeout';
    if (errorType.includes('RATE_LIMIT')) return 'rate-limit';
    if (errorType.includes('TOOL')) return 'tool';
    return 'unknown';
}

function isRetryable(errorType: string): boolean {
    const retryable = ['VALIDATION_ERROR', 'TOOL_TIMEOUT', 'TOOL_EXECUTION_ERROR',
        'LLM_RATE_LIMIT', 'LLM_CONTEXT_OVERFLOW', 'SCHEMA_MISMATCH'];
    return retryable.some(e => errorType.includes(e));
}

function shouldReplan(errorType: string): boolean {
    const replanTriggers = ['VALIDATION_ERROR', 'SCHEMA_MISMATCH', 'TOOL_NOT_FOUND'];
    return replanTriggers.some(e => errorType.includes(e));
}
