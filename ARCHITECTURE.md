# Architecture Documentation

Detailed technical architecture of the CF AI Collaborative Debugger.

---

## System Architecture Diagram

```
┌────────────────────────────────────────────────────────────────────────────┐
│                              CLIENT LAYER                                   │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │                      Web Browser / Test Client                        │  │
│  │  ┌────────────────┐  ┌────────────────┐  ┌────────────────┐         │  │
│  │  │  Code Editor   │  │  Chat Window   │  │ Analysis View  │         │  │
│  │  │   (Monaco)     │  │   (Real-time)  │  │  (AI Results)  │         │  │
│  │  └────────────────┘  └────────────────┘  └────────────────┘         │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬─────────────────────────────────────────────┘
                               │
                               │ HTTP/WebSocket (wss://)
                               │
┌──────────────────────────────▼─────────────────────────────────────────────┐
│                       CLOUDFLARE EDGE NETWORK                               │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │                     Cloudflare Worker                                 │  │
│  │                      (src/index.ts)                                   │  │
│  │                                                                       │  │
│  │  ┌─────────────────────────────────────────────────────────────┐    │  │
│  │  │  Request Router                                              │    │  │
│  │  │  • GET  /health           → Health check                     │    │  │
│  │  │  • POST /api/session/create → Create session                 │    │  │
│  │  │  • GET  /api/session/{id} → Get session info                │    │  │
│  │  │  • WS   /api/session/{id}/ws → WebSocket upgrade            │    │  │
│  │  └─────────────────────────────────────────────────────────────┘    │  │
│  │                                                                       │  │
│  │  ┌─────────────────────────────────────────────────────────────┐    │  │
│  │  │  CORS Handler                                                │    │  │
│  │  │  • Access-Control-Allow-Origin                               │    │  │
│  │  │  • Access-Control-Allow-Methods                              │    │  │
│  │  └─────────────────────────────────────────────────────────────┘    │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬─────────────────────────────────────────────┘
                               │
                               │ Durable Object Namespace Binding
                               │
┌──────────────────────────────▼─────────────────────────────────────────────┐
│                         DURABLE OBJECT INSTANCE                             │
│                    (Per-Session Isolated State)                             │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │              DebuggingSession (Durable Object)                        │  │
│  │              src/durable-objects/DebuggingSession.ts                  │  │
│  │                                                                       │  │
│  │  ┌───────────────────────────────────────────────────────────┐      │  │
│  │  │  In-Memory State                                           │      │  │
│  │  │  • Map<clientId, Client> - Connected WebSocket clients     │      │  │
│  │  │  • sessionId - Unique session identifier                   │      │  │
│  │  │  • AIService instance                                      │      │  │
│  │  │  • DatabaseService instance                                │      │  │
│  │  └───────────────────────────────────────────────────────────┘      │  │
│  │                                                                       │  │
│  │  ┌───────────────────────────────────────────────────────────┐      │  │
│  │  │  WebSocket Manager                                         │      │  │
│  │  │  • handleWebSocket() - Accept connections                  │      │  │
│  │  │  • handleWebSocketMessage() - Route messages               │      │  │
│  │  │  • broadcast() - Send to all clients                       │      │  │
│  │  │  • handleClientDisconnect() - Cleanup                      │      │  │
│  │  └───────────────────────────────────────────────────────────┘      │  │
│  │                                                                       │  │
│  │  ┌───────────────────────────────────────────────────────────┐      │  │
│  │  │  Message Handlers                                          │      │  │
│  │  │  • handleJoin() - New client joins                         │      │  │
│  │  │  • handleChat() - Chat message                             │      │  │
│  │  │  • handleCode() - Code snippet shared                      │      │  │
│  │  │  • handleAnalysisRequest() - Trigger AI                    │      │  │
│  │  └───────────────────────────────────────────────────────────┘      │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└──────────────┬──────────────────────────────────┬────────────────────── ───┘
               │                                  │
               │ SQLite Binding                   │ AI Binding
               │                                  │
┌──────────────▼──────────────┐      ┌───────────▼──────────────────────────┐
│   SQLite Storage (DO)       │      │      Cloudflare Workers AI           │
│   src/utils/DatabaseService │      │      src/ai/AIService.ts             │
│                             │      │                                      │
│  ┌─────────────────────┐   │      │  ┌────────────────────────────────┐ │
│  │  Tables:            │   │      │  │  Model: Llama 3.3 70B          │ │
│  │  • sessions         │   │      │  │  @cf/meta/llama-3.3-70b-       │ │
│  │  • clients          │   │      │  │  instruct-fp8-fast             │ │
│  │  • messages         │   │      │  └────────────────────────────────┘ │
│  │  • code_snippets    │   │      │                                      │
│  │  • analyses         │   │      │  ┌────────────────────────────────┐ │
│  └─────────────────────┘   │      │  │  AI Pipeline:                  │ │
│                             │      │  │  1. classifyIssue()            │ │
│  ┌─────────────────────┐   │      │  │  2. generateStepByStepFix()    │ │
│  │  Indexes:           │   │      │  │  3. generateExplanation()      │ │
│  │  • session lookups  │   │      │  │  4. generateExecutionTrace()   │ │
│  │  • timestamp sorts  │   │      │  └────────────────────────────────┘ │
│  └─────────────────────┘   │      │                                      │
└─────────────────────────────┘      └──────────────────────────────────────┘
```

