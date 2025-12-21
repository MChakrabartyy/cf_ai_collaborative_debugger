/**
 * DebugSession Durable Object
 *
 * Core session coordinator for collaborative debugging.
 * Manages WebSocket connections, SQLite storage, and AI agent orchestration.
 *
 * Features:
 * - WebSocket Hibernation API for efficient connection handling
 * - SQLite persistence for conversation history and execution logs
 * - Three AI agents: Router, Executor, Analyzer
 * - Real-time broadcasting to all connected clients
 * - Graceful error handling and recovery
 * - Session state persistence across hibernation
 */

import { DurableObject } from 'cloudflare:workers';

interface Env {
  AI: Ai;
  DEBUG_SESSION: DurableObjectNamespace;
}

interface MessageData {
  type: 'user_message' | 'code_update' | 'execute_code' | 'get_history' | 'ping';
  payload: {
    message?: string;
    code?: string;
    language?: string;
    username?: string;
    analysisType?: 'performance' | 'security' | 'patterns';
  };
  timestamp?: number;
}

interface RouterResponse {
  type: 'logic_error' | 'performance' | 'security' | 'syntax' | 'environment';
  reasoning: string;
}

interface BroadcastMessage {
  type: string;
  payload: unknown;
  timestamp: number;
  from?: string;
}

export class DebugSession extends DurableObject<Env> {
  private clients: Set<WebSocket>;
  private currentCode: string;
  private sessionStartTime: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.clients = new Set();
    this.currentCode = '';
    this.sessionStartTime = Date.now();

