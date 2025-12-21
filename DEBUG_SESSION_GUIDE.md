# DebugSession Durable Object Guide

Complete guide for using the `DebugSession` Durable Object - a collaborative debugging session coordinator.

---

## Overview

The `DebugSession` Durable Object (defined in [src/session.ts](src/session.ts)) is the **core component** for collaborative debugging sessions. It provides:

- **WebSocket Hibernation** for efficient multi-client connections
- **SQLite Persistence** for conversation history and execution logs
- **Three AI Agents** (Router, Executor, Analyzer) using Llama 3.3 70B
- **Real-time Broadcasting** to all connected developers
- **Graceful Error Handling** with fallback mechanisms

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│              DebugSession (Durable Object)              │
│                                                         │
│  ┌─────────────────────────────────────────────────┐  │
│  │  WebSocket Clients (Set<WebSocket>)             │  │
│  │  • Developer 1                                   │  │
│  │  • Developer 2                                   │  │
│  │  • Developer N                                   │  │
│  └─────────────────────────────────────────────────┘  │
│                                                         │
│  ┌─────────────────────────────────────────────────┐  │
│  │  SQLite Database                                │  │
│  │  • conversations (chat history)                 │  │
│  │  • execution_logs (code runs)                   │  │
│  │  • session_metadata (key-value)                 │  │
│  └─────────────────────────────────────────────────┘  │
│                                                         │
│  ┌─────────────────────────────────────────────────┐  │
│  │  AI Agents (Llama 3.3 70B)                      │  │
│  │  • Router: Classify issue type                  │  │
│  │  • Executor: Generate solutions                 │  │
│  │  • Analyzer: Performance/security/patterns      │  │
│  └─────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
```

---

## Database Schema

### Table: conversations

Stores all chat messages, AI responses, and system events.

```sql
CREATE TABLE conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  speaker TEXT NOT NULL,              -- Username or AI agent name
  message TEXT NOT NULL,              -- The message content
  timestamp INTEGER NOT NULL,         -- Unix timestamp
  type TEXT NOT NULL,                 -- Message type (see below)
  code_snapshot TEXT                  -- Optional code at that moment
);

-- Index for fast chronological queries
CREATE INDEX idx_conversations_timestamp ON conversations(timestamp DESC);
```

**Message Types**:
- `user_message` - Developer chat message
- `code_update` - Code was updated
- `classification` - AI Router classification result
- `solution` - AI Executor solution
- `analysis` - AI Analyzer insights

### Table: execution_logs

Stores all code execution attempts and their results.

```sql
CREATE TABLE execution_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,                 -- The code that was executed
  language TEXT DEFAULT 'javascript', -- Programming language
  error TEXT,                         -- Error message if failed
  trace TEXT,                         -- Stack trace or analysis
  timestamp INTEGER NOT NULL,         -- Unix timestamp
  success INTEGER DEFAULT 0           -- 1 = success, 0 = failure
);