---

## Component Interaction Flow

### 1. Session Creation Flow

```
Client                Worker              Durable Object        Database
  │                      │                      │                   │
  │──POST /session/create→│                     │                   │
  │                      │                      │                   │
  │                      │──Generate UUID──────►│                   │
  │                      │                      │                   │
  │                      │──Get DO Stub────────►│                   │
  │                      │                      │                   │
  │                      │──POST /init─────────►│                   │
  │                      │                      │                   │
  │                      │                      │──initTables()────►│
  │                      │                      │                   │
  │                      │                      │──createSession()─►│
  │                      │                      │                   │
  │                      │◄────200 OK───────────│                   │
  │                      │                      │                   │
  │◄───{sessionId, wsUrl}│                      │                   │
  │                      │                      │                   │
```

### 2. WebSocket Connection Flow

```
Client                Worker              Durable Object        Database
  │                      │                      │                   │
  │──WS Upgrade─────────►│                      │                   │
  │                      │                      │                   │
  │                      │──Forward WS─────────►│                   │
  │                      │                      │                   │
  │                      │                      │──acceptWebSocket()│
  │                      │                      │                   │
  │◄─────WS Connected────┼──────────────────────┤                   │
  │                      │                      │                   │
  │──{type:"join"}──────────────────────────────►│                   │
  │                      │                      │                   │
  │                      │                      │──addClient()─────►│
  │                      │                      │                   │
  │                      │                      │──broadcast()      │
  │◄────{type:"system"}──┼──────────────────────┤                   │
  │                      │                      │                   │
```

### 3. Code Analysis Flow

```
Client                Durable Object       AIService          Database
  │                      │                      │                   │
  │──{type:"code"}──────►│                      │                   │
  │                      │                      │                   │
  │                      │──addCodeSnippet()───────────────────────►│
  │                      │                      │                   │
  │                      │──broadcast()         │                   │
  │◄───{type:"code"}─────┤                      │                   │
  │                      │                      │                   │
  │                      │──analyzeCode()──────►│                   │
  │                      │                      │                   │
  │                      │                      │──classifyIssue()  │
  │                      │                      │  (Llama 3.3)      │
  │                      │                      │                   │
  │                      │                      │──generateFix()    │
  │                      │                      │  (Llama 3.3)      │
  │                      │                      │                   │
  │                      │                      │──generateExplain()│
  │                      │                      │  (Llama 3.3)      │
  │                      │                      │                   │
  │                      │◄────AIAnalysisResult─┤                   │
  │                      │                      │                   │
  │                      │──addAnalysis()──────────────────────────►│
  │                      │                      │                   │
  │                      │──broadcast()         │                   │
  │◄─{type:"analysis"}───┤                      │                   │
  │                      │                      │                   │
  │◄───{type:"chat"}─────┤ (AI explanation)     │                   │
  │                      │                      │                   │
```

