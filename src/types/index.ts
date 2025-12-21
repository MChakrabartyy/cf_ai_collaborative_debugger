/**
 * Core type definitions for the collaborative AI debugger
 */

export interface Env {
  DEBUGGING_SESSION: DurableObjectNamespace;
  AI: Ai;
}

export interface SessionMetadata {
  sessionId: string;
  createdAt: number;
  lastActivity: number;
  clientCount: number;
  issueClassification?: IssueClassification;
}

export interface Client {
  id: string;
  name: string;
  joinedAt: number;
  webSocket: WebSocket;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  clientId: string;
  clientName: string;
  message: string;
  timestamp: number;
  type: 'user' | 'system' | 'ai';
}

export interface CodeSnippet {
  id: string;
  sessionId: string;
  clientId: string;
  language: string;
  code: string;
  fileName?: string;
  lineStart?: number;
  lineEnd?: number;
  timestamp: number;
}

export interface IssueClassification {
  category: 'syntax' | 'runtime' | 'logic' | 'performance' | 'security' | 'other';
  severity: 'low' | 'medium' | 'high' | 'critical';
  confidence: number;
  description: string;
  suggestedFixes: string[];
  timestamp: number;
}

export interface AIAnalysis {
  id: string;
  sessionId: string;
  codeSnippetId: string;
  classification: IssueClassification;
  stepByStepFix: string[];
  executionTrace?: string;
  explanation: string;
  timestamp: number;
}

export interface WebSocketMessage {
  type: 'join' | 'chat' | 'code' | 'analysis' | 'error' | 'system';
  payload: unknown;
  timestamp: number;
}

export interface JoinPayload {
  clientName: string;
}

export interface ChatPayload {
  message: string;
}

export interface CodePayload {
  language: string;
  code: string;
  fileName?: string;
  lineStart?: number;
  lineEnd?: number;
}

export interface AnalysisPayload {
  codeSnippetId: string;
}

export interface ErrorPayload {
  message: string;
  code?: string;
}

export interface SystemPayload {
  message: string;
  data?: unknown;
}

// AI-related types
export interface LlamaRequest {
  messages: LlamaMessage[];
  max_tokens?: number;
  temperature?: number;
  top_p?: number;
}

export interface LlamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlamaResponse {
  response: string;
}

// Database types
export interface DBSession {
  session_id: string;
  created_at: number;
  last_activity: number;
  metadata: string; // JSON stringified SessionMetadata
}

export interface DBClient {
  client_id: string;
  session_id: string;
  client_name: string;
  joined_at: number;
}

export interface DBMessage {
  message_id: string;
  session_id: string;
  client_id: string;
  client_name: string;
  message: string;
  timestamp: number;
  type: string;
}

export interface DBCodeSnippet {
  snippet_id: string;
  session_id: string;
  client_id: string;
  language: string;
  code: string;
  file_name: string | null;
  line_start: number | null;
  line_end: number | null;
  timestamp: number;
}

export interface DBAnalysis {
  analysis_id: string;
  session_id: string;
  snippet_id: string;
  classification: string; // JSON stringified IssueClassification
  step_by_step_fix: string; // JSON stringified string[]
  execution_trace: string | null;
  explanation: string;
  timestamp: number;
}