-- Index for fast chronological queries
CREATE INDEX idx_execution_logs_timestamp ON execution_logs(timestamp DESC);
```

### Table: session_metadata

Key-value store for session state.

```sql
CREATE TABLE session_metadata (
  key TEXT PRIMARY KEY,               -- Metadata key
  value TEXT NOT NULL,                -- Metadata value (JSON or string)
  updated_at INTEGER NOT NULL         -- Last update timestamp
);
```

**Common Keys**:
- `current_code` - Current code being debugged
- `current_language` - Programming language
- `session_start_time` - When session was created
- `client_count` - Number of connected developers
- `last_compression` - Last history compression timestamp

---

## WebSocket API

### Message Format

All WebSocket messages use this JSON structure:

```typescript
{
  type: string,           // Message type
  payload: object,        // Type-specific payload
  timestamp?: number      // Unix timestamp (optional)
}
```

### Client → Server Messages

#### 1. User Message (Chat + AI Analysis)

Send a chat message with optional code for AI analysis.

```json
{
  "type": "user_message",
  "payload": {
    "message": "Why is my function returning undefined?",
    "code": "function add(a, b) { a + b; }",
    "username": "Alice"
  },
  "timestamp": 1705334400000
}
```

**Flow**:
1. Message stored in database
2. Broadcast to all clients
3. If code present → Router Agent classifies issue
4. Executor Agent generates solution
5. Results broadcast to all clients

#### 2. Code Update

Update the current code being debugged.

```json
{
  "type": "code_update",
  "payload": {
    "code": "function add(a, b) { return a + b; }",
    "language": "javascript",
    "username": "Bob"
  },
  "timestamp": 1705334400000
}
```

**Effects**:
- Updates `currentCode` in memory
- Stores in `session_metadata` table
- Broadcasts to all clients

#### 3. Execute Code

Request code execution and analysis.

```json
{
  "type": "execute_code",
  "payload": {
    "code": "console.log('Hello')",
    "language": "javascript",
    "username": "Charlie"
  },
  "timestamp": 1705334400000
}
```

**Note**: Code is **not actually executed** for security. Instead, the Analyzer Agent performs security analysis.

**Flow**:
1. Analyzer Agent checks for security issues
2. Results stored in `execution_logs`
3. Broadcast to all clients

#### 4. Get History

Request conversation history.

```json
{
  "type": "get_history",
  "payload": {
    "username": "Alice"
  },
  "timestamp": 1705334400000
}
```

**Response**: Returns last 50 messages in chronological order.

#### 5. Ping

Keep-alive ping.

```json
{
  "type": "ping",
  "payload": {},
  "timestamp": 1705334400000
}
```

**Response**: `pong` message.

---

### Server → Client Messages

#### 1. Connected

Sent immediately after WebSocket connection.

```json
{
  "type": "connected",
  "payload": {
    "message": "Connected to debug session (3 developers online)",
    "sessionStartTime": 1705334400000
  },
  "timestamp": 1705334400000
}
```

#### 2. User Message

Broadcast when a developer sends a message.

```json
{
  "type": "user_message",
  "payload": {
    "username": "Alice",
    "message": "I found the bug!",
    "code": false
  },
  "timestamp": 1705334400000,
  "from": "Alice"
}
```

#### 3. Classification (AI Router)

AI issue classification result.

```json
{
  "type": "classification",
  "payload": {
    "type": "logic_error",
    "reasoning": "Function missing return statement"
  },
  "timestamp": 1705334400000,
  "from": "AI_Router"
}
```

#### 4. Solution (AI Executor)

Complete solution from AI.

```json
{
  "type": "solution",
  "payload": {
    "classification": {
      "type": "logic_error",
      "reasoning": "..."
    },
    "solution": "ROOT CAUSE:\n...\n\nSTEP-BY-STEP FIX:\n1. ...\n\nCORRECTED CODE:\n..."
  },
  "timestamp": 1705334400000,
  "from": "AI_Executor"
}
```

#### 5. Code Update

Broadcast when code is updated.

```json
{
  "type": "code_update",
  "payload": {
    "username": "Bob",
    "code": "function add(a, b) { return a + b; }",
    "language": "javascript"
  },
  "timestamp": 1705334400000,
  "from": "Bob"
}
```

#### 6. Execution Result

Code analysis result.

```json
{
  "type": "execution_result",
  "payload": {
    "username": "Charlie",
    "code": "eval(userInput)",
    "language": "javascript",
    "analysis": "Security vulnerability detected: Use of eval()...",
    "success": true
  },
  "timestamp": 1705334400000,
  "from": "Charlie"
}
```

#### 7. System Notifications

System events (join, leave, errors).

```json
{
  "type": "system",
  "payload": {
    "message": "A developer joined the session (4 connected)"
  },
  "timestamp": 1705334400000
}
```

#### 8. AI Status

Status updates during AI processing.

```json
{
  "type": "ai_status",
  "payload": {
    "status": "Analyzing issue type..."
  },
  "timestamp": 1705334400000
}
```

#### 9. History

Response to `get_history` request.

```json
{
  "type": "history",
  "payload": {
    "history": [
      {
        "id": 1,
        "speaker": "Alice",
        "message": "Hello!",
        "timestamp": 1705334400000,
        "type": "user_message",
        "code_snapshot": null
      },
      // ... more messages
    ]
  },
  "timestamp": 1705334400000
}
```

#### 10. Error

Error notifications.

```json
{
  "type": "error",
  "payload": {
    "message": "AI analysis failed",
    "error": "Connection timeout"
  },
  "timestamp": 1705334400000
}
```

---

## AI Agents

### 1. Router Agent

**Purpose**: Classify issue type for routing.

**Trigger**: When `user_message` contains code.

**Categories**:
- `logic_error` - Bug in code logic
- `performance` - Slow or inefficient code
- `security` - Vulnerabilities
- `syntax` - Syntax/type errors
- `environment` - Dependencies/config issues

**Example**:
```javascript
// Input
{
  message: "Why is this slow?",
  code: "for(let i=0; i<arr.length; i++) { arr.push(i); }"
}