---

## Data Flow Architecture

### Message Broadcasting Pattern

```
┌─────────────────────────────────────────────────────────────┐
│                    Durable Object                           │
│                                                             │
│  clients: Map<string, Client>                               │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐       │
│  │Client 1 │  │Client 2 │  │Client 3 │  │Client N │       │
│  │ WS conn │  │ WS conn │  │ WS conn │  │ WS conn │       │
│  └────┬────┘  └────┬────┘  └────┬────┘  └────┬────┘       │
│       │            │            │            │             │
│       │◄───────────┼────────────┼────────────┤             │
│       │            │            │            │             │
│       │      broadcast(message) │            │             │
│       │            │            │            │             │
│       ├───────────►│───────────►│───────────►│             │
│       │            │            │            │             │
└───────┼────────────┼────────────┼────────────┼─────────────┘
        │            │            │            │
        ▼            ▼            ▼            ▼
     Browser      Browser      Browser      Browser
```

### State Persistence Pattern

```
┌──────────────────────────────────────────────────────────┐
│              Durable Object (In-Memory)                  │
│                                                          │
│  Event occurs                                            │
│  (chat, code, analysis)                                  │
│       │                                                  │
│       ├───────────────┐                                  │
│       │               │                                  │
│       ▼               ▼                                  │
│  Store in DB    Broadcast to                            │
│  (persistent)   connected clients                        │
│       │         (ephemeral)                              │
│       │               │                                  │
│       ▼               ▼                                  │
│  ┌─────────┐    ┌──────────┐                           │
│  │ SQLite  │    │WebSocket │                           │
│  │Database │    │ Clients  │                           │
│  └─────────┘    └──────────┘                           │
│       │               │                                  │
└───────┼───────────────┼──────────────────────────────────┘
        │               │
        │               │
        ▼               ▼
  Survives DO      Lost on
  restart          disconnect
```

---

## AI Processing Pipeline

```
┌────────────────────────────────────────────────────────────┐
│                    AIService Pipeline                       │
│                                                             │
│  Input: CodeSnippet                                         │
│     │                                                       │
│     ├──────────────────────────────────────────────┐       │
│     │                                               │       │
│     ▼                                               │       │
│  ┌──────────────────────────────────────────┐      │       │
│  │  Step 1: Issue Classification            │      │       │
│  │  • Categorize (syntax/runtime/logic...)  │      │       │
│  │  • Assess severity (low/medium/high...)  │      │       │
│  │  • Confidence score (0-1)                │      │       │
│  │  • Initial fix suggestions               │      │       │
│  │                                          │      │       │
│  │  Prompt → Llama 3.3 → Parse JSON         │      │       │
│  └──────────────────────────────────────────┘      │       │
│     │                                               │       │
│     ▼                                               │       │
│  ┌──────────────────────────────────────────┐      │       │
│  │  Step 2: Step-by-Step Fix Generation    │      │       │
│  │  • Actionable instructions               │      │       │
│  │  • Ordered logically                     │      │       │
│  │  • Easy to follow                        │      │       │
│  │                                          │      │       │
│  │  Prompt → Llama 3.3 → Parse JSON Array   │      │       │
│  └──────────────────────────────────────────┘      │       │
│     │                                               │       │
│     ▼                                               │       │
│  ┌──────────────────────────────────────────┐      │       │
│  │  Step 3: Explanation Generation          │      │       │
│  │  • Clear, educational explanation        │      │       │
│  │  • Explains WHY issue occurs             │      │       │
│  │  • References code directly              │      │       │
│  │                                          │      │       │
│  │  Prompt → Llama 3.3 → Plain Text         │      │       │
│  └──────────────────────────────────────────┘      │       │
│     │                                               │       │
│     ▼                                               │       │
│  ┌──────────────────────────────────────────┐      │       │
│  │  Step 4: Execution Trace (conditional)   │      │       │
│  │  • Only for runtime/logic errors         │      │       │
│  │  • Line-by-line execution flow           │      │       │
│  │  • Shows where error occurs              │      │       │
│  │                                          │      │       │
│  │  Prompt → Llama 3.3 → Plain Text         │      │       │
│  └──────────────────────────────────────────┘      │       │
│     │                                               │       │
│     └───────────────────────────────────────────────┘       │
│     │                                                       │
│     ▼                                                       │
│  Output: AIAnalysisResult                                  │
│  {                                                         │
│    classification: IssueClassification,                    │
│    stepByStepFix: string[],                                │
│    explanation: string,                                    │
│    executionTrace?: string                                 │
│  }                                                         │
└────────────────────────────────────────────────────────────┘
```

