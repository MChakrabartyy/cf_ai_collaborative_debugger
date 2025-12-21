# Project Structure

This document provides a detailed overview of the file structure and architecture of the CF AI Collaborative Debugger.

## Directory Tree

```
cf_ai_collaborative_debugger/
├── .gitignore                      # Git ignore patterns
├── .prettierrc                     # Prettier code formatting config
├── build.js                        # esbuild build script
├── eslint.config.js                # ESLint configuration
├── package.json                    # Project dependencies and scripts
├── tsconfig.json                   # TypeScript compiler configuration
├── wrangler.toml                   # Cloudflare Workers configuration
├── PROMPTS.md                      # AI prompts documentation
├── README.md                       # Project documentation
├── STRUCTURE.md                    # This file
│
├── src/                            # Source code
│   ├── index.ts                    # Main Worker entry point
│   │
│   ├── types/                      # TypeScript type definitions
│   │   └── index.ts                # All type definitions
│   │
│   ├── durable-objects/            # Durable Object implementations
│   │   └── DebuggingSession.ts     # Main session coordinator
│   │
│   ├── ai/                         # AI service layer
│   │   └── AIService.ts            # Llama 3.3 integration
│   │
│   ├── utils/                      # Utility modules
│   │   └── DatabaseService.ts      # SQLite operations
│   │
│   └── frontend/                   # Frontend application (to be implemented)
│       ├── components/             # React components
│       ├── hooks/                  # Custom React hooks
│       └── styles/                 # CSS/styling files
│
├── public/                         # Static assets
│
└── dist/                           # Build output (generated)
    └── index.js                    # Bundled Worker code
```

## File Descriptions

### Root Configuration Files

#### [wrangler.toml](wrangler.toml)
Cloudflare Workers configuration file that defines:
- Worker name and main entry point
- Durable Objects bindings and migrations
- Workers AI binding
- Development server settings
- Environment-specific configurations

**Key sections**:
- `[[durable_objects.bindings]]`: Binds DebuggingSession Durable Object
- `[[migrations]]`: Configures SQLite storage for Durable Objects
- `[ai]`: Binds Workers AI for Llama 3.3 access

#### [package.json](package.json)
npm package configuration with:
- Project metadata
- Dependencies (Cloudflare Workers types, React, etc.)
- DevDependencies (TypeScript, build tools, linting)
- Scripts for development, building, and deployment

**Key dependencies**:
- `@cloudflare/workers-types`: TypeScript types for Workers
- `@cloudflare/ai`: Workers AI client library
- `hono`: Lightweight web framework (optional)
- `react`: Frontend framework

#### [tsconfig.json](tsconfig.json)
TypeScript compiler configuration with strictest settings:
- Target: ES2022
- Module: ES2022
- Strict mode enabled with all strict checks
- Path mapping for clean imports (`@/`, `@types/`, `@utils/`)

#### [build.js](build.js)
esbuild configuration for bundling:
- Entry point: `src/index.ts`
- Output: `dist/index.js`
- Format: ESM (ES Modules)
- Platform: browser (for Workers runtime)
- Minification in production

### Source Files

#### [src/index.ts](src/index.ts)
Main Worker entry point that handles:
- HTTP request routing
- WebSocket upgrade requests
- Session creation and management
- CORS headers
- Static file serving
- Health check endpoint

**Exports**:
- `default`: Worker fetch handler
- `DebuggingSession`: Durable Object class

#### [src/types/index.ts](src/types/index.ts)
Comprehensive TypeScript type definitions:

**Core Types**:
- `Env`: Worker environment bindings
- `SessionMetadata`: Session information
- `Client`: Connected client data
- `ChatMessage`: Chat message structure
- `CodeSnippet`: Shared code data
- `IssueClassification`: AI classification result
- `AIAnalysis`: Complete AI analysis

**WebSocket Message Types**:
- `WebSocketMessage`: Base message structure
- `JoinPayload`, `ChatPayload`, `CodePayload`, etc.

**Database Types**:
- `DBSession`, `DBClient`, `DBMessage`, etc.

#### [src/durable-objects/DebuggingSession.ts](src/durable-objects/DebuggingSession.ts)
Durable Object implementation that manages:

**State**:
- Connected WebSocket clients
- Session metadata
- Database connection
- AI service instance

**Responsibilities**:
- WebSocket connection handling
- Message routing and broadcasting
- Client join/leave events
- Code sharing coordination
- AI analysis triggering
- Database persistence

**Key Methods**:
- `fetch()`: Handles incoming requests
- `initialize()`: Sets up database and session
- `handleWebSocket()`: WebSocket upgrade handling
- `handleWebSocketMessage()`: Message routing
- `broadcast()`: Send to all clients

#### [src/ai/AIService.ts](src/ai/AIService.ts)
AI service for Llama 3.3 70B integration:

**Main Method**:
- `analyzeCode()`: Complete code analysis pipeline

