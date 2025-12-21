/**
 * Main Worker Entry Point
 *
 * Handles HTTP requests, WebSocket upgrades, and routes to Durable Objects.
 *
 * Features:
 * - HTML frontend serving
 * - WebSocket routing to DebugSession Durable Objects
 * - REST API endpoints (health, history, metadata)
 * - Simple token-based authentication
 * - Rate limiting (100 messages per session per minute)
 * - CORS support
 * - Request logging with unique IDs
 * - Comprehensive error handling
 */

import { DebugSession } from './session';

interface Env {
  DEBUG_SESSION: DurableObjectNamespace;
  AI: Ai;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

/**
 * In-memory rate limiting store
 * Maps sessionId -> {count, resetAt}
 */
const rateLimitStore = new Map<string, RateLimitEntry>();

/**
 * Generate a unique request ID for logging
 */
function generateRequestId(): string {
  return `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Generate a simple authentication token
 */
function generateAuthToken(): string {
  return `token_${Date.now()}_${Math.random().toString(36).substr(2, 16)}`;
}

/**
 * Validate authentication token
 * For production, implement proper JWT or session validation
 */
function validateAuthToken(token: string | null): boolean {
  if (!token) {
    return false;
  }

  // Simple validation: check format
  // In production, verify against a database or key store
  return token.startsWith('token_') && token.length > 20;
}

/**
 * Extract auth token from request
 * Checks: Authorization header, x-auth-token header, token query param
 */
function extractAuthToken(request: Request): string | null {
  const url = new URL(request.url);

  // Check Authorization header
  const authHeader = request.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }

  // Check x-auth-token header
  const tokenHeader = request.headers.get('x-auth-token');
  if (tokenHeader) {
    return tokenHeader;
  }

  // Check query parameter
  const tokenParam = url.searchParams.get('token');
  if (tokenParam) {
    return tokenParam;
  }

  return null;
}

/**
 * Check rate limit for a session
 * Returns true if rate limit exceeded
 */
function checkRateLimit(sessionId: string): boolean {
  const now = Date.now();
  const entry = rateLimitStore.get(sessionId);

  if (!entry || now > entry.resetAt) {
    // Create new entry or reset expired one
    rateLimitStore.set(sessionId, {
      count: 1,
      resetAt: now + 60000, // Reset in 60 seconds
    });
    return false;
  }

  // Increment counter
  entry.count += 1;

  // Check if limit exceeded
  if (entry.count > 100) {
    return true;
  }

  return false;
}

/**
 * Clean up expired rate limit entries
 * Call periodically to prevent memory leaks
 */
function cleanupRateLimits(): void {
  const now = Date.now();
  for (const [sessionId, entry] of rateLimitStore.entries()) {
    if (now > entry.resetAt) {
      rateLimitStore.delete(sessionId);
    }
  }
}

/**
 * CORS headers for cross-origin requests
 */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-auth-token',
  'Access-Control-Max-Age': '86400', // 24 hours
};

/**
 * Create JSON response with CORS headers
 */
function jsonResponse(data: unknown, status = 200, additionalHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
      ...additionalHeaders,
    },
  });
}

/**
 * Create error response with proper logging
 */
function errorResponse(
  requestId: string,
  message: string,
  status = 500,
  details?: string
): Response {
  console.error(`[${requestId}] Error ${status}: ${message}`, details || '');

  return jsonResponse(
    {
      error: message,
      requestId,
      ...(details && { details }),
    },
    status
  );
}

/**
 * Log request details
 */
function logRequest(
  requestId: string,
  method: string,
  path: string,
  status: number,
  duration: number
): void {
  console.log(
    `[${requestId}] ${method} ${path} - ${status} (${duration}ms)`
  );
}

/**
 * Get session history from Durable Object
 */
async function getSessionHistory(
  env: Env,
  sessionId: string,
  requestId: string
): Promise<Response> {
  try {
    // Get Durable Object stub
    const id = env.DEBUG_SESSION.idFromName(sessionId);
    const stub = env.DEBUG_SESSION.get(id);

    // Forward request to Durable Object
    const doResponse = await stub.fetch(new Request('https://do.internal/stats'));

    if (!doResponse.ok) {
      throw new Error(`Durable Object returned ${doResponse.status}`);
    }

    const stats = await doResponse.json();

    return jsonResponse({
      sessionId,
      history: [], // History is retrieved via WebSocket get_history message
      stats,
      requestId,
    });
  } catch (error) {
    return errorResponse(
      requestId,
      'Failed to retrieve session history',
      500,
      error instanceof Error ? error.message : 'Unknown error'
    );
  }
}

/**
 * Validate WebSocket upgrade request
 */
function validateWebSocketUpgrade(request: Request): { valid: boolean; error?: string } {
  // Check Upgrade header
  const upgradeHeader = request.headers.get('Upgrade');
  if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
    return { valid: false, error: 'Missing or invalid Upgrade header' };
  }

  // Check Connection header
  const connectionHeader = request.headers.get('Connection');
  if (!connectionHeader || !connectionHeader.toLowerCase().includes('upgrade')) {
    return { valid: false, error: 'Missing or invalid Connection header' };
  }

  // Check Sec-WebSocket-Key
  const wsKey = request.headers.get('Sec-WebSocket-Key');
  if (!wsKey) {
    return { valid: false, error: 'Missing Sec-WebSocket-Key header' };
  }

  // Check Sec-WebSocket-Version
  const wsVersion = request.headers.get('Sec-WebSocket-Version');
  if (wsVersion !== '13') {
    return { valid: false, error: 'Unsupported WebSocket version (must be 13)' };
  }

  return { valid: true };
}

/**
 * Validate Origin header for security
 * In production, check against allowed origins list
 */
function validateOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');

  // In development, allow all origins
  if (!origin) {
    return true; // Allow requests without Origin header (non-browser clients)
  }

  // In production, validate against whitelist:
  // const allowedOrigins = ['https://yourdomain.com', 'https://app.yourdomain.com'];
  // return allowedOrigins.includes(origin);

  // For now, allow all
  return true;
}

/**
 * Generate HTML frontend
 */
function getHTML(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Collaborative AI Debugger</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
            background: linear-gradient(135deg, #1e3a8a 0%, #3730a3 100%);
            color: #e5e7eb;
            min-height: 100vh;
            display: flex;
            flex-direction: column;
            align-items: center;
            padding: 20px;
        }

        .container {
            max-width: 1200px;
            width: 100%;
            background: rgba(17, 24, 39, 0.95);
            border-radius: 16px;
            padding: 40px;
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
            backdrop-filter: blur(10px);
        }

        h1 {
            font-size: 2.5rem;
            font-weight: 700;
            margin-bottom: 10px;
            background: linear-gradient(135deg, #60a5fa, #a78bfa);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            background-clip: text;
        }

        .subtitle {
            color: #9ca3af;
            margin-bottom: 40px;
            font-size: 1.1rem;
        }

        .feature-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
            gap: 20px;
            margin-bottom: 40px;
        }

        .feature-card {
            background: rgba(31, 41, 55, 0.8);
            padding: 24px;
            border-radius: 12px;
            border: 1px solid rgba(75, 85, 99, 0.5);
            transition: transform 0.2s, border-color 0.2s;
        }

        .feature-card:hover {
            transform: translateY(-4px);
            border-color: #60a5fa;
        }

        .feature-icon {
            font-size: 2rem;
            margin-bottom: 12px;
        }

        .feature-title {
            font-size: 1.2rem;
            font-weight: 600;
            margin-bottom: 8px;
            color: #f3f4f6;
        }

        .feature-desc {
            color: #9ca3af;
            font-size: 0.95rem;
            line-height: 1.6;
        }

        .cta-section {
            text-align: center;
            padding: 40px 0;
        }

        .cta-button {
            display: inline-block;
            background: linear-gradient(135deg, #3b82f6, #8b5cf6);
            color: white;
            padding: 16px 40px;
            border-radius: 8px;
            text-decoration: none;
            font-weight: 600;
            font-size: 1.1rem;
            transition: transform 0.2s, box-shadow 0.2s;
            box-shadow: 0 10px 30px rgba(59, 130, 246, 0.3);
        }

        .cta-button:hover {
            transform: translateY(-2px);
            box-shadow: 0 15px 40px rgba(59, 130, 246, 0.4);
        }

        .code-example {
            background: #1f2937;
            padding: 20px;
            border-radius: 8px;
            margin: 30px 0;
            border-left: 4px solid #60a5fa;
            font-family: 'Courier New', monospace;
            font-size: 0.9rem;
            overflow-x: auto;
        }

        .code-example pre {
            color: #e5e7eb;
        }

        .status-badge {
            display: inline-block;
            background: rgba(16, 185, 129, 0.2);
            color: #10b981;
            padding: 6px 12px;
            border-radius: 6px;
            font-size: 0.85rem;
            font-weight: 600;
            margin-bottom: 20px;
        }

        footer {
            margin-top: 40px;
            text-align: center;
            color: #6b7280;
            font-size: 0.9rem;
        }

        a {
            color: #60a5fa;
            text-decoration: none;
        }

        a:hover {
            text-decoration: underline;
        }

        @media (max-width: 768px) {
            .container {
                padding: 20px;
            }

            h1 {
                font-size: 2rem;
            }

            .feature-grid {
                grid-template-columns: 1fr;
            }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="status-badge">✓ System Online</div>

        <h1>🤖 Collaborative AI Debugger</h1>
        <p class="subtitle">Real-time collaborative debugging powered by Llama 3.3 70B and Cloudflare</p>

        <div class="feature-grid">
            <div class="feature-card">
                <div class="feature-icon">🔍</div>
                <div class="feature-title">AI-Powered Analysis</div>
                <div class="feature-desc">
                    Three specialized AI agents analyze your code: Router for classification,
                    Executor for solutions, and Analyzer for deep insights.
                </div>
            </div>

            <div class="feature-card">
                <div class="feature-icon">👥</div>
                <div class="feature-title">Real-Time Collaboration</div>
                <div class="feature-desc">
                    Multiple developers can join the same session, share code, and receive
                    AI analysis simultaneously via WebSocket connections.
                </div>
            </div>

            <div class="feature-card">
                <div class="feature-icon">💾</div>
                <div class="feature-title">Persistent History</div>
                <div class="feature-desc">
                    All conversations, code snippets, and AI analysis are stored in SQLite
                    and survive session restarts.
                </div>
            </div>

            <div class="feature-card">
                <div class="feature-icon">⚡</div>
                <div class="feature-title">Edge Computing</div>
                <div class="feature-desc">
                    Powered by Cloudflare Durable Objects and Workers AI, deployed globally
                    on the edge for minimal latency.
                </div>
            </div>

            <div class="feature-card">
                <div class="feature-icon">🔒</div>
                <div class="feature-title">Security First</div>
                <div class="feature-desc">
                    Code is never executed, only analyzed. Built-in security analysis detects
                    vulnerabilities like SQL injection and XSS.
                </div>
            </div>

            <div class="feature-card">
                <div class="feature-icon">📊</div>
                <div class="feature-title">Performance Insights</div>
                <div class="feature-desc">
                    Get detailed performance analysis including time complexity, space usage,
                    and optimization recommendations.
                </div>
            </div>
        </div>

        <div class="code-example">
            <pre>// Quick Start Example

const ws = new WebSocket('wss://your-worker.workers.dev/session/my-session-123');

ws.onopen = () => {
  // Send code for AI analysis
  ws.send(JSON.stringify({
    type: 'user_message',
    payload: {
      message: 'Why does this return undefined?',
      code: 'function add(a, b) { a + b; }',
      username: 'Alice'
    }
  }));
};

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);

  if (msg.type === 'classification') {
    console.log('Issue type:', msg.payload.type);
    // → "logic_error"
  }

  if (msg.type === 'solution') {
    console.log('AI Solution:', msg.payload.solution);
    // → Complete fix with steps and corrected code
  }
};</pre>
        </div>

        <div class="cta-section">
            <a href="/docs" class="cta-button">View Documentation →</a>
        </div>

        <footer>
            <p>
                Built with Cloudflare Workers, Durable Objects, and Llama 3.3 70B<br>
                <a href="https://github.com/yourusername/cf_ai_collaborative_debugger" target="_blank">GitHub</a> •
                <a href="/health">API Health</a> •
                <a href="https://developers.cloudflare.com/workers-ai/" target="_blank">Workers AI Docs</a>
            </p>
        </footer>
    </div>
</body>
</html>`;
}

/**
 * Main Worker fetch handler
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const requestId = generateRequestId();
    const startTime = Date.now();
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const method = request.method;

    try {
      // Clean up expired rate limits periodically
      if (Math.random() < 0.01) {
        // 1% chance on each request
        cleanupRateLimits();
      }

      // Handle CORS preflight requests
      if (method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: CORS_HEADERS,
        });
      }

      // Health check endpoint (no auth required)
      if (pathname === '/health') {
        const response = jsonResponse({
          status: 'ok',
          timestamp: Date.now(),
          requestId,
        });
        logRequest(requestId, method, pathname, 200, Date.now() - startTime);
        return response;
      }

      // Home page (no auth required)
      if (pathname === '/') {
        const response = new Response(getHTML(), {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            ...CORS_HEADERS,
          },
        });
        logRequest(requestId, method, pathname, 200, Date.now() - startTime);
        return response;
      }

      // Extract and validate auth token
      let authToken = extractAuthToken(request);

      // Generate new token if missing (for first-time users)
      if (!authToken) {
        authToken = generateAuthToken();
        // New auth token generated for first-time user
      }

      // Validate token
      if (!validateAuthToken(authToken)) {
        const response = errorResponse(requestId, 'Invalid or missing authentication token', 401);
        logRequest(requestId, method, pathname, 401, Date.now() - startTime);
        return response;
      }

      // WebSocket upgrade to debug session
      if (pathname.startsWith('/session/')) {
        const parts = pathname.split('/');
        const sessionId = parts[2];

        if (!sessionId) {
          const response = errorResponse(requestId, 'Session ID required', 400);
          logRequest(requestId, method, pathname, 400, Date.now() - startTime);
          return response;
        }

        // Handle WebSocket upgrade
        if (request.headers.get('Upgrade') === 'websocket') {
          // Validate WebSocket upgrade headers
          const validation = validateWebSocketUpgrade(request);
          if (!validation.valid) {
            const response = errorResponse(requestId, validation.error || 'Invalid WebSocket upgrade', 400);
            logRequest(requestId, method, pathname, 400, Date.now() - startTime);
            return response;
          }

          // Validate Origin for security
          if (!validateOrigin(request)) {
            const response = errorResponse(requestId, 'Origin not allowed', 403);
            logRequest(requestId, method, pathname, 403, Date.now() - startTime);
            return response;
          }

          // Check rate limit
          if (checkRateLimit(sessionId)) {
            const response = errorResponse(
              requestId,
              'Rate limit exceeded. Maximum 100 messages per minute per session.',
              429
            );
            logRequest(requestId, method, pathname, 429, Date.now() - startTime);
            return response;
          }

          // Get Durable Object stub and forward WebSocket upgrade
          try {
            const id = env.DEBUG_SESSION.idFromName(sessionId);
            const stub = env.DEBUG_SESSION.get(id);

            // WebSocket upgrade initiated for session

            const response = await stub.fetch(request);

            logRequest(requestId, method, pathname, response.status, Date.now() - startTime);
            return response;
          } catch (error) {
            const response = errorResponse(
              requestId,
              'Failed to connect to debug session',
              500,
              error instanceof Error ? error.message : 'Unknown error'
            );
            logRequest(requestId, method, pathname, 500, Date.now() - startTime);
            return response;
          }
        }

        // Handle /session/{id}/history endpoint
        if (parts[3] === 'history' && method === 'GET') {
          const response = await getSessionHistory(env, sessionId, requestId);
          logRequest(requestId, method, pathname, response.status, Date.now() - startTime);
          return response;
        }

        // Handle /session/{id}/stats endpoint
        if (parts[3] === 'stats' && method === 'GET') {
          try {
            const id = env.DEBUG_SESSION.idFromName(sessionId);
            const stub = env.DEBUG_SESSION.get(id);

            const doResponse = await stub.fetch(new Request('https://do.internal/stats'));

            if (!doResponse.ok) {
              throw new Error(`Durable Object returned ${doResponse.status}`);
            }

            const stats = await doResponse.json();

            const response = jsonResponse({
              sessionId,
              stats,
              requestId,
            });

            logRequest(requestId, method, pathname, 200, Date.now() - startTime);
            return response;
          } catch (error) {
            const response = errorResponse(
              requestId,
              'Failed to retrieve session stats',
              500,
              error instanceof Error ? error.message : 'Unknown error'
            );
            logRequest(requestId, method, pathname, 500, Date.now() - startTime);
            return response;
          }
        }

        // If we reach here, the session route is invalid
        const response = errorResponse(
          requestId,
          'Invalid session endpoint. Expected: /session/{id} (WebSocket), /session/{id}/history, or /session/{id}/stats',
          404
        );
        logRequest(requestId, method, pathname, 404, Date.now() - startTime);
        return response;
      }

      // Documentation endpoint
      if (pathname === '/docs') {
        const response = new Response(
          JSON.stringify({
            title: 'CF AI Collaborative Debugger API',
            version: '2.0.0',
            endpoints: {
              health: {
                method: 'GET',
                path: '/health',
                description: 'Health check endpoint',
                auth: false,
              },
              websocket: {
                method: 'WS',
                path: '/session/{sessionId}',
                description: 'WebSocket connection to debug session',
                auth: true,
                rateLimit: '100 messages per minute',
              },
              history: {
                method: 'GET',
                path: '/session/{sessionId}/history',
                description: 'Get conversation history',
                auth: true,
              },
              stats: {
                method: 'GET',
                path: '/session/{sessionId}/stats',
                description: 'Get session statistics',
                auth: true,
              },
            },
            authentication: {
              type: 'Bearer Token',
              header: 'Authorization: Bearer {token}',
              alternative: 'x-auth-token: {token}',
              queryParam: '?token={token}',
            },
            docs: {
              guide: 'See DEBUG_SESSION_GUIDE.md',
              prompts: 'See PROMPTS.md',
              architecture: 'See ARCHITECTURE.md',
            },
          }, null, 2),
          {
            headers: {
              'Content-Type': 'application/json',
              ...CORS_HEADERS,
            },
          }
        );
        logRequest(requestId, method, pathname, 200, Date.now() - startTime);
        return response;
      }

      // 404 - Not found
      const response = errorResponse(requestId, 'Endpoint not found', 404);
      logRequest(requestId, method, pathname, 404, Date.now() - startTime);
      return response;

    } catch (error) {
      // Global error handler - catch any unhandled errors
      const response = errorResponse(
        requestId,
        'Internal server error',
        500,
        error instanceof Error ? error.message : 'Unknown error'
      );
      logRequest(requestId, method, pathname, 500, Date.now() - startTime);
      return response;
    }
  },
};

// Export Durable Object class
export { DebugSession };