---

## Database Schema & Relationships

```
┌─────────────────────────┐
│      sessions           │
│─────────────────────────│
│ PK session_id  (TEXT)   │
│    created_at  (INT)    │
│    last_activity (INT)  │
└────────────┬────────────┘
             │
             │ 1:N
             │
┌────────────▼────────────┐       ┌──────────────────────────┐
│      clients            │       │      messages            │
│─────────────────────────│       │──────────────────────────│
│ PK client_id   (TEXT)   │       │ PK message_id   (TEXT)   │
│ FK session_id  (TEXT)   │◄──────│ FK session_id   (TEXT)   │
│    client_name (TEXT)   │  1:N  │ FK client_id    (TEXT)   │
│    joined_at   (INT)    │       │    client_name  (TEXT)   │
└─────────────────────────┘       │    message      (TEXT)   │
                                  │    timestamp    (INT)    │
                                  │    type         (TEXT)   │
                                  └──────────────────────────┘

┌──────────────────────────────┐
│      code_snippets           │
│──────────────────────────────│
│ PK snippet_id    (TEXT)      │
│ FK session_id    (TEXT) ─────┼─┐
│ FK client_id     (TEXT)      │ │
│    language      (TEXT)      │ │
│    code          (TEXT)      │ │
│    file_name     (TEXT?)     │ │
│    line_start    (INT?)      │ │
│    line_end      (INT?)      │ │
│    timestamp     (INT)       │ │
└────────────┬─────────────────┘ │
             │                   │
             │ 1:N               │ 1:N
             │                   │
┌────────────▼──────────────────┐│
│      analyses                 ││
│───────────────────────────────││
│ PK analysis_id      (TEXT)    ││
│ FK session_id       (TEXT) ───┘│
│ FK snippet_id       (TEXT)     │
│    classification   (JSON)     │
│    step_by_step_fix (JSON)     │
│    execution_trace  (TEXT?)    │
│    explanation      (TEXT)     │
│    timestamp        (INT)      │
└────────────────────────────────┘
```

---

## Type System Architecture

### Core Type Hierarchy

```
Env (Worker bindings)
 ├─ DEBUGGING_SESSION: DurableObjectNamespace
 └─ AI: Ai

SessionMetadata
 ├─ sessionId: string
 ├─ createdAt: number
 ├─ lastActivity: number
 ├─ clientCount: number
 └─ issueClassification?: IssueClassification

Client
 ├─ id: string
 ├─ name: string
 ├─ joinedAt: number
 └─ webSocket: WebSocket

WebSocketMessage
 ├─ type: 'join' | 'chat' | 'code' | 'analysis' | 'error' | 'system'
 ├─ payload: unknown
 └─ timestamp: number

IssueClassification
 ├─ category: 'syntax' | 'runtime' | 'logic' | 'performance' | 'security' | 'other'
 ├─ severity: 'low' | 'medium' | 'high' | 'critical'
 ├─ confidence: number
 ├─ description: string
 ├─ suggestedFixes: string[]
 └─ timestamp: number

AIAnalysis
 ├─ id: string
 ├─ sessionId: string
 ├─ codeSnippetId: string
 ├─ classification: IssueClassification
 ├─ stepByStepFix: string[]
 ├─ executionTrace?: string
 ├─ explanation: string
 └─ timestamp: number
```

