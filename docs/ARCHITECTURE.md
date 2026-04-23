# Resilient - System Architecture

## Overview

Resilient is a production-grade backend agent system designed to handle complex, real-world tasks with automatic error detection, intelligent replanning, and comprehensive observability.

## Design Principles

1. **Statelessness**: All request state is externalized to Redis, enabling horizontal scaling
2. **Fail-Fast Validation**: Schema validation at every boundary
3. **Deterministic Retries**: No infinite loops, exponential backoff with jitter
4. **Full Observability**: Every decision point is logged and metriced
5. **Provider Agnostic**: Swap LLM providers without touching business logic

---

## High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              RESILIENT ARCHITECTURE                             │
├─────────────────────────────────────────────────────────────────────────────────┤
│                                                                                 │
│  ┌─────────────┐     ┌──────────────────────────────────────────────────────┐  │
│  │   Client    │────▶│                   API Gateway                        │  │
│  │  Dashboard  │     │  • Rate Limiting  • Auth  • Request Validation       │  │
│  └─────────────┘     └──────────────────────────────────────────────────────┘  │
│                                         │                                       │
│                                         ▼                                       │
│  ┌──────────────────────────────────────────────────────────────────────────┐  │
│  │                         AGENT ORCHESTRATOR                               │  │
│  │  • Task Queue  • Execution Planning  • State Machine  • Context Mgmt     │  │
│  └──────────────────────────────────────────────────────────────────────────┘  │
│         │                    │                    │                    │        │
│         ▼                    ▼                    ▼                    ▼        │
│  ┌────────────┐      ┌────────────┐      ┌────────────┐      ┌────────────┐    │
│  │   Tool     │      │   LLM      │      │  Schema    │      │  Retry     │    │
│  │  Registry  │      │  Gateway   │      │ Validator  │      │  Engine    │    │
│  └────────────┘      └────────────┘      └────────────┘      └────────────┘    │
│         │                    │                                                  │
│         ▼                    ▼                                                  │
│  ┌────────────┐      ┌────────────┐                                            │
│  │   Tools    │      │  Provider  │       ┌────────────────────────────────┐   │
│  │ (Parser,   │      │  Adapters  │       │      OBSERVABILITY LAYER       │   │
│  │  DB, API)  │      │ (GPT/Claude│       │  • Traces  • Metrics  • Logs   │   │
│  └────────────┘      │  /Gemini)  │       └────────────────────────────────┘   │
│                      └────────────┘                        │                    │
│                           │                                ▼                    │
│                           ▼                         ┌────────────┐              │
│                     ┌──────────┐                    │   Redis    │              │
│                     │  Redis   │                    │  (Metrics) │              │
│                     │ (Cache)  │                    └────────────┘              │
│                     └──────────┘                                                │
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

## Core Components

### 1. API Gateway Layer
- **Rate Limiting**: Token bucket algorithm, 1000 req/min per tenant
- **Request Validation**: Zod schemas validate all incoming payloads
- **Authentication**: JWT or API key validation
- **Request ID**: UUID assigned on entry, propagated through entire flow

### 2. Agent Orchestrator
The brain of the system. Manages:
- **Task Decomposition**: Breaks complex tasks into executable steps
- **State Machine**: Tracks execution state (PENDING → PLANNING → EXECUTING → VALIDATING → COMPLETED/FAILED)
- **Context Management**: Maintains conversation history and tool results
- **Resource Budgeting**: Enforces max retries, max tool calls, max latency

### 3. Tool Registry
- Dynamic tool registration and discovery
- Schema-based input/output validation per tool
- Tool capability matching for task planning
- Sandboxed execution with timeout enforcement

### 4. LLM Gateway
- Provider abstraction (OpenAI, Anthropic, Google, Groq)
- Automatic failover between providers
- Response streaming support
- Token counting and cost tracking

### 5. Schema Validator
- Zod-based runtime validation
- JSON Schema support for dynamic schemas
- Detailed error messages with path information
- Partial validation for streaming responses

### 6. Retry Engine
- Exponential backoff with jitter
- Error classification (retryable vs terminal)
- Circuit breaker pattern for external services
- Replan triggers based on error type

### 7. Observability Layer
- Structured logging with correlation IDs
- Prometheus-compatible metrics
- Distributed tracing with OpenTelemetry
- Real-time execution trace streaming

