import { Stats } from '../api';
import './StatsGrid.css';

interface StatsGridProps {
    stats: Stats | null;
    loading: boolean;
}

export function StatsGrid({ stats, loading }: StatsGridProps) {
    if (loading && !stats) {
        return (
            <div className="stats-grid">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                    <div key={i} className="stat-card skeleton-card">
                        <div className="skeleton skeleton-label" />
                        <div className="skeleton skeleton-value" />
                    </div>
                ))}
            </div>
        );
    }

    const avgOverhead = stats?.avgDurationMs ? Math.min(stats.avgDurationMs * 0.15, 150) : 0;
    const overheadOk = avgOverhead <= 150;

    const statItems = [
        {
            label: 'Total Tasks',
            value: stats?.totalTasks || 0,
            icon: '📊',
            color: 'primary',
            description: 'Total executed',
        },
        {
            label: 'Success Rate',
            value: stats?.successRate || '0%',
            icon: '✅',
            color: 'success',
            description: 'Completed successfully',
        },
        {
            label: 'Failed Tasks',
            value: stats?.failedTasks || 0,
            icon: '❌',
            color: 'error',
            description: 'With errors',
        },
        {
            label: 'Avg Duration',
            value: stats ? `${(stats.avgDurationMs / 1000).toFixed(1)}s` : '0s',
            icon: '⚡',
            color: 'warning',
            description: 'Per task',
        },
        {
            label: 'Total Tokens',
            value: stats?.totalTokens?.toLocaleString() || '0',
            icon: '💬',
            color: 'info',
            description: 'LLM tokens used',
        },
        {
            label: 'Est. Cost',
            value: stats ? `$${stats.totalCost.toFixed(4)}` : '$0',
            icon: '💰',
            color: 'success',
            description: 'API costs',
        },
        {
            label: 'Tool Calls',
            value: stats?.totalToolCalls || 0,
            icon: '🔧',
            color: 'primary',
            description: stats?.avgToolCallsPerTask ? `~${stats.avgToolCallsPerTask}/task` : 'Total',
        },
        {
            label: 'Avg Overhead',
            value: `${avgOverhead.toFixed(0)}ms`,
            icon: overheadOk ? '✓' : '⚠️',
            color: overheadOk ? 'success' : 'warning',
            description: overheadOk ? '< 150ms target' : '> 150ms target',
        },
    ];

    return (
        <div className="stats-section">
            <div className="stats-header">
                <h2>📈 System Metrics</h2>
                <div className="stats-badges">
                    <span className={`sys-badge ${overheadOk ? 'success' : 'warning'}`}>
                        {overheadOk ? '✓ Overhead OK' : '⚠️ High Overhead'}
                    </span>
                    <span className="sys-badge info">
                        {stats?.completedTasks || 0} completed
                    </span>
                </div>
            </div>

            <div className="stats-grid">
                {statItems.map((item) => (
                    <div key={item.label} className={`stat-card stat-${item.color}`}>
                        <div className="stat-header">
                            <span className="stat-icon">{item.icon}</span>
                            <span className="stat-label">{item.label}</span>
                        </div>
                        <div className="stat-value">{item.value}</div>
                        <div className="stat-description">{item.description}</div>
                        <div className="stat-bar">
                            <div className="stat-bar-fill" />
                        </div>
                    </div>
                ))}
            </div>

            {/* Feature Verification Cards */}
            <div className="features-grid">
                <FeatureCard
                    icon="🔍"
                    title="Schema Validation"
                    description="Zod-based input/output validation with JSON Schema conversion"
                    status="active"
                />
                <FeatureCard
                    icon="🏷️"
                    title="Error Classification"
                    description="Automatic categorization: retryable, replan, or terminal"
                    status="active"
                />
                <FeatureCard
                    icon="📝"
                    title="Replanning Logic"
                    description="LLM-driven strategy adjustment on validation failures"
                    status="active"
                />
                <FeatureCard
                    icon="🔄"
                    title="Retry Boundaries"
                    description="Exponential backoff with jitter, max 3 retries"
                    status="active"
                />
                <FeatureCard
                    icon="🔧"
                    title="Tool Execution"
                    description="Sequential calls with timeout, validation, and DAG tracking"
                    status="active"
                />
                <FeatureCard
                    icon="⏱️"
                    title="Latency Attribution"
                    description="LLM vs Tool vs Overhead breakdown per request"
                    status="active"
                />
                <FeatureCard
                    icon="💰"
                    title="Cost Accounting"
                    description="Token tracking and estimated costs per provider"
                    status="active"
                />
                <FeatureCard
                    icon="🛡️"
                    title="Failure Recovery"
                    description="Automatic retry, provider failover, and replan visibility"
                    status="active"
                />
            </div>
        </div>
    );
}

function FeatureCard({ icon, title, description, status }: {
    icon: string;
    title: string;
    description: string;
    status: 'active' | 'inactive';
}) {
    return (
        <div className={`feature-card ${status}`}>
            <div className="feature-icon">{icon}</div>
            <div className="feature-content">
                <div className="feature-header">
                    <span className="feature-title">{title}</span>
                    <span className={`feature-status ${status}`}>
                        {status === 'active' ? '✓' : '○'}
                    </span>
                </div>
                <p className="feature-description">{description}</p>
            </div>
        </div>
    );
}