---

## Error Handling Strategy

### Layered Error Handling

```
┌────────────────────────────────────────────────────────┐
│  Layer 1: Worker (src/index.ts)                        │
│  • Catches all unhandled errors                        │
│  • Returns 500 with error message                      │
│  • Logs to console.error                               │
└────────────────────┬───────────────────────────────────┘
                     │
┌────────────────────▼───────────────────────────────────┐
│  Layer 2: Durable Object (DebuggingSession.ts)         │
│  • try-catch around WebSocket message handlers         │
│  • Sends error messages to client                      │
│  • Graceful handling of client disconnects             │
└────────────────────┬───────────────────────────────────┘
                     │
┌────────────────────▼───────────────────────────────────┐
│  Layer 3: AIService (AIService.ts)                     │
│  • try-catch around AI calls                           │
│  • Fallback values for parse failures                  │
│  • Default classifications on errors                   │
└────────────────────┬───────────────────────────────────┘
                     │
┌────────────────────▼───────────────────────────────────┐
│  Layer 4: DatabaseService (DatabaseService.ts)         │
│  • SQLite error handling                               │
│  • Transaction rollbacks on failure                    │
│  • Null checks on queries                              │
└────────────────────────────────────────────────────────┘
```

---

## Security Architecture

### Security Layers

```
┌──────────────────────────────────────────────────────────┐
│  1. CORS Protection                                      │
│  • Configured allowed origins                            │
│  • Preflight request handling                            │
│  • Restricted methods                                    │
└──────────────────────────────────────────────────────────┘
                     │
┌──────────────────────▼──────────────────────────────────┐
│  2. Input Validation                                     │
│  • WebSocket message schema validation                   │
│  • Code snippet size limits                              │
│  • String sanitization                                   │
└──────────────────────────────────────────────────────────┘
                     │
┌──────────────────────▼──────────────────────────────────┐
│  3. Code Isolation                                       │
│  • User code NEVER executed                              │
│  • Only analyzed by AI                                   │
│  • Sandboxed Durable Objects                             │
└──────────────────────────────────────────────────────────┘
                     │
┌──────────────────────▼──────────────────────────────────┐
│  4. Session Isolation                                    │
│  • Each session = separate Durable Object                │
│  • No cross-session data access                          │
│  • Unique session IDs (UUID)                             │
└──────────────────────────────────────────────────────────┘
                     │
┌──────────────────────▼──────────────────────────────────┐
│  5. Rate Limiting (Future)                               │
│  • AI request limits per session                         │
│  • WebSocket message rate limits                         │
│  • API endpoint throttling                               │
└──────────────────────────────────────────────────────────┘
```

---

## Scalability Architecture

### Horizontal Scaling Pattern

```
Multiple Sessions (Infinite Scale)

Session 1                Session 2                Session N
┌─────────────┐         ┌─────────────┐         ┌─────────────┐
│ DO Instance │         │ DO Instance │   ...   │ DO Instance │
│   Isolated  │         │   Isolated  │         │   Isolated  │
│             │         │             │         │             │
│  Clients: 5 │         │  Clients: 3 │         │  Clients: 8 │
│  SQLite DB  │         │  SQLite DB  │         │  SQLite DB  │
└─────────────┘         └─────────────┘         └─────────────┘
      │                       │                       │
      └───────────────────────┴───────────────────────┘
                              │
                    Cloudflare Worker
                     (Stateless Router)
```

