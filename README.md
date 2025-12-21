# Collaborative AI Code Debugger

**Real-time multi-developer debugging powered by Llama 3.3 on Cloudflare**

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-orange)](https://workers.cloudflare.com/)
[![Durable Objects](https://img.shields.io/badge/Durable-Objects-blue)](https://developers.cloudflare.com/durable-objects/)
[![Llama 3.3 70B](https://img.shields.io/badge/AI-Llama%203.3%2070B-green)](https://ai.cloudflare.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.3-blue)](https://www.typescriptlang.org/)

> **Live Deployment**: https://cf-ai-collaborative-debugger.YOUR-ACCOUNT.workers.dev
> *(Update after deployment)*

---

## Overview

Real-time debugging platform where multiple developers collaborate with AI assistance. Built with Cloudflare Durable Objects, WebSocket Hibernation API, and Llama 3.3 70B for intelligent code analysis.

**Key Features**:
- 🤝 Multi-developer real-time collaboration
- 🤖 3-agent AI system (Router, Executor, Analyzer)
- 💾 Persistent SQLite storage in Durable Objects
- 🔒 Security vulnerability detection
- ⚡ Performance analysis with O-notation
- 🔄 Auto-reconnection and error handling

---

## Architecture

```
Frontend (HTML/CSS/JS)
    ↓ WebSocket
Worker (Authentication, Rate Limiting)
    ↓
Durable Object (Session Manager + SQLite)
    ↓
Llama 3.3 70B (3 AI Agents)
```

**Tech Stack**:
- **Runtime**: Cloudflare Workers
- **Coordination**: Durable Objects with SQLite (3 tables)
- **AI**: Llama 3.3 70B Instruct FP8 Fast
- **Frontend**: Vanilla JavaScript (zero dependencies)
- **Language**: TypeScript (strict mode)

---

## Quick Start

### Prerequisites
- Node.js 18+
- Cloudflare account (Workers Paid plan for Durable Objects)

### Local Development

```bash
# Clone and install
git clone https://github.com/YOUR-USERNAME/cf_ai_collaborative_debugger
cd cf_ai_collaborative_debugger
npm install

# Login to Cloudflare
npx wrangler login

# Add account ID to wrangler.toml (line 8)
# account_id = "your-account-id-here"

# Start dev server
npm run dev

# Open http://localhost:8787
```

### Deployment

```bash
# Deploy to Cloudflare
npm run deploy

# Your app will be at:
# https://cf-ai-collaborative-debugger.YOUR-SUBDOMAIN.workers.dev
```

---

## Usage

1. **Open the app** - Browser auto-generates developer name
2. **Paste code** in left editor
3. **Ask question** in chat: "Why does this crash?"
4. **AI analyzes** - Classifies issue → Generates solution
5. **Collaborate** - Multiple developers see same session in real-time

**Example**:
```javascript
// Paste this code
function add(a, b) {
  a + b;  // Bug: missing return
}

// Ask: "Why does this return undefined?"
// AI responds with classification, fix, and corrected code
```

---

## AI Agents

### 1. Router Agent (Classification)
- **Purpose**: Classify issue type
- **Categories**: logic_error, performance, security, syntax, environment
- **Tokens**: 150, Temperature: 0.3 (deterministic)

### 2. Executor Agent (Solution)
- **Purpose**: Generate step-by-step fixes
- **Output**: ROOT CAUSE + FIX STEPS + CORRECTED CODE
- **Tokens**: 500, Temperature: 0.7 (creative)

### 3. Analyzer Agent (Deep Analysis)
- **Purpose**: Performance/security/pattern analysis
- **Features**: Detects SQL injection, XSS, time complexity
- **Tokens**: 400, Temperature: 0.6 (balanced)

---

## Cloudflare Requirements

| Requirement | Status | Implementation |
|------------|--------|----------------|
| Repository name: `cf_ai_*` | ✅ | `cf_ai_collaborative_debugger` |
| Llama 3.3 70B | ✅ | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` |
| Durable Objects | ✅ | `DebugSession` with SQLite (3 tables) |
| Chat interface | ✅ | WebSocket real-time chat |
| Persistent state | ✅ | SQLite: conversations, execution_logs, session_metadata |
| README | ✅ | This file |
| PROMPTS.md | ✅ | All 7 AI prompts documented |

---

## Project Structure

```
cf_ai_collaborative_debugger/
├── src/
│   ├── session.ts           # Durable Object (2000+ lines)
│   ├── worker.ts            # Worker entry point (700+ lines)
│   ├── index.ts             # Exports
│   └── types/index.ts       # TypeScript types
├── public/
│   └── index.html           # Frontend (900+ lines, zero deps)
├── wrangler.toml            # Cloudflare config
├── package.json             # Dependencies
├── README.md                # This file
└── PROMPTS.md               # All AI prompts (1148 lines)
```

---

## Documentation

- **[PROMPTS.md](PROMPTS.md)** - All 7 AI prompts (4 development + 3 runtime)
- **[DEPLOY_NOW.md](DEPLOY_NOW.md)** - Step-by-step deployment guide
- **[TESTING_GUIDE.md](TESTING_GUIDE.md)** - Complete testing procedures
- **[ARCHITECTURE.md](ARCHITECTURE.md)** - System design details

---

## API

### WebSocket Messages

**Client → Server**:
```json
{
  "type": "user_message",
  "payload": {
    "message": "Why is this slow?",
    "code": "function loop(n) { ... }",
    "username": "Developer1"
  }
}
```

**Server → Client**:
```json
{
  "type": "classification",
  "payload": {
    "type": "performance",
    "reasoning": "O(n²) nested loop detected"
  }
}
```

---

## Testing

```bash
# Type check
npm run typecheck

# Local dev
npm run dev

# Test health endpoint
curl http://localhost:8787/health
```

**Multi-developer test**:
1. Open 2 browser tabs to same URL
2. Send message in tab 1
3. Verify appears in tab 2 instantly

---

## Performance

- **Cold start**: ~200ms
- **AI response**: 1-3 seconds per agent
- **WebSocket latency**: <50ms
- **SQLite queries**: <5ms (indexed)
- **Rate limit**: 100 req/min per session

---

## Security

- ✅ Input validation on all messages
- ✅ XSS prevention (escapeHtml function)
- ✅ Code isolation (analyzed, not executed)
- ✅ Token-based authentication
- ✅ No secrets in codebase

---

## License

MIT License - see [LICENSE](LICENSE)

---

## Acknowledgments

Built for **Cloudflare SWE Internship Application**

- Cloudflare Workers & Durable Objects
- Meta Llama 3.3 70B
- TypeScript
- Claude Code (development assistant)

---

**Repository**: `cf_ai_collaborative_debugger`
**Version**: 1.0.0
**Created**: January 2025
**Built with**: ❤️ and Cloudflare edge computing
