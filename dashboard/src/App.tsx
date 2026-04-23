import { useState, useEffect, useCallback } from 'react';
import { Header } from './components/Header';
import { StatsGrid } from './components/StatsGrid';
import { TraceList } from './components/TraceList';
import { TraceDetail } from './components/TraceDetail';
import { TaskExecutor } from './components/TaskExecutor';
import { fetchTraces, fetchStats, Trace, Stats } from './api';
import './App.css';

type Tab = 'dashboard' | 'execute' | 'traces';

function App() {
    const [activeTab, setActiveTab] = useState<Tab>('dashboard');
    const [traces, setTraces] = useState<Trace[]>([]);
    const [stats, setStats] = useState<Stats | null>(null);
    const [selectedTrace, setSelectedTrace] = useState<Trace | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const loadData = useCallback(async () => {
        try {
            setLoading(true);
            setError(null);
            const [tracesData, statsData] = await Promise.all([
                fetchTraces(50),
                fetchStats(),
            ]);
            setTraces(tracesData);
            setStats(statsData);
        } catch (err: any) {
            setError(err.message || 'Failed to load data');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadData();
        const interval = setInterval(loadData, 10000); // Refresh every 10s
        return () => clearInterval(interval);
    }, [loadData]);

    const handleTaskComplete = useCallback(() => {
        loadData();
        setActiveTab('traces');
    }, [loadData]);

    return (
        <div className="app">
            <Header activeTab={activeTab} onTabChange={setActiveTab} onRefresh={loadData} />

            <main className="main-content">
                {error && (
                    <div className="error-banner">
                        <span>⚠️ {error}</span>
                        <button onClick={loadData}>Retry</button>
                    </div>
                )}

                {activeTab === 'dashboard' && (
                    <div className="dashboard animate-fade-in">
                        <StatsGrid stats={stats} loading={loading} />

                        <section className="section">
                            <div className="section-header">
                                <h2>Recent Executions</h2>
                                <button className="btn-secondary" onClick={() => setActiveTab('traces')}>
                                    View All →
                                </button>
                            </div>
                            <TraceList
                                traces={traces.slice(0, 5)}
                                onSelect={setSelectedTrace}
                                loading={loading}
                            />
                        </section>
                    </div>
                )}

                {activeTab === 'execute' && (
                    <div className="execute-view animate-fade-in">
                        <TaskExecutor onComplete={handleTaskComplete} />
                    </div>
                )}

                {activeTab === 'traces' && (
                    <div className="traces-view animate-fade-in">
                        <div className="traces-layout">
                            <div className="traces-list-panel">
                                <h2>Execution Traces</h2>
                                <TraceList
                                    traces={traces}
                                    onSelect={setSelectedTrace}
                                    selectedId={selectedTrace?.taskId}
                                    loading={loading}
                                />
                            </div>
                            <div className="trace-detail-panel">
                                {selectedTrace ? (
                                    <TraceDetail trace={selectedTrace} />
                                ) : (
                                    <div className="empty-state">
                                        <div className="empty-icon">📋</div>
                                        <p>Select a trace to view details</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}

export default App;
