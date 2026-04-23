# ⚡ Nexus

Production-grade backend AI agent with self-healing capabilities and intelligent multi-key routing.

Built by **Shikhar Singh**.

## What It Is

Nexus is a NestJS-powered autonomous AI agent that executes complex tasks by orchestrating LLM calls and tool executions. It's designed for **production reliability** with automatic failure recovery, intelligent replanning, and multi-key load balancing.

## What It Does

- **Executes Complex Tasks**: Breaks down user requests into actionable steps using LLM reasoning
- **Calls Tools Dynamically**: Invokes registered tools (HTTP requests, data parsing, text processing, etc.)
- **Validates Everything**: Schema validation on tool inputs/outputs and final responses
- **Self-Heals on Failures**: Automatically retries, replans, or fails over to alternative providers
- **Balances Load Across Keys**: Routes requests across multiple API keys with intelligent scoring

## Architecture Highlights

```
┌─────────────────────────────────────────────────────────────────┐
│                        Agent Orchestrator                        │
│  ┌─────────────┐   ┌─────────────┐   ┌─────────────────────────┐│
│  │   Planner   │──▶│  Executor   │──▶│   Validation Service    ││
│  └─────────────┘   └──────┬──────┘   └─────────────────────────┘│
│                           │                                      │
│         ┌─────────────────┼─────────────────┐                   │
│         ▼                 ▼                 ▼                   │
│  ┌─────────────┐   ┌─────────────┐   ┌─────────────┐           │
│  │ LLM Router  │   │Tool Registry│   │Retry Engine │           │
│  └──────┬──────┘   └─────────────┘   └─────────────┘           │
│         │                                                        │
│  ┌──────┴──────────────────────────────┐                        │
│  │        Multi-Key Provider Pool       │                        │
│  │  ┌────────┐  ┌────────┐  ┌────────┐ │                        │
│  │  │ Key 1  │  │ Key 2  │  │ Key 3  │ │                        │
│  │  │ (0.4)  │  │ (0.3)  │  │ (0.3)  │ │                        │
│  │  └────────┘  └────────┘  └────────┘ │                        │
│  └─────────────────────────────────────┘                        │
└─────────────────────────────────────────────────────────────────┘
```

**Key Components:**
- **LLM Router**: Decision-based routing across multiple API keys with rate-limit awareness
- **Tool Registry**: Dynamic tool registration with Zod schema validation
- **Retry Engine**: Exponential backoff with intelligent error classification
- **Replanning**: LLM-powered strategy adjustment on failures
- **Observability**: Prometheus metrics, execution traces, structured logging

## How It Works

1. **Task Received**: User submits a task via `POST /agent/execute`

2. **Planning Phase**: LLM analyzes the task and creates an execution plan

3. **Execution Loop**:
   - LLM decides which tools to call
   - Tools execute with timeout protection
   - Results are validated against schemas
   - LLM processes results and decides next action

4. **Failure Handling**:
   - **Rate Limit (429)**: Key enters cooldown, request reroutes to next available key
   - **Validation Error**: Agent replans with error context
   - **Tool Timeout**: Retries with exponential backoff
   - **Quota Exceeded**: Fails over to alternative provider key

5. **Completion**: Final result returned with full execution trace and metrics

## How to Run Locally

### Prerequisites
- Node.js 18+
- Redis (via Homebrew: `brew install redis && brew services start redis`)
- Groq API key(s) from https://console.groq.com

### 1. Install

```bash
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
# Add your Groq API key(s) in .env
```

### 3. Start Redis

```bash
brew services start redis
```

### 4. Run the Server

```bash
npm run start:dev
```

Server runs on `http://localhost:3000`

### 5. Execute a Task

```bash
curl -X POST http://localhost:3000/agent/execute \
  -H "Content-Type: application/json" \
  -d '{"task": "Calculate 25 * 4 and tell me the result"}'
```

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/agent/execute` | POST | Execute a task |
| `/agent/traces` | GET | List execution traces |
| `/agent/traces/:id` | GET | Get trace details |
| `/agent/tools` | GET | List available tools |
| `/agent/providers` | GET | View provider key status |
| `/agent/reroutes` | GET | View recent reroutes |
| `/agent/stats` | GET | Aggregated statistics |
| `/health` | GET | Health check |

## License

MIT

---

Built by Shikhar Singh.