// Output
{
  type: "performance",
  reasoning: "Array.push() inside loop causing O(n²) time complexity"
}
```

### 2. Executor Agent

**Purpose**: Generate comprehensive solutions.

**Trigger**: After Router Agent classification.

**Output Format**:
```
ROOT CAUSE:
[Explanation of the problem]

STEP-BY-STEP FIX:
1. [First step]
2. [Second step]
3. [Third step]

CORRECTED CODE:
```
[Fixed code snippet]
```

PREVENTION:
[Tips to avoid this issue]
```

### 3. Analyzer Agent

**Purpose**: Specialized code analysis.

**Trigger**: When `execute_code` is called.

**Analysis Types**:

**Performance**:
- Time complexity (Big O)
- Space complexity
- Inefficient operations
- Bottlenecks

**Security**:
- Injection vulnerabilities
- Unsafe operations (eval, etc.)
- Auth/authorization issues
- Data exposure

**Patterns**:
- Code organization
- SOLID principles
- Design patterns
- Maintainability

**Example**:
```javascript
// Input
{
  code: "const users = db.query('SELECT * FROM users WHERE id = ' + userId);",
  analysisType: "security"
}

// Output
"CRITICAL: SQL Injection vulnerability detected on line 1.
The user-controlled 'userId' is directly concatenated into the SQL query.
This allows attackers to inject arbitrary SQL commands.

FIX: Use parameterized queries:
const users = db.query('SELECT * FROM users WHERE id = ?', [userId]);"
```

---

## REST API Endpoints

### GET /stats

Get session statistics.

**Response**:
```json
{
  "connectedClients": 3,
  "conversationCount": 47,
  "executionCount": 12,
  "currentCode": true,
  "sessionStartTime": 1705334400000,
  "uptime": 3600000
}
```

---

## Usage Examples

### Example 1: Basic Debugging Session

```javascript
// Connect to WebSocket
const ws = new WebSocket('wss://your-worker.workers.dev/session/abc123/ws');

ws.onopen = () => {
  // Send user message with buggy code
  ws.send(JSON.stringify({
    type: 'user_message',
    payload: {
      message: 'This function always returns NaN, why?',
      code: `function calculate(x, y) {
  const result = x + y;
  // Missing return!
}`,
      username: 'Alice'
    },
    timestamp: Date.now()
  }));
};

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);

  if (msg.type === 'classification') {
    console.log('Issue type:', msg.payload.type);
    // Output: "logic_error"
  }

  if (msg.type === 'solution') {
    console.log('AI Solution:', msg.payload.solution);
    // Output: Complete fix with steps
  }
};
```

### Example 2: Code Update

```javascript
// Update code being debugged
ws.send(JSON.stringify({
  type: 'code_update',
  payload: {
    code: `function calculate(x, y) {
  const result = x + y;
  return result; // Fixed!
}`,
    language: 'javascript',
    username: 'Bob'
  },
  timestamp: Date.now()
}));

// All connected clients receive:
// { type: 'code_update', payload: { username: 'Bob', code: '...', ... } }
```

### Example 3: Security Analysis

```javascript
// Request security analysis
ws.send(JSON.stringify({
  type: 'execute_code',
  payload: {
    code: `app.get('/user/:id', (req, res) => {
  const query = 'SELECT * FROM users WHERE id = ' + req.params.id;
  db.query(query);
});`,
    language: 'javascript',
    username: 'Charlie'
  },
  timestamp: Date.now()
}));

// Receive analysis
// {
//   type: 'execution_result',
//   payload: {
//     analysis: "SQL Injection vulnerability detected..."
//   }
// }
```

### Example 4: Get History

```javascript
// Request conversation history
ws.send(JSON.stringify({
  type: 'get_history',
  payload: { username: 'Alice' },
  timestamp: Date.now()
}));

