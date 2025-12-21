# Testing Guide

Complete guide for testing the CF AI Collaborative Debugger Worker and Durable Objects.

---

## Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Start Development Server

```bash
npm run dev
```

Expected output:
```
⛅️ wrangler 3.x.x
Ready on http://localhost:8787
```

### 3. Test Endpoints

```bash
# Health check
curl http://localhost:8787/health

# Expected: {"status":"ok","timestamp":...,"requestId":"..."}
```

---

## Testing the Worker

### Health Check Endpoint

**Request**:
```bash
curl -i http://localhost:8787/health
```

**Expected Response**:
```http
HTTP/1.1 200 OK
Content-Type: application/json
Access-Control-Allow-Origin: *

{
  "status": "ok",
  "timestamp": 1705334400000,
  "requestId": "req_1705334400000_abc123"
}
```

### Home Page

**Request**:
```bash
curl http://localhost:8787/
```

**Expected**: HTML page with embedded CSS (should contain "Collaborative AI Debugger")

### Documentation Endpoint

**Request**:
```bash
curl http://localhost:8787/docs
```

**Expected**: JSON with API documentation

---

## Testing Authentication

### Without Auth Token (Should Auto-Generate)

```bash
curl -i http://localhost:8787/session/test-123/stats
```

**Expected**: 401 Unauthorized (first request without token fails)

### With Auth Token (Header)

```bash
TOKEN="token_1705334400000_abcdef123456"

curl -i \
  -H "Authorization: Bearer $TOKEN" \
  http://localhost:8787/session/test-123/stats
```

**Expected**: 200 OK with session stats

### With Auth Token (Query Param)

```bash
curl "http://localhost:8787/session/test-123/stats?token=token_1705334400000_abcdef123456"
```

**Expected**: 200 OK with session stats

### With Custom Header

```bash
curl -H "x-auth-token: token_1705334400000_abcdef123456" \
  http://localhost:8787/session/test-123/stats
```

**Expected**: 200 OK with session stats

---

## Testing Rate Limiting

### Exceed Rate Limit (100 messages/minute)

```bash
# Send 101 requests rapidly
for i in {1..101}; do
  curl -H "x-auth-token: token_test" \
    "http://localhost:8787/session/test-session-$i/stats" &
done
wait
```

**Expected**: Some requests return 429 Too Many Requests

**Response**:
```json
{
  "error": "Rate limit exceeded. Maximum 100 messages per minute per session.",
  "requestId": "req_..."
}
```

---

## Testing WebSocket Connection

### Using WebSocket Test Client (Browser)

1. Open [test-client.html](test-client.html) in browser
2. Change server URL to `http://localhost:8787`
3. Click "Create New Session" (not needed, can connect directly)
4. Enter session ID: `test-session-123`
5. Click "Connect"

**Expected**: Connection successful, receive "connected" message

### Using Node.js

Create `test-ws.js`:

```javascript
import WebSocket from 'ws';

const TOKEN = 'token_1705334400000_abcdef123456';
const SESSION_ID = 'test-session-123';
const WS_URL = `ws://localhost:8787/session/${SESSION_ID}?token=${TOKEN}`;

const ws = new WebSocket(WS_URL, {
  headers: {
    'Sec-WebSocket-Version': '13',
  }
});

ws.on('open', () => {
  console.log('✅ Connected!');

  // Send user message with code
  ws.send(JSON.stringify({
    type: 'user_message',
    payload: {
      message: 'This function returns undefined, why?',
      code: 'function add(a, b) { a + b; }',
      username: 'TestUser'
    },
    timestamp: Date.now()
  }));
});

ws.on('message', (data) => {
  const msg = JSON.parse(data.toString());
  console.log(`\n📨 [${msg.type}]`);
  console.log(JSON.stringify(msg.payload, null, 2));
});

ws.on('error', (error) => {
  console.error('❌ Error:', error.message);
});