**Analysis Steps**:
1. `classifyIssue()`: Categorize and assess severity
2. `generateStepByStepFix()`: Create fix instructions
3. `generateExplanation()`: Explain the issue
4. `generateExecutionTrace()`: Trace execution (runtime/logic errors)

**Prompt Management**:
- Structured prompts for each analysis type
- JSON response parsing with fallbacks
- Temperature and token configuration

#### [src/utils/DatabaseService.ts](src/utils/DatabaseService.ts)
SQLite database operations wrapper:

**Table Management**:
- `initializeTables()`: Create schema and indexes

**Session Operations**:
- `createSession()`: Initialize new session
- `getSession()`: Retrieve session metadata
- `updateSessionActivity()`: Update last activity timestamp

**Data Operations**:
- `addClient()`, `addMessage()`, `addCodeSnippet()`, `addAnalysis()`
- `getMessages()`, `getCodeSnippet()`, `getAnalyses()`

**Schema**:
- sessions, clients, messages, code_snippets, analyses tables
- Foreign key relationships
- Indexes for performance

### Documentation Files

#### [README.md](README.md)
Comprehensive project documentation:
- Features and architecture overview
- Local development setup
- Production deployment guide
- Complete API documentation (REST + WebSocket)
- Database schema
- Troubleshooting guide

#### [PROMPTS.md](PROMPTS.md)
AI prompts documentation (required by internship):
- All 5 prompt templates
- System and user prompts
- Expected response formats
- Parameters and configuration
- Model information

#### [STRUCTURE.md](STRUCTURE.md)
This file - detailed project structure documentation.

## Data Flow

### Session Creation Flow
```
Client → Worker → Durable Object
  1. POST /api/session/create
  2. Generate session ID
  3. Create Durable Object stub
  4. Initialize database
  5. Return session ID + WebSocket URL
```

### WebSocket Connection Flow
```
Client → Worker → Durable Object
  1. Upgrade to WebSocket
  2. Connect to Durable Object
  3. Client sends 'join' message
  4. Store client in memory + database
  5. Broadcast join notification
```

### Code Analysis Flow
```
Client → Durable Object → AI Service → Database
  1. Client sends code snippet
  2. Store in database
  3. Broadcast to all clients
  4. Trigger AI analysis
  5. AI classifies issue
  6. AI generates fix steps
  7. AI generates explanation
  8. Store analysis in database
  9. Broadcast analysis to clients
```

### Message Broadcasting Flow
```
Durable Object → All Connected Clients
  1. Receive message from one client
  2. Store in database
  3. Iterate through connected clients
  4. Send message to each WebSocket
  5. Handle send failures gracefully
```

## Extension Points

### Adding New AI Features
1. Add new method to `AIService`
2. Document prompt in `PROMPTS.md`
3. Update types in `src/types/index.ts`
4. Add database storage if needed
5. Trigger from `DebuggingSession`

### Adding New WebSocket Message Types
1. Add type to `WebSocketMessage` union
2. Create payload interface
3. Add handler in `DebuggingSession.handleWebSocketMessage()`
4. Update frontend to send/receive new type

### Adding New Database Tables
1. Add schema in `DatabaseService.initializeTables()`
2. Create type definitions
3. Add CRUD methods to `DatabaseService`
4. Update Durable Object to use new table

## Best Practices

### TypeScript
- Use strict mode (all strict checks enabled)
- Define explicit return types for public APIs
- Use type guards for runtime validation
- Prefer interfaces over types for objects

### Error Handling
- Always wrap WebSocket operations in try-catch
- Provide fallback values for AI parsing failures
- Log errors but don't expose internal details to clients
- Gracefully handle client disconnections

### Performance
- Use database indexes on frequently queried columns
- Limit query results (messages, analyses)
- Broadcast messages efficiently
- Clean up disconnected clients

### Security
- Validate all WebSocket messages
- Never execute user code
- Sanitize database inputs
- Implement rate limiting (future)

## Next Steps

To complete the project:

1. **Frontend Development**
   - Create React app in `src/frontend/`
   - Implement Monaco code editor
   - Build chat interface
   - Display AI analysis results

2. **Testing**
   - Add unit tests for AIService
   - Add integration tests for WebSocket
   - Test Durable Object persistence

3. **Production Hardening**
   - Add authentication
   - Implement rate limiting
   - Add session expiration
   - Monitor and logging

4. **Documentation**
   - API examples
   - Frontend usage guide
   - Deployment checklist

## Resources

- [Cloudflare Workers Docs](https://developers.cloudflare.com/workers/)
- [Durable Objects Guide](https://developers.cloudflare.com/durable-objects/)
- [Workers AI Documentation](https://developers.cloudflare.com/workers-ai/)
- [WebSocket API](https://developers.cloudflare.com/workers/runtime-apis/websockets/)

---

Last Updated: 2025-01-15
Version: 1.0.0