// Receive last 50 messages
// {
//   type: 'history',
//   payload: {
//     history: [
//       { id: 1, speaker: 'Alice', message: '...', ... },
//       { id: 2, speaker: 'AI_Router', message: '...', ... },
//       ...
//     ]
//   }
// }
```

---

## Error Handling

### Graceful Degradation

The DebugSession is designed to **never crash**. All errors are caught and handled:

1. **Database Errors**: Logged, operation continues with degraded functionality
2. **AI Errors**: Return fallback classifications/messages
3. **WebSocket Errors**: Client removed, session continues
4. **Parsing Errors**: Error message sent to client

### Error Response Format

```json
{
  "type": "error",
  "payload": {
    "message": "Human-readable error message",
    "error": "Technical error details"
  },
  "timestamp": 1705334400000
}
```

---

## Performance Features

### 1. WebSocket Hibernation

Uses Cloudflare's WebSocket Hibernation API for efficient connection management:
- Clients can idle without consuming resources
- Automatic wake on message
- Handles 10+ concurrent connections efficiently

### 2. Conversation Compression

Automatically compresses history when > 500 messages:
- Keeps last 200 messages
- Older messages deleted
- Prevents database bloat

### 3. Indexed Queries

All database queries use indexes:
- `idx_conversations_timestamp` - Fast chronological queries
- `idx_execution_logs_timestamp` - Fast log retrieval

### 4. AI Optimization

- **Router**: 150 tokens, temp 0.3 (fast, deterministic)
- **Executor**: 500 tokens, temp 0.7 (detailed solutions)
- **Analyzer**: 400 tokens, temp 0.6 (balanced analysis)

---

## Testing

### Browser Test Client

Use [test-client.html](test-client.html) to test the DebugSession:

1. Open `test-client.html` in browser
2. Create a new session
3. Connect to WebSocket
4. Send messages and code
5. Observe AI responses in real-time

### Node.js Test Script

```javascript
import WebSocket from 'ws';

const sessionId = 'test-session-123';
const ws = new WebSocket(`ws://localhost:8787/session/${sessionId}/ws`);

ws.on('open', () => {
  console.log('Connected!');

  // Send buggy code
  ws.send(JSON.stringify({
    type: 'user_message',
    payload: {
      message: 'Help me fix this',
      code: 'function test() { console.log(x); }',
      username: 'TestUser'
    },
    timestamp: Date.now()
  }));
});

ws.on('message', (data) => {
  const msg = JSON.parse(data.toString());
  console.log(`[${msg.type}]`, msg.payload);
});
```

---

## Deployment

### 1. Configure wrangler.toml

Ensure the DebugSession binding is configured:

```toml
[[durable_objects.bindings]]
name = "DEBUG_SESSION"
class_name = "DebugSession"
script_name = "cf-ai-collaborative-debugger"

[[migrations]]
tag = "v2"
new_sqlite_classes = ["DebugSession"]
```

### 2. Export in index.ts

```typescript
export { DebugSession } from './session';
```

### 3. Deploy

```bash
npm run deploy
```

---

## Troubleshooting

### "WebSocket upgrade failed"
→ Check that you're connecting to the correct URL with `/ws` suffix

### "AI analysis timeout"
→ Normal for cold starts (~5 seconds). Retry after warm-up.

### "Database initialization failed"
→ Check migration tags in wrangler.toml. May need to redeploy.

### "No messages in history"
→ Database may be empty. Send some messages first.

### "Client disconnected unexpectedly"
→ Check browser console for WebSocket errors. May be network issue.

---

## Advanced Features

### Session Persistence

Sessions persist across Durable Object hibernation:
- `blockConcurrencyWhile()` ensures initialization completes
- `loadSessionState()` restores from SQLite on wake
- All data in SQLite survives restarts

### Multi-Developer Collaboration

- Real-time broadcasting to all connected clients
- Each client sees all messages and AI responses
- System notifications when developers join/leave
- Client count tracked in metadata

### AI Agent Orchestration

Intelligent routing based on context:
1. User message triggers Router Agent
2. Classification determines debugging strategy
3. Executor provides comprehensive solution
4. All results stored and broadcast

---

## Best Practices

1. **Always provide usernames** in messages for attribution
2. **Include code snippets** when asking questions for AI analysis
3. **Use `get_history`** when reconnecting to catch up
4. **Handle `error` messages** gracefully in your client
5. **Implement retry logic** for AI timeouts

---

## Security Considerations

1. **Code is never executed** - only analyzed by AI
2. **Input validation** on all WebSocket messages
3. **SQLite transactions** prevent data corruption
4. **Error messages** don't expose sensitive details
5. **Session isolation** via Durable Objects

---

## Related Documentation

- [PROMPTS.md](PROMPTS.md) - All AI prompts (Router, Executor, Analyzer)
- [README.md](README.md) - Project overview
- [ARCHITECTURE.md](ARCHITECTURE.md) - System architecture

---

Last Updated: 2025-01-15
Version: 2.0.0