ws.on('close', (code, reason) => {
  console.log(`\n🔌 Disconnected: ${code} - ${reason}`);
});
```

**Run**:
```bash
npm install ws
node test-ws.js
```

**Expected Output**:
```
✅ Connected!

📨 [connected]
{
  "message": "Connected to debug session (1 developers online)",
  "sessionStartTime": 1705334400000
}

📨 [user_message]
{
  "username": "TestUser",
  "message": "This function returns undefined, why?",
  "code": true
}

📨 [ai_status]
{
  "status": "Analyzing issue type..."
}

📨 [classification]
{
  "type": "logic_error",
  "reasoning": "Function missing return statement"
}

📨 [ai_status]
{
  "status": "Generating solution..."
}

📨 [solution]
{
  "classification": { ... },
  "solution": "ROOT CAUSE:\n...\n\nSTEP-BY-STEP FIX:\n...\n\nCORRECTED CODE:\n..."
}
```

---

## Testing WebSocket Messages

### 1. Join Session

```javascript
ws.send(JSON.stringify({
  type: 'user_message',
  payload: {
    message: 'Hello!',
    username: 'Alice'
  },
  timestamp: Date.now()
}));
```

**Expected**: Broadcast to all clients

### 2. Update Code

```javascript
ws.send(JSON.stringify({
  type: 'code_update',
  payload: {
    code: 'function test() { return true; }',
    language: 'javascript',
    username: 'Bob'
  },
  timestamp: Date.now()
}));
```

**Expected**: Code stored, broadcast to all clients

### 3. Execute Code (Security Analysis)

```javascript
ws.send(JSON.stringify({
  type: 'execute_code',
  payload: {
    code: 'eval(userInput)',
    language: 'javascript',
    username: 'Charlie'
  },
  timestamp: Date.now()
}));
```

**Expected**: AI Analyzer detects security vulnerability

### 4. Get History

```javascript
ws.send(JSON.stringify({
  type: 'get_history',
  payload: {
    username: 'Alice'
  },
  timestamp: Date.now()
}));
```

**Expected**: Receive last 50 messages

### 5. Ping (Keep-Alive)

```javascript
ws.send(JSON.stringify({
  type: 'ping',
  payload: {},
  timestamp: Date.now()
}));
```

**Expected**: Receive `pong` response

---

## Testing AI Agents

### Router Agent (Issue Classification)

**Send**:
```javascript
{
  type: 'user_message',
  payload: {
    message: 'Why is this slow?',
    code: 'for(let i=0; i<arr.length; i++) { arr.push(i); }',
    username: 'Test'
  }
}
```

**Expected Response**:
```json
{
  "type": "classification",
  "payload": {
    "type": "performance",
    "reasoning": "Array.push() inside loop modifying array during iteration"
  }
}
```

### Executor Agent (Solution Generation)

**Automatically triggered after Router Agent**

**Expected Response**:
```json
{
  "type": "solution",
  "payload": {
    "classification": { ... },
    "solution": "ROOT CAUSE:\nThe code is modifying the array while iterating...\n\nSTEP-BY-STEP FIX:\n1. ...\n2. ...\n\nCORRECTED CODE:\n...\n\nPREVENTION:\n..."
  }
}
```

### Analyzer Agent (Security Analysis)

**Send**:
```javascript
{
  type: 'execute_code',
  payload: {
    code: 'db.query("SELECT * FROM users WHERE id = " + userId)',
    language: 'javascript',
    username: 'Test'
  }
}
```

**Expected Response**:
```json
{
  "type": "execution_result",
  "payload": {
    "analysis": "CRITICAL: SQL Injection vulnerability detected...",
    "success": true
  }
}
```

---

## Testing REST Endpoints

### Get Session Stats

**Request**:
```bash
curl -H "x-auth-token: token_test" \
  http://localhost:8787/session/test-123/stats
