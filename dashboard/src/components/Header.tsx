import './Header.css';

type Tab = 'dashboard' | 'execute' | 'traces';

interface HeaderProps {
    activeTab: Tab;
    onTabChange: (tab: Tab) => void;
    onRefresh: () => void;
}

export function Header({ activeTab, onTabChange, onRefresh }: HeaderProps) {
    return (
        <header className="header">
            <div className="header-content">
                <div className="logo">
                    <span className="logo-icon">🔄</span>
                    <span className="logo-text">Nexus</span>
                    <span className="logo-badge">Agent</span>
                </div>

                <nav className="nav-tabs">
                    <button
                        className={`nav-tab ${activeTab === 'dashboard' ? 'active' : ''}`}
                        onClick={() => onTabChange('dashboard')}
                    >
                        <span className="nav-icon">📊</span>
                        Dashboard
                    </button>
                    <button
                        className={`nav-tab ${activeTab === 'execute' ? 'active' : ''}`}
                        onClick={() => onTabChange('execute')}
                    >
                        <span className="nav-icon">⚡</span>
                        Execute
                    </button>
                    <button
                        className={`nav-tab ${activeTab === 'traces' ? 'active' : ''}`}
                        onClick={() => onTabChange('traces')}
                    >
                        <span className="nav-icon">📋</span>
                        Traces
                    </button>
                </nav>

                <div className="header-actions">
                    <button className="refresh-btn" onClick={onRefresh} title="Refresh data">
                        🔄
                    </button>
                    <div className="status-indicator">
                        <span className="status-dot"></span>
                        <span>Connected</span>
                    </div>
                </div>
            </div>
        </header>
    );
}