---

## Latency Budget

Target: **< 150ms** non-LLM overhead

| Layer              | Budget  | Description                          |
|--------------------|---------|--------------------------------------|
| API Gateway        | 5ms     | Validation, auth, rate limiting      |
| Orchestrator       | 10ms    | Planning, state management           |
| Tool Registry      | 5ms     | Tool lookup, input validation        |
| Tool Execution     | 50ms    | Average tool latency (excluding LLM) |
| Schema Validation  | 5ms     | Output validation                    |
| Retry Logic        | 5ms     | Decision making                      |
| Observability      | 10ms    | Logging, metrics emission            |
| Network/Serialize  | 10ms    | JSON parsing, response formatting    |
| **Total**          | **100ms** | Buffer for variance                |

---

## Error Classification & Recovery

### Error Types

| Error Type           | Retryable | Action                              |
|----------------------|-----------|-------------------------------------|
| VALIDATION_ERROR     | Yes       | Replan with error context           |
| TOOL_TIMEOUT         | Yes       | Retry with increased timeout        |
| TOOL_NOT_FOUND       | No        | Fail with suggestion                |
| LLM_RATE_LIMIT       | Yes       | Exponential backoff, provider swap  |
| LLM_CONTEXT_OVERFLOW | Yes       | Summarize context, retry            |
| SCHEMA_MISMATCH      | Yes       | Replan with schema reminder         |
| MAX_RETRIES_EXCEEDED | No        | Fail with partial results           |
| BUDGET_EXHAUSTED     | No        | Fail with cost breakdown            |

### Retry Strategy

```
attempt = 1
max_attempts = 3

while attempt <= max_attempts:
    result = execute_step()
    
    if result.success:
        return result
    
    if not is_retryable(result.error):
        return fail(result.error)
    
    if should_replan(result.error):
        new_plan = replan(context, result.error)
        execute(new_plan)
    else:
        delay = min(base_delay * (2 ** attempt) + random_jitter(), max_delay)
        wait(delay)
        attempt += 1

return fail("MAX_RETRIES_EXCEEDED")
```

---

## Data Flow

### Request Lifecycle

```
1. Client sends task request
   └─▶ API Gateway validates request
       └─▶ Orchestrator creates execution context
           └─▶ Planner decomposes task into steps
               └─▶ For each step:
                   ├─▶ Tool Registry resolves tool
                   ├─▶ LLM Gateway generates tool input
                   ├─▶ Tool executes with timeout
                   ├─▶ Schema Validator validates output
                   │   ├─▶ Valid: Continue to next step
                   │   └─▶ Invalid: Retry Engine decides action
                   └─▶ Metrics recorded at each stage
               └─▶ Final result assembled
           └─▶ Response returned with trace ID
```

---

## Scaling Considerations

### Horizontal Scaling
- All state in Redis (execution context, tool results)
- Stateless NestJS instances behind load balancer
- Connection pooling for Redis and external services

### Concurrency Target: 1000 concurrent requests
- Worker pool pattern for CPU-bound operations
- Async/await throughout, no blocking calls
- Redis connection pool: 50 connections per instance
- LLM provider connection pools: 20 per provider

### Resource Limits
- Max execution time: 60 seconds
- Max tool calls per request: 10
- Max retries per step: 3
- Max context tokens: 8192
- Max response tokens: 4096

---

## Security

1. **Input Sanitization**: All user input validated against schemas
2. **Tool Sandboxing**: Tools execute in isolated contexts
3. **Secret Management**: API keys in environment, never logged
4. **Rate Limiting**: Per-tenant and global limits
5. **Audit Logging**: All tool executions logged with sanitized payloads

---

## Monitoring & Alerting

### Key Metrics
- `agent_request_total` - Total requests by status
- `agent_request_duration_seconds` - Request latency histogram
- `agent_tool_calls_total` - Tool calls by tool name
- `agent_retries_total` - Retry count by error type
- `agent_llm_tokens_total` - Token usage by provider
- `agent_llm_cost_total` - Estimated cost by provider

### Alert Conditions
- Error rate > 5% over 5 minutes
- P99 latency > 500ms (excluding LLM)
- Retry rate > 20%
- Provider failover triggered