```

**Expected Response**:
```json
{
  "sessionId": "test-123",
  "stats": {
    "connectedClients": 0,
    "conversationCount": 0,
    "executionCount": 0,
    "currentCode": false,
    "sessionStartTime": 1705334400000,
    "uptime": 12345
  },
  "requestId": "req_..."
}
```

### Get Session History

**Request**:
```bash
curl -H "x-auth-token: token_test" \
  http://localhost:8787/session/test-123/history
```

**Expected Response**:
```json
{
  "sessionId": "test-123",
  "history": [],
  "stats": { ... },
  "requestId": "req_..."
}
```

---

## Testing CORS

### Preflight Request

```bash
curl -X OPTIONS \
  -H "Origin: https://example.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: Content-Type" \
  -i \
  http://localhost:8787/session/test/stats
```

**Expected Response**:
```http
HTTP/1.1 204 No Content
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS
Access-Control-Allow-Headers: Content-Type, Authorization, x-auth-token
Access-Control-Max-Age: 86400
```

### Cross-Origin Request

```bash
curl -H "Origin: https://example.com" \
  -H "x-auth-token: token_test" \
  http://localhost:8787/health
```

**Expected**: Includes `Access-Control-Allow-Origin: *` header

---

## Testing Error Handling

### 400 Bad Request (Missing Session ID)

```bash
curl http://localhost:8787/session//stats
```

**Expected**:
```json
{
  "error": "Session ID required",
  "requestId": "req_..."
}
```

### 401 Unauthorized (Invalid Token)

```bash
curl -H "x-auth-token: invalid" \
  http://localhost:8787/session/test/stats
```

**Expected**:
```json
{
  "error": "Invalid or missing authentication token",
  "requestId": "req_..."
}
```

### 404 Not Found

```bash
curl http://localhost:8787/nonexistent
```

**Expected**:
```json
{
  "error": "Endpoint not found",
  "requestId": "req_..."
}
```

### 429 Too Many Requests

```bash
# Send 101 rapid requests to same session
# (see rate limiting test above)
```

**Expected**:
```json
{
  "error": "Rate limit exceeded. Maximum 100 messages per minute per session.",
  "requestId": "req_..."
}
```

---

## Testing Multi-Client Collaboration

### Test with 2 Clients

**Terminal 1** (Alice):
```javascript
const ws1 = new WebSocket('ws://localhost:8787/session/collab-test?token=token_alice');

ws1.onopen = () => {
  ws1.send(JSON.stringify({
    type: 'user_message',
    payload: { message: 'Hello from Alice!', username: 'Alice' }
  }));
};

ws1.onmessage = (e) => {
  console.log('[Alice]', JSON.parse(e.data));
};
```

**Terminal 2** (Bob):
```javascript
const ws2 = new WebSocket('ws://localhost:8787/session/collab-test?token=token_bob');

ws2.onopen = () => {
  ws2.send(JSON.stringify({
    type: 'user_message',
    payload: { message: 'Hello from Bob!', username: 'Bob' }
  }));
};

ws2.onmessage = (e) => {
  console.log('[Bob]', JSON.parse(e.data));
};
```

**Expected**: Both clients see each other's messages in real-time

---

## Testing Database Persistence

### 1. Send Messages

```javascript
ws.send(JSON.stringify({
  type: 'user_message',
  payload: { message: 'Test message 1', username: 'Test' }
}));

ws.send(JSON.stringify({
  type: 'user_message',
  payload: { message: 'Test message 2', username: 'Test' }
}));
```

### 2. Disconnect and Reconnect

```javascript
ws.close();

// Wait 2 seconds
setTimeout(() => {
  const ws2 = new WebSocket(/* same URL */);

  ws2.onopen = () => {
    // Request history
    ws2.send(JSON.stringify({
      type: 'get_history',
      payload: { username: 'Test' }
    }));
  };

  ws2.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'history') {
      console.log('Persisted messages:', msg.payload.history);
      // Should include "Test message 1" and "Test message 2"
    }
  };
}, 2000);
```

**Expected**: Previous messages are retrieved from SQLite

---

## Load Testing

### Simple Load Test (10 Concurrent Clients)

```bash
# Install artillery
npm install -g artillery