    // Initialize database schema on first load
    this.ctx.blockConcurrencyWhile(async () => {
      await this.initializeSchema();
      await this.loadSessionState();
    });
  }

  /**
   * Initialize SQLite database schema
   * Creates tables for conversations, execution logs, and session metadata
   */
  private async initializeSchema(): Promise<void> {
    try {
      // Conversations table: stores all chat messages and AI responses
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          speaker TEXT NOT NULL,
          message TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          type TEXT NOT NULL,
          code_snapshot TEXT
        )
      `);

      // Execution logs table: stores code execution attempts and traces
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS execution_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL,
          language TEXT DEFAULT 'javascript',
          error TEXT,
          trace TEXT,
          timestamp INTEGER NOT NULL,
          success INTEGER DEFAULT 0
        )
      `);

      // Session metadata table: key-value store for session state
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS session_metadata (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);

      // Create indexes for performance
      this.ctx.storage.sql.exec(`
        CREATE INDEX IF NOT EXISTS idx_conversations_timestamp
        ON conversations(timestamp DESC)
      `);

      this.ctx.storage.sql.exec(`
        CREATE INDEX IF NOT EXISTS idx_execution_logs_timestamp
        ON execution_logs(timestamp DESC)
      `);

      // Database schema initialized successfully
    } catch (error) {
      console.error('[DebugSession] Failed to initialize schema:', error);
      // Don't throw - allow DO to continue with degraded functionality
    }
  }

  /**
   * Load session state from storage after hibernation
   */
  private async loadSessionState(): Promise<void> {
    try {
      // Load current code from metadata
      const codeResult = this.ctx.storage.sql.exec<{ value: string }>(
        `SELECT value FROM session_metadata WHERE key = 'current_code' LIMIT 1`
      );
      const codeRow = codeResult.toArray()[0];
      if (codeRow) {
        this.currentCode = codeRow.value;
      }

      // Update session start time if not set
      const startTimeResult = this.ctx.storage.sql.exec<{ value: string }>(
        `SELECT value FROM session_metadata WHERE key = 'session_start_time' LIMIT 1`
      );
      const startTimeRow = startTimeResult.toArray()[0];
      if (!startTimeRow) {
        await this.updateMetadata('session_start_time', this.sessionStartTime.toString());
      } else {
        this.sessionStartTime = parseInt(startTimeRow.value, 10);
      }

      // Check if conversation history needs compression
      const countResult = this.ctx.storage.sql.exec<{ count: number }>(
        `SELECT COUNT(*) as count FROM conversations`
      );
      const count = countResult.toArray()[0]?.count ?? 0;

      if (count > 500) {
        await this.compressConversationHistory();
      }

      // Session state loaded successfully
    } catch (error) {
      console.error('[DebugSession] Failed to load session state:', error);
    }
  }

  /**
   * Compress conversation history by keeping recent messages and summaries
   */
  private async compressConversationHistory(): Promise<void> {
    try {
      // Keep last 200 messages, delete older ones
      this.ctx.storage.sql.exec(`
        DELETE FROM conversations
        WHERE id NOT IN (
          SELECT id FROM conversations
          ORDER BY timestamp DESC
          LIMIT 200
        )
      `);

      // Update metadata
      await this.updateMetadata('last_compression', Date.now().toString());

      // Conversation history compressed
    } catch (error) {
      console.error('[DebugSession] Failed to compress history:', error);
    }
  }

  /**
   * Update session metadata key-value store
   */
  private async updateMetadata(key: string, value: string): Promise<void> {
    try {
      this.ctx.storage.sql.exec(
        `INSERT OR REPLACE INTO session_metadata (key, value, updated_at) VALUES (?, ?, ?)`,
        key,
        value,
        Date.now()
      );
    } catch (error) {
      console.error(`[DebugSession] Failed to update metadata ${key}:`, error);
    }
  }

  /**
   * WebSocket message handler (Hibernation API)
   * Called when a client sends a message
   */
  async webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): Promise<void> {
    try {
      const messageStr = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const data: MessageData = JSON.parse(messageStr);

      // Message received, type: data.type

      await this.handleMessage(data, ws);
    } catch (error) {
      console.error('[DebugSession] Error handling WebSocket message:', error);

      // Send error to client
      this.sendToClient(ws, {
        type: 'error',
        payload: {
          message: 'Failed to process message',
          error: error instanceof Error ? error.message : 'Unknown error',
        },
        timestamp: Date.now(),
      });
    }
  }

  /**
   * WebSocket close handler (Hibernation API)
   * Called when a client disconnects
   */
  async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean): Promise<void> {
    // Client disconnected

    this.clients.delete(ws);

    // Update metadata
    await this.updateMetadata('client_count', this.clients.size.toString());

    // Broadcast disconnect notification
    this.broadcastToClients({
      type: 'system',
      payload: {
        message: `A developer left the session (${this.clients.size} connected)`,
      },
      timestamp: Date.now(),
    });
  }

  /**
   * WebSocket error handler (Hibernation API)
   */
  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error('[DebugSession] WebSocket error:', error);

    // Clean up client
    this.clients.delete(ws);
    await this.updateMetadata('client_count', this.clients.size.toString());
  }

  /**
   * Route and handle different message types
   */
  private async handleMessage(data: MessageData, client: WebSocket): Promise<void> {
    const username = data.payload.username || 'Anonymous';

    switch (data.type) {
      case 'user_message':
        await this.handleUserMessage(data, client, username);
        break;

      case 'code_update':
        await this.handleCodeUpdate(data, client, username);
        break;

      case 'execute_code':
        await this.handleExecuteCode(data, client, username);
        break;

      case 'get_history':
        await this.handleGetHistory(client);
        break;

      case 'ping':
        this.sendToClient(client, {
          type: 'pong',
          payload: {},
          timestamp: Date.now(),
        });
        break;

      default:
        this.sendToClient(client, {
          type: 'error',
          payload: { message: `Unknown message type: ${data.type}` },
          timestamp: Date.now(),
        });
    }
  }

  /**
   * Handle user chat message
   * Stores message, routes to AI agents, and broadcasts response
   */
  private async handleUserMessage(data: MessageData, client: WebSocket, username: string): Promise<void> {
    const message = data.payload.message || '';
    const code = data.payload.code || this.currentCode;

    // Store user message
    await this.storeConversation(username, message, 'user_message', code);

    // Broadcast user message to all clients
    this.broadcastToClients({
      type: 'user_message',
      payload: {
        username,
        message,
        code: code ? true : false,
      },
      timestamp: Date.now(),
      from: username,
    });

    // Route to AI agent if code is present
    if (code && code.trim().length > 0) {
      try {
        // Step 1: Router Agent classifies the issue
        this.sendToClient(client, {
          type: 'ai_status',
          payload: { status: 'Analyzing issue type...' },
          timestamp: Date.now(),
        });

        const classification = await this.callRouterAgent(message, code);

        // Store classification
        await this.storeConversation('AI_Router', JSON.stringify(classification), 'classification', code);

        // Broadcast classification
        this.broadcastToClients({
          type: 'classification',
          payload: classification,
          timestamp: Date.now(),
          from: 'AI_Router',
        });

        // Step 2: Executor Agent provides fixes
        this.sendToClient(client, {
          type: 'ai_status',
          payload: { status: 'Generating solution...' },
          timestamp: Date.now(),
        });

        const solution = await this.callExecutorAgent(code, JSON.stringify(classification));

        // Store solution
        await this.storeConversation('AI_Executor', solution, 'solution', code);

        // Broadcast solution
        this.broadcastToClients({
          type: 'solution',
          payload: {
            classification,
            solution,
          },
          timestamp: Date.now(),
          from: 'AI_Executor',
        });

      } catch (error) {
        console.error('[DebugSession] AI routing failed:', error);

        this.broadcastToClients({
          type: 'error',
          payload: {
            message: 'AI analysis failed',
            error: error instanceof Error ? error.message : 'Unknown error',
          },
          timestamp: Date.now(),
        });
      }
    }
  }

  /**
   * Handle code update from client
   */
  private async handleCodeUpdate(data: MessageData, client: WebSocket, username: string): Promise<void> {
    const code = data.payload.code || '';
    const language = data.payload.language || 'javascript';

    // Update current code
    this.currentCode = code;

    // Store in metadata
    await this.updateMetadata('current_code', code);
    await this.updateMetadata('current_language', language);

    // Store in conversation history
    await this.storeConversation(username, `Updated code (${language})`, 'code_update', code);

    // Broadcast code update
    this.broadcastToClients({
      type: 'code_update',
      payload: {
        username,
        code,
        language,
      },
      timestamp: Date.now(),
      from: username,
    });
  }

  /**
   * Handle code execution request
   * Simulates execution and captures errors for analysis
   */
  private async handleExecuteCode(data: MessageData, client: WebSocket, username: string): Promise<void> {
    const code = data.payload.code || this.currentCode;
    const language = data.payload.language || 'javascript';

    // Store execution attempt
    let error: string | null = null;
    let trace: string | null = null;
    let success = 0;

    try {
      // Simulate code execution analysis
      // Note: We don't actually execute user code for security reasons
      // Instead, we analyze it with AI for potential issues

      this.sendToClient(client, {
        type: 'execution_status',
        payload: { status: 'Analyzing code for potential issues...' },
        timestamp: Date.now(),
      });

      // Use Analyzer Agent to check for issues
      const analysis = await this.callAnalyzerAgent(code, 'security');

      // Store execution log
      await this.storeExecutionLog(code, language, null, analysis, 1);

      // Broadcast execution result
      this.broadcastToClients({
        type: 'execution_result',
        payload: {
          username,
          code,
          language,
          analysis,
          success: true,
        },
        timestamp: Date.now(),
        from: username,
      });

    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      const errorTrace = error instanceof Error ? error.stack || '' : '';

      // Store failed execution
      await this.storeExecutionLog(code, language, errorMsg, errorTrace, 0);

      // Broadcast error
      this.broadcastToClients({
        type: 'execution_error',
        payload: {
          username,
          code,
          error: errorMsg,
          trace: errorTrace,
        },
        timestamp: Date.now(),
        from: username,
      });
    }
  }

  /**
   * Handle request for conversation history
   */
  private async handleGetHistory(client: WebSocket): Promise<void> {
    try {
      // Get last 50 messages
      const result = this.ctx.storage.sql.exec<{
        id: number;
        speaker: string;
        message: string;
        timestamp: number;
        type: string;
        code_snapshot: string | null;
      }>(
        `SELECT id, speaker, message, timestamp, type, code_snapshot
         FROM conversations
         ORDER BY timestamp DESC
         LIMIT 50`
      );

      const history = result.toArray().reverse(); // Reverse to chronological order

      this.sendToClient(client, {
        type: 'history',
        payload: { history },
        timestamp: Date.now(),
      });

    } catch (error) {
      console.error('[DebugSession] Failed to retrieve history:', error);

      this.sendToClient(client, {
        type: 'error',
        payload: {
          message: 'Failed to retrieve history',
          error: error instanceof Error ? error.message : 'Unknown error',
        },
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Router Agent: Classify the issue type
   * Uses Llama 3.3 to determine issue category
   */
  private async callRouterAgent(message: string, code: string): Promise<RouterResponse> {
    try {
      const response = await this.env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
        messages: [
          {
            role: 'system',
            content: `You are an expert code issue classifier. Analyze the code and user's question to classify the issue type.

Classify into ONE of these categories:
- logic_error: Bug in code logic, incorrect algorithm, or wrong control flow
- performance: Slow execution, inefficient algorithms, or resource waste
- security: Vulnerabilities, unsafe operations, or potential exploits
- syntax: Syntax errors, type errors, or compilation issues
- environment: Missing dependencies, configuration issues, or runtime environment problems

Respond ONLY with valid JSON in this exact format:
{
  "type": "category_here",
  "reasoning": "brief explanation why"
}`,
          },
          {
            role: 'user',
            content: `User question: ${message}

Code:
\`\`\`
${code}
\`\`\`

Classify this issue and respond with JSON only.`,
          },
        ],
        max_tokens: 150,
        temperature: 0.3, // Lower temperature for more deterministic classification
      });

      // Extract JSON from response
      const responseText = (response as { response?: string }).response || JSON.stringify(response);
      const jsonMatch = responseText.match(/\{[\s\S]*?\}/);

      if (!jsonMatch) {
        throw new Error('No JSON found in Router Agent response');
      }

      const parsed: RouterResponse = JSON.parse(jsonMatch[0]);

      // Validate response
      const validTypes = ['logic_error', 'performance', 'security', 'syntax', 'environment'];
      if (!validTypes.includes(parsed.type)) {
        throw new Error(`Invalid issue type: ${parsed.type}`);
      }

      // Classification complete
      return parsed;

    } catch (error) {
      console.error('[RouterAgent] Error:', error);

      // Return default classification on error
      return {
        type: 'logic_error',
        reasoning: 'Failed to classify issue automatically. Defaulting to logic error.',
      };
    }
  }

  /**
   * Executor Agent: Provide step-by-step fixes
   * Uses Llama 3.3 to generate detailed solution
   */
  private async callExecutorAgent(code: string, context: string): Promise<string> {
    try {
      const response = await this.env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
        messages: [
          {
            role: 'system',
            content: `You are an expert debugging assistant. Provide clear, actionable solutions to code issues.

Your response should include:
1. ROOT CAUSE: Explain what's wrong and why
2. STEP-BY-STEP FIX: Numbered steps to resolve the issue
3. CORRECTED CODE: Show the fixed code snippet
4. PREVENTION: Tips to avoid this issue in the future

Format your response clearly with headers and numbered steps.`,
          },
          {
            role: 'user',
            content: `Issue Classification: ${context}

Buggy Code:
\`\`\`
${code}
\`\`\`

Provide a complete solution with root cause analysis, step-by-step fix, and corrected code.`,
          },
        ],
        max_tokens: 500,
        temperature: 0.7,
      });

      const responseText = (response as { response?: string }).response || JSON.stringify(response);

      // Solution generated
      return responseText.trim();

    } catch (error) {
      console.error('[ExecutorAgent] Error:', error);
      throw new Error(`Executor Agent failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Analyzer Agent: Analyze code for performance, security, or patterns
   * Uses Llama 3.3 to provide specific insights
   */
  private async callAnalyzerAgent(
    code: string,
    analysisType: 'performance' | 'security' | 'patterns'
  ): Promise<string> {
    try {
      const prompts = {
        performance: `Analyze this code for performance issues. Focus on:
- Time complexity (O notation)
- Space complexity
- Inefficient operations (e.g., unnecessary loops, redundant calculations)
- Potential bottlenecks
Provide specific line numbers and actionable improvements.`,

        security: `Analyze this code for security vulnerabilities. Check for:
- Injection vulnerabilities (SQL, XSS, command injection)
- Unsafe operations (eval, unsafe parsing)
- Authentication/authorization issues
- Data exposure risks
Cite specific line numbers and severity levels.`,

        patterns: `Analyze this code for design patterns and best practices. Evaluate:
- Code organization and structure
- SOLID principles adherence
- Design pattern usage (or lack thereof)
- Maintainability concerns
Suggest specific improvements with examples.`,
      };

      const response = await this.env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
        messages: [
          {
            role: 'system',
            content: `You are an expert code reviewer specializing in ${analysisType} analysis.

${prompts[analysisType]}

Provide specific, actionable insights. Reference line numbers when possible.`,
          },
          {
            role: 'user',
            content: `Analyze this code:

\`\`\`
${code}
\`\`\`

Provide detailed ${analysisType} analysis.`,
          },
        ],
        max_tokens: 400,
        temperature: 0.6,
      });

      const responseText = (response as { response?: string }).response || JSON.stringify(response);

      // Analysis complete
      return responseText.trim();

    } catch (error) {
      console.error('[AnalyzerAgent] Error:', error);
      throw new Error(`Analyzer Agent failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Store conversation message in SQLite
   */
  private async storeConversation(
    speaker: string,
    message: string,
    type: string,
    codeSnapshot?: string
  ): Promise<void> {
    try {
      this.ctx.storage.sql.exec(
        `INSERT INTO conversations (speaker, message, timestamp, type, code_snapshot)
         VALUES (?, ?, ?, ?, ?)`,
        speaker,
        message,
        Date.now(),
        type,
        codeSnapshot || null
      );
    } catch (error) {
      console.error('[DebugSession] Failed to store conversation:', error);
      // Don't throw - continue operation even if storage fails
    }
  }

  /**
   * Store execution log in SQLite
   */
  private async storeExecutionLog(
    code: string,
    language: string,
    error: string | null,
    trace: string | null,
    success: number
  ): Promise<void> {
    try {
      this.ctx.storage.sql.exec(
        `INSERT INTO execution_logs (code, language, error, trace, timestamp, success)
         VALUES (?, ?, ?, ?, ?, ?)`,
        code,
        language,
        error,
        trace,
        Date.now(),
        success
      );
    } catch (error) {
      console.error('[DebugSession] Failed to store execution log:', error);
    }
  }

  /**
   * Broadcast message to all connected clients
   */
  private broadcastToClients(message: BroadcastMessage): void {
    const messageStr = JSON.stringify(message);

    for (const client of this.clients) {
      try {
        client.send(messageStr);
      } catch (error) {
        console.error('[DebugSession] Failed to send to client:', error);
        // Remove client if send fails
        this.clients.delete(client);
      }
    }
  }

  /**
   * Send message to a specific client
   */
  private sendToClient(client: WebSocket, message: BroadcastMessage): void {
    try {
      client.send(JSON.stringify(message));
    } catch (error) {
      console.error('[DebugSession] Failed to send to client:', error);
      this.clients.delete(client);
    }
  }

  /**
   * Fetch handler for HTTP requests and WebSocket upgrades
   */
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Handle WebSocket upgrade
    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      // Accept WebSocket with hibernation
      this.ctx.acceptWebSocket(server);
      this.clients.add(server);

      // Update metadata
      await this.updateMetadata('client_count', this.clients.size.toString());

      // Send welcome message
      this.sendToClient(server, {
        type: 'connected',
        payload: {
          message: `Connected to debug session (${this.clients.size} developers online)`,
          sessionStartTime: this.sessionStartTime,
        },
        timestamp: Date.now(),
      });

      // Broadcast new connection
      this.broadcastToClients({
        type: 'system',
        payload: {
          message: `A developer joined the session (${this.clients.size} connected)`,
        },
        timestamp: Date.now(),
      });

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    }

    // REST API endpoints
    if (url.pathname === '/stats') {
      try {
        const conversationCount = this.ctx.storage.sql.exec<{ count: number }>(
          `SELECT COUNT(*) as count FROM conversations`
        ).toArray()[0]?.count ?? 0;

        const executionCount = this.ctx.storage.sql.exec<{ count: number }>(
          `SELECT COUNT(*) as count FROM execution_logs`
        ).toArray()[0]?.count ?? 0;

        return new Response(
          JSON.stringify({
            connectedClients: this.clients.size,
            conversationCount,
            executionCount,
            currentCode: this.currentCode ? true : false,
            sessionStartTime: this.sessionStartTime,
            uptime: Date.now() - this.sessionStartTime,
          }),
          {
            headers: { 'Content-Type': 'application/json' },
          }
        );
      } catch (error) {
        return new Response(
          JSON.stringify({ error: 'Failed to retrieve stats' }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }

    return new Response('Not Found', { status: 404 });
  }
}
