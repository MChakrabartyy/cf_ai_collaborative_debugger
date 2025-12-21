# Quick Start Guide

Get your collaborative AI debugger running in 5 minutes!

## Prerequisites Check

```bash
# Check Node.js version (need 18+)
node --version

# Check if you have npm
npm --version

# Install Wrangler globally (if not already installed)
npm install -g wrangler
```

## Step 1: Install Dependencies (30 seconds)

```bash
cd cf_ai_collaborative_debugger
npm install
```

## Step 2: Configure Cloudflare (1 minute)

```bash
# Login to Cloudflare
wrangler login

# Get your account ID
wrangler whoami
```

Copy your account ID and paste it into `wrangler.toml`:

```toml
account_id = "your-account-id-here"
```

## Step 3: Start Development Server (10 seconds)

```bash
npm run dev
```

You should see:
```
⛅️ wrangler 3.x.x
-------------------
wrangler dev now uses local mode by default, powered by 🔥 Miniflare
Ready on http://localhost:8787
```

## Step 4: Test the API (1 minute)

### Create a Session

```bash
curl -X POST http://localhost:8787/api/session/create
```

Response:
```json
{
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "websocketUrl": "/api/session/550e8400-e29b-41d4-a716-446655440000/ws"
}
```

### Test WebSocket (Node.js example)

Save this as `test-client.js`:

```javascript
import WebSocket from 'ws';

const sessionId = 'YOUR_SESSION_ID_HERE';
const ws = new WebSocket(`ws://localhost:8787/api/session/${sessionId}/ws`);

ws.on('open', () => {
  console.log('✅ Connected to session');

  // Join the session
  ws.send(JSON.stringify({
    type: 'join',
    payload: { clientName: 'Test Developer' },
    timestamp: Date.now()
  }));

  // Send a code snippet
  setTimeout(() => {
    ws.send(JSON.stringify({
      type: 'code',
      payload: {
        language: 'javascript',
        code: 'function add(a, b) {\n  return a + b\n}',
        fileName: 'test.js'
      },
      timestamp: Date.now()
    }));
  }, 1000);
});

ws.on('message', (data) => {
  const message = JSON.parse(data.toString());
  console.log('\n📨 Received:', message.type);
  console.log(JSON.stringify(message, null, 2));
});

ws.on('error', (error) => {
  console.error('❌ Error:', error);
});
```

Run it:
```bash
npm install ws
node test-client.js
```

## Step 5: Deploy to Cloudflare (2 minutes)

```bash
npm run deploy
```

Your app will be live at:
```
https://cf-ai-collaborative-debugger.YOUR_SUBDOMAIN.workers.dev
```

## Testing the AI Analysis

Send a code snippet with a bug:

```javascript
ws.send(JSON.stringify({
  type: 'code',
  payload: {
    language: 'javascript',
    code: `function authenticate(user, password) {
  if (password == '123456') {
    return true;
  }
  return false;
}`,
    fileName: 'auth.js'
  },
  timestamp: Date.now()
}));
```

You'll receive:
1. **code** event - Your code shared with the session
2. **analysis** event - AI classification (security issue, critical severity)
3. **chat** event - AI explanation of the issue

## Common Issues

### "No account_id specified"
→ Add your account ID to `wrangler.toml`

### "Module not found: @cloudflare/workers-types"
→ Run `npm install`

### WebSocket connection refused
→ Make sure dev server is running with `npm run dev`

### AI analysis timeout
→ Normal for first request (cold start), retry after 5 seconds

## Next Steps

1. **Build the Frontend**: Implement React UI with Monaco editor
2. **Add Authentication**: Secure your sessions
3. **Customize Prompts**: Edit prompts in `src/ai/AIService.ts`
4. **Monitor Logs**: Use `wrangler tail` to see live logs

## Example Use Cases

### Use Case 1: Debug a Runtime Error

```javascript
// Send problematic code
{
  type: 'code',
  payload: {
    language: 'python',
    code: 'def divide(a, b):\n    return a / b\n\nresult = divide(10, 0)',
    fileName: 'calculator.py'
  }
}

// AI will classify as: runtime error, high severity
// Provides fix: Add zero division check
```

### Use Case 2: Find Logic Bugs

```javascript
// Send code with logic issue
{
  type: 'code',
  payload: {
    language: 'javascript',
    code: 'function findMax(arr) {\n  let max = 0;\n  for (let num of arr) {\n    if (num > max) max = num;\n  }\n  return max;\n}',
    fileName: 'utils.js'
  }
}

// AI will classify as: logic error, medium severity
// Points out: max initialized to 0 fails for negative-only arrays
```

### Use Case 3: Security Audit

```javascript
// Send code with security issue
{
  type: 'code',
  payload: {
    language: 'javascript',
    code: 'app.get("/user", (req, res) => {\n  const id = req.query.id;\n  db.query("SELECT * FROM users WHERE id = " + id);\n});',
    fileName: 'api.js'
  }
}

// AI will classify as: security issue, critical severity
// Identifies: SQL injection vulnerability
```

## WebSocket Message Reference

### Send Messages

**Join Session**:
```json
{
  "type": "join",
  "payload": { "clientName": "Your Name" },
  "timestamp": 1705334400000
}
```

**Send Chat**:
```json
{
  "type": "chat",
  "payload": { "message": "Found a bug!" },
  "timestamp": 1705334400000
}
```

**Share Code**:
```json
{
  "type": "code",
  "payload": {
    "language": "javascript",
    "code": "const x = 1;",
    "fileName": "app.js"
  },
  "timestamp": 1705334400000
}
```

### Receive Messages

**System Notifications**:
```json
{
  "type": "system",
  "payload": { "message": "Developer joined" },
  "timestamp": 1705334400000
}
```

**AI Analysis**:
```json
{
  "type": "analysis",
  "payload": {
    "classification": {
      "category": "security",
      "severity": "critical",
      "confidence": 0.95
    },
    "stepByStepFix": ["Step 1", "Step 2"],
    "explanation": "Detailed explanation..."
  },
  "timestamp": 1705334400000
}
```

## Performance Tips

- **Cold Starts**: First AI request takes ~5 seconds, subsequent requests are faster
- **Message Size**: Keep code snippets under 10KB for best performance
- **Concurrent Sessions**: Each session is isolated in its own Durable Object
- **Database**: SQLite queries are optimized with indexes

## Development Workflow

1. Make changes to `src/**/*.ts`
2. Wrangler auto-reloads on file changes
3. Test with WebSocket client
4. Check logs in terminal
5. Deploy when ready with `npm run deploy`

## Resources

- Full API docs: [README.md](README.md)
- AI prompts: [PROMPTS.md](PROMPTS.md)
- Project structure: [STRUCTURE.md](STRUCTURE.md)
- Cloudflare Workers: https://developers.cloudflare.com/workers/

---

**Happy Debugging! 🐛✨**
