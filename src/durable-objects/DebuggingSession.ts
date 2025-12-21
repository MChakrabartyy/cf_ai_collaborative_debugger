/**
 * Durable Object: DebuggingSession
 * Manages session state, coordinates AI agents, and handles WebSocket clients
 */

import {
  Env,
  Client,
  ChatMessage,
  CodeSnippet,
  AIAnalysis,
  WebSocketMessage,
  SessionMetadata,
} from '../types';
import { AIService } from '../ai/AIService';
import { DatabaseService } from '../utils/DatabaseService';

export class DebuggingSession implements DurableObject {
  private state: DurableObjectState;
  private env: Env;
  private clients: Map<string, Client>;
  private db: DatabaseService;
  private ai: AIService;
  private sessionId: string;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.clients = new Map();
    this.db = new DatabaseService(state.storage.sql);
    this.ai = new AIService(env.AI);
    this.sessionId = '';
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Initialize session
    if (url.pathname === '/init' && request.method === 'POST') {
      await this.initialize();
      return new Response('Session initialized', { status: 200 });
    }

    // Get session info
    if (url.pathname === '/info' && request.method === 'GET') {
      const metadata = await this.getSessionMetadata();
      return new Response(JSON.stringify(metadata), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // WebSocket upgrade
    if (request.headers.get('Upgrade') === 'websocket') {
      return this.handleWebSocket(request);
    }

    return new Response('Not Found', { status: 404 });
  }

  private async initialize(): Promise<void> {
    // Initialize database tables
    await this.db.initializeTables();

    // Set session ID from Durable Object ID
    this.sessionId = crypto.randomUUID();

    // Create session record
    await this.db.createSession(this.sessionId);
  }

  private handleWebSocket(request: Request): Response {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.state.acceptWebSocket(server);

    const clientId = crypto.randomUUID();

    server.addEventListener('message', async (event) => {
      await this.handleWebSocketMessage(server, clientId, event.data as string);
    });

    server.addEventListener('close', async () => {
      await this.handleClientDisconnect(clientId);
    });

    server.addEventListener('error', (event) => {
      console.error('WebSocket error:', event);
    });

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  private async handleWebSocketMessage(
    ws: WebSocket,
    clientId: string,
    data: string
  ): Promise<void> {
    try {
      const message: WebSocketMessage = JSON.parse(data);

      switch (message.type) {
        case 'join':
          await this.handleJoin(ws, clientId, message.payload as { clientName: string });
          break;

        case 'chat':
          await this.handleChat(clientId, message.payload as { message: string });
          break;

        case 'code':
          await this.handleCode(
            clientId,
            message.payload as {
              language: string;
              code: string;
              fileName?: string;
              lineStart?: number;
              lineEnd?: number;
            }
          );
          break;

        case 'analysis':
          await this.handleAnalysisRequest(message.payload as { codeSnippetId: string });
          break;

        default:
          ws.send(
            JSON.stringify({
              type: 'error',
              payload: { message: 'Unknown message type' },
              timestamp: Date.now(),
            })
          );
      }
    } catch (error) {
      ws.send(
        JSON.stringify({
          type: 'error',
          payload: {
            message: error instanceof Error ? error.message : 'Invalid message format',
          },
          timestamp: Date.now(),
        })
      );
    }
  }

  private async handleJoin(
    ws: WebSocket,
    clientId: string,
    payload: { clientName: string }
  ): Promise<void> {
    const client: Client = {
      id: clientId,
      name: payload.clientName,
      joinedAt: Date.now(),
      webSocket: ws,
    };

    this.clients.set(clientId, client);

    // Store client in database
    await this.db.addClient(this.sessionId, clientId, payload.clientName);

    // Send welcome message
    ws.send(
      JSON.stringify({
        type: 'system',
        payload: {
          message: `Welcome ${payload.clientName}! You've joined the debugging session.`,
          clientId,
          sessionId: this.sessionId,
        },
        timestamp: Date.now(),
      })
    );

    // Notify other clients
    await this.broadcast(
      {
        type: 'system',
        payload: {
          message: `${payload.clientName} joined the session`,
        },
        timestamp: Date.now(),
      },
      clientId
    );

    // Update session metadata
    await this.db.updateSessionActivity(this.sessionId);
  }

  private async handleChat(clientId: string, payload: { message: string }): Promise<void> {
    const client = this.clients.get(clientId);
    if (!client) {
      return;
    }

    const chatMessage: ChatMessage = {
      id: crypto.randomUUID(),
      sessionId: this.sessionId,
      clientId,
      clientName: client.name,
      message: payload.message,
      timestamp: Date.now(),
      type: 'user',
    };

    // Store message in database
    await this.db.addMessage(chatMessage);

    // Broadcast to all clients
    await this.broadcast({
      type: 'chat',
      payload: chatMessage,
      timestamp: Date.now(),
    });
  }

  private async handleCode(
    clientId: string,
    payload: {
      language: string;
      code: string;
      fileName?: string;
      lineStart?: number;
      lineEnd?: number;
    }
  ): Promise<void> {
    const client = this.clients.get(clientId);
    if (!client) {
      return;
    }

    const codeSnippet: CodeSnippet = {
      id: crypto.randomUUID(),
      sessionId: this.sessionId,
      clientId,
      language: payload.language,
      code: payload.code,
      fileName: payload.fileName,
      lineStart: payload.lineStart,
      lineEnd: payload.lineEnd,
      timestamp: Date.now(),
    };

    // Store code snippet in database
    await this.db.addCodeSnippet(codeSnippet);

    // Broadcast to all clients
    await this.broadcast({
      type: 'code',
      payload: {
        ...codeSnippet,
        clientName: client.name,
      },
      timestamp: Date.now(),
    });

    // Automatically trigger AI analysis
    await this.handleAnalysisRequest({ codeSnippetId: codeSnippet.id });
  }

  private async handleAnalysisRequest(payload: { codeSnippetId: string }): Promise<void> {
    try {
      // Get code snippet from database
      const snippet = await this.db.getCodeSnippet(payload.codeSnippetId);

      if (!snippet) {
        await this.broadcast({
          type: 'error',
          payload: { message: 'Code snippet not found' },
          timestamp: Date.now(),
        });
        return;
      }

      // Perform AI analysis
      const analysis = await this.ai.analyzeCode(snippet);

      const aiAnalysis: AIAnalysis = {
        id: crypto.randomUUID(),
        sessionId: this.sessionId,
        codeSnippetId: snippet.id,
        classification: analysis.classification,
        stepByStepFix: analysis.stepByStepFix,
        executionTrace: analysis.executionTrace,
        explanation: analysis.explanation,
        timestamp: Date.now(),
      };

      // Store analysis in database
      await this.db.addAnalysis(aiAnalysis);

      // Broadcast analysis to all clients
      await this.broadcast({
        type: 'analysis',
        payload: aiAnalysis,
        timestamp: Date.now(),
      });

      // Send AI explanation as chat message
      const aiMessage: ChatMessage = {
        id: crypto.randomUUID(),
        sessionId: this.sessionId,
        clientId: 'ai',
        clientName: 'AI Assistant',
        message: aiAnalysis.explanation,
        timestamp: Date.now(),
        type: 'ai',
      };

      await this.db.addMessage(aiMessage);

      await this.broadcast({
        type: 'chat',
        payload: aiMessage,
        timestamp: Date.now(),
      });
    } catch (error) {
      console.error('Analysis error:', error);
      await this.broadcast({
        type: 'error',
        payload: {
          message: `AI analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        },
        timestamp: Date.now(),
      });
    }
  }

  private async handleClientDisconnect(clientId: string): Promise<void> {
    const client = this.clients.get(clientId);
    if (!client) {
      return;
    }

    this.clients.delete(clientId);

    // Notify other clients
    await this.broadcast({
      type: 'system',
      payload: {
        message: `${client.name} left the session`,
      },
      timestamp: Date.now(),
    });

    // Update session metadata
    await this.db.updateSessionActivity(this.sessionId);
  }

  private async broadcast(message: WebSocketMessage, excludeClientId?: string): Promise<void> {
    const messageStr = JSON.stringify(message);

    for (const [clientId, client] of this.clients) {
      if (excludeClientId && clientId === excludeClientId) {
        continue;
      }

      try {
        client.webSocket.send(messageStr);
      } catch (error) {
        console.error(`Failed to send message to client ${clientId}:`, error);
      }
    }
  }

  private async getSessionMetadata(): Promise<SessionMetadata> {
    const session = await this.db.getSession(this.sessionId);

    if (!session) {
      throw new Error('Session not found');
    }

    return {
      sessionId: this.sessionId,
      createdAt: session.created_at,
      lastActivity: session.last_activity,
      clientCount: this.clients.size,
    };
  }
}