Each Durable Object:
- Handles 1 session
- Isolated state
- 128MB storage limit
- Scales automatically

---

## Performance Characteristics

### Latency Breakdown

```
Client Request → Response
│
├─ Worker Routing: ~5-10ms
│
├─ Durable Object Access: ~10-20ms
│  ├─ Cold start (first request): +200-500ms
│  └─ Warm (subsequent): ~10-20ms
│
├─ Database Query (SQLite): ~1-5ms
│  ├─ Indexed lookup: ~1-2ms
│  └─ Full scan: ~3-5ms
│
└─ AI Analysis (Llama 3.3): ~2000-5000ms
   ├─ Classification: ~1500-2000ms
   ├─ Fix generation: ~1000-1500ms
   ├─ Explanation: ~800-1200ms
   └─ Execution trace: ~500-1000ms

Total WebSocket message: ~15-35ms (non-AI)
Total AI analysis: ~2-5 seconds
```

---

## Deployment Architecture

### Development Environment

```
┌────────────────────────────────────┐
│  Local Machine                     │
│  ┌──────────────────────────────┐ │
│  │  Wrangler Dev Server         │ │
│  │  • Miniflare (local runtime) │ │
│  │  • Local Durable Objects     │ │
│  │  • Mock Workers AI           │ │
│  │  Port: 8787                  │ │
│  └──────────────────────────────┘ │
└────────────────────────────────────┘
```

### Production Environment

```
┌──────────────────────────────────────────────────────────┐
│            Cloudflare Global Network                     │
│  ┌────────────────────────────────────────────────────┐ │
│  │  Edge Locations (300+ cities worldwide)            │ │
│  │  ┌──────────────┐  ┌──────────────┐               │ │
│  │  │ Worker       │  │ Worker       │   [Multiple]  │ │
│  │  │ (Singapore)  │  │ (London)     │               │ │
│  │  └──────────────┘  └──────────────┘               │ │
│  └────────────────────────────────────────────────────┘ │
│                                                          │
│  ┌────────────────────────────────────────────────────┐ │
│  │  Durable Objects (Regional)                        │ │
│  │  • Automatically routed to nearest region          │ │
│  │  • Session affinity maintained                     │ │
│  └────────────────────────────────────────────────────┘ │
│                                                          │
│  ┌────────────────────────────────────────────────────┐ │
│  │  Workers AI (Centralized)                          │ │
│  │  • Llama 3.3 70B                                   │ │
│  │  • Global inference endpoints                      │ │
│  └────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────┘
```

---

## Technology Stack Details

### Runtime Layer
- **Platform**: Cloudflare Workers (V8 Isolates)
- **Execution**: Event-driven, non-blocking
- **Concurrency**: Massive parallel execution
- **Cold Start**: ~200-500ms (Durable Objects)

### State Layer
- **Durable Objects**: Per-session isolated instances
- **Storage**: SQLite (transactional, ACID)
- **Persistence**: Automatic, durable across restarts
- **Capacity**: 128MB per Durable Object

### AI Layer
- **Model**: Llama 3.3 70B Instruct (FP8 Fast)
- **Quantization**: FP8 for reduced latency
- **Context**: 8,192 tokens
- **Response**: 500-800 tokens per prompt

### Communication Layer
- **Protocol**: WebSocket (RFC 6455)
- **Encoding**: JSON
- **Compression**: Optional (gzip)
- **Heartbeat**: Client-side ping

---

## Future Architecture Enhancements

### Phase 1: Authentication
```
Add JWT layer between Worker and Durable Object
Validate tokens before WebSocket upgrade
```

### Phase 2: Multi-Region
```
Region-aware session routing
Cross-region session migration
```

### Phase 3: Analytics
```
Add analytics Durable Object
Track usage metrics
Performance monitoring
```

### Phase 4: Caching
```
Cache AI responses for common patterns
Edge caching for static assets
```

---

Last Updated: 2025-01-15
Version: 1.0.0