# Create artillery.yml
cat > artillery.yml <<EOF
config:
  target: "ws://localhost:8787"
  phases:
    - duration: 60
      arrivalRate: 10
  ws:
    headers:
      x-auth-token: "token_loadtest"

scenarios:
  - name: "Debug Session"
    engine: ws
    flow:
      - connect:
          url: "/session/load-test-{{ \$randomString() }}"
      - send:
          payload:
            type: "user_message"
            payload:
              message: "Test message"
              code: "function test() { return true; }"
              username: "LoadTest{{ \$randomNumber(1, 100) }}"
      - think: 2
      - send:
          payload:
            type: "code_update"
            payload:
              code: "function updated() { return false; }"
              language: "javascript"
              username: "LoadTest"
      - think: 5
EOF

# Run load test
artillery run artillery.yml
```

**Monitor**:
- Worker logs: `wrangler tail`
- Response times
- Error rates
- Connection success rate

---

## Deployment Testing

### Deploy to Cloudflare

```bash
npm run deploy
```

### Test Production Endpoint

```bash
PROD_URL="https://cf-ai-collaborative-debugger.YOUR-SUBDOMAIN.workers.dev"

# Health check
curl $PROD_URL/health

# WebSocket (use production URL in test client)
# Update test-client.html server URL to production
```

### Monitor Logs

```bash
wrangler tail
```

**Watch for**:
- Request IDs in logs
- Error messages
- AI agent calls
- WebSocket connections
- Rate limit triggers

---

## Troubleshooting

### WebSocket Connection Fails

**Check**:
1. Upgrade header present: `Upgrade: websocket`
2. Sec-WebSocket-Version: `13`
3. Valid auth token
4. Session ID in URL

**Debug**:
```bash
# Verbose WebSocket connection
wscat -c "ws://localhost:8787/session/test?token=token_test" \
  --header "Sec-WebSocket-Version: 13"
```

### AI Analysis Timeout

**Cause**: Cold start or AI service latency

**Solution**: Wait 5-10 seconds, retry

**Debug**: Check logs for AI agent errors

### Rate Limit Issues

**Debug**:
```javascript
// Check rate limit store
console.log(rateLimitStore);

// Clear rate limits (restart worker)
npm run dev
```

### Database Not Persisting

**Check**:
1. SQLite enabled in wrangler.toml
2. Migrations applied
3. No database errors in logs

**Debug**: Check Durable Object logs for SQLite errors

---

## Automated Testing

### Unit Tests (Future)

```bash
npm test
```

### Integration Tests (Future)

```bash
npm run test:integration
```

---

## Useful Commands

```bash
# Start dev server
npm run dev

# Deploy to production
npm run deploy

# Watch logs
wrangler tail

# Type check
npm run typecheck

# Format code
npm run format

# Build project
npm run build
```

---

## Expected Behavior Summary

| Test | Expected Result |
|------|----------------|
| Health check | 200 OK, JSON response |
| WebSocket upgrade | 101 Switching Protocols |
| Auth with valid token | 200 OK |
| Auth with invalid token | 401 Unauthorized |
| Rate limit exceeded | 429 Too Many Requests |
| Missing session ID | 400 Bad Request |
| Invalid endpoint | 404 Not Found |
| AI classification | JSON with type and reasoning |
| AI solution | Structured text with fix steps |
| AI security analysis | Vulnerability report |
| Multi-client broadcast | All clients receive messages |
| History retrieval | Last 50 messages from SQLite |
| CORS preflight | 204 No Content with headers |

---

Last Updated: 2025-01-15
Version: 2.0.0
