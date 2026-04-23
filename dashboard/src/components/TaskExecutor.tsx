import { useState } from 'react';
import { executeTask, TaskResponse } from '../api';
import './TaskExecutor.css';

interface TaskExecutorProps {
    onComplete: (response: TaskResponse) => void;
}

export function TaskExecutor({ onComplete }: TaskExecutorProps) {
    const [task, setTask] = useState('');
    const [inputData, setInputData] = useState('');
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<TaskResponse | null>(null);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!task.trim()) return;

        setLoading(true);
        setError(null);
        setResult(null);

        try {
            let parsedInput;
            if (inputData.trim()) {
                try {
                    parsedInput = JSON.parse(inputData);
                } catch {
                    setError('Invalid JSON in input data');
                    setLoading(false);
                    return;
                }
            }

            const response = await executeTask({
                task: task.trim(),
                inputData: parsedInput,
            });

            setResult(response);
            onComplete(response);
        } catch (err: any) {
            setError(err.message || 'Failed to execute task');
        } finally {
            setLoading(false);
        }
    };

    const examples = [
        { label: 'Parse JSON', task: 'Parse this JSON and extract all email addresses', input: '{"users": [{"email": "john@example.com"}, {"email": "jane@test.com"}]}' },
        { label: 'Calculate Stats', task: 'Calculate the mean, median, and standard deviation of these numbers', input: '[15, 22, 8, 42, 33, 18, 27, 11]' },
        { label: 'Clean Text', task: 'Clean this messy HTML text and extract the main content', input: '"<div><p>Hello   World!</p><script>alert(1)</script></div>"' },
    ];

    return (
        <div className="task-executor">
            <div className="executor-header">
                <h2>Execute Task</h2>
                <p>Run a task through the agent and see it process in real-time</p>
            </div>

            <form onSubmit={handleSubmit} className="executor-form">
                <div className="form-group">
                    <label htmlFor="task">Task Description</label>
                    <textarea
                        id="task"
                        value={task}
                        onChange={(e) => setTask(e.target.value)}
                        placeholder="Describe what you want the agent to do..."
                        rows={3}
                    />
                </div>

                <div className="form-group">
                    <label htmlFor="input">Input Data (JSON, optional)</label>
                    <textarea
                        id="input"
                        value={inputData}
                        onChange={(e) => setInputData(e.target.value)}
                        placeholder='{"key": "value"}'
                        rows={4}
                        className="mono"
                    />
                </div>

                <div className="examples">
                    <span className="examples-label">Examples:</span>
                    {examples.map((ex) => (
                        <button
                            key={ex.label}
                            type="button"
                            className="example-btn"
                            onClick={() => {
                                setTask(ex.task);
                                setInputData(ex.input);
                            }}
                        >
                            {ex.label}
                        </button>
                    ))}
                </div>

                <button type="submit" className="btn-primary submit-btn" disabled={loading || !task.trim()}>
                    {loading ? (
                        <>
                            <span className="spinner" /> Executing...
                        </>
                    ) : (
                        '⚡ Execute Task'
                    )}
                </button>
            </form>

            {error && (
                <div className="result-error">
                    <span className="error-icon">❌</span>
                    <span>{error}</span>
                </div>
            )}

            {result && (
                <div className={`result-card ${result.status}`}>
                    <div className="result-header">
                        <span className={`result-status ${result.status}`}>
                            {result.status === 'completed' ? '✓ Completed' : '✗ Failed'}
                        </span>
                        <span className="result-id">{result.taskId}</span>
                    </div>

                    <div className="result-metrics">
                        <span>⏱️ {(result.metrics.totalDurationMs / 1000).toFixed(2)}s</span>
                        <span>🔧 {result.metrics.toolCallCount} tools</span>
                        <span>💬 {result.metrics.totalTokens} tokens</span>
                        <span>💰 ${result.metrics.estimatedCost.toFixed(4)}</span>
                    </div>

                    {result.status === 'completed' && result.result !== undefined && (
                        <div className="result-content">
                            <h4>Result</h4>
                            <pre>{typeof result.result === 'string' ? result.result : JSON.stringify(result.result, null, 2)}</pre>
                        </div>
                    )}

                    {result.status === 'failed' && result.error && (
                        <div className="result-error-details">
                            <h4>Error: {result.error.type}</h4>
                            <p>{result.error.message}</p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
