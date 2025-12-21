/**
 * Database Service
 * Handles SQLite operations within Durable Objects
 */

import { ChatMessage, CodeSnippet, AIAnalysis, DBSession } from '../types';

export class DatabaseService {
  private sql: SqlStorage;

  constructor(sql: SqlStorage) {
    this.sql = sql;
  }

  async initializeTables(): Promise<void> {
    // Sessions table
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        session_id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        last_activity INTEGER NOT NULL
      )
    `);

    // Clients table
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS clients (
        client_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        client_name TEXT NOT NULL,
        joined_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(session_id)
      )
    `);

    // Messages table
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        message_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        client_name TEXT NOT NULL,
        message TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        type TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(session_id)
      )
    `);

    // Code snippets table
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS code_snippets (
        snippet_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        language TEXT NOT NULL,
        code TEXT NOT NULL,
        file_name TEXT,
        line_start INTEGER,
        line_end INTEGER,
        timestamp INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(session_id)
      )
    `);

    // Analyses table
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS analyses (
        analysis_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        snippet_id TEXT NOT NULL,
        classification TEXT NOT NULL,
        step_by_step_fix TEXT NOT NULL,
        execution_trace TEXT,
        explanation TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(session_id),
        FOREIGN KEY (snippet_id) REFERENCES code_snippets(snippet_id)
      )
    `);

    // Create indexes for performance
    this.sql.exec(`
      CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_code_snippets_session ON code_snippets(session_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_analyses_session ON analyses(session_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_clients_session ON clients(session_id);
    `);
  }

  async createSession(sessionId: string): Promise<void> {
    const now = Date.now();
    this.sql.exec(
      `INSERT INTO sessions (session_id, created_at, last_activity) VALUES (?, ?, ?)`,
      sessionId,
      now,
      now
    );
  }

  async getSession(sessionId: string): Promise<DBSession | null> {
    const result = this.sql.exec<DBSession>(
      `SELECT session_id, created_at, last_activity FROM sessions WHERE session_id = ?`,
      sessionId
    );

    return result.toArray()[0] ?? null;
  }

  async updateSessionActivity(sessionId: string): Promise<void> {
    this.sql.exec(
      `UPDATE sessions SET last_activity = ? WHERE session_id = ?`,
      Date.now(),
      sessionId
    );
  }

  async addClient(sessionId: string, clientId: string, clientName: string): Promise<void> {
    this.sql.exec(
      `INSERT INTO clients (client_id, session_id, client_name, joined_at) VALUES (?, ?, ?, ?)`,
      clientId,
      sessionId,
      clientName,
      Date.now()
    );
  }

  async addMessage(message: ChatMessage): Promise<void> {
    this.sql.exec(
      `INSERT INTO messages (message_id, session_id, client_id, client_name, message, timestamp, type)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      message.id,
      message.sessionId,
      message.clientId,
      message.clientName,
      message.message,
      message.timestamp,
      message.type
    );
  }

  async getMessages(sessionId: string, limit = 100): Promise<ChatMessage[]> {
    const result = this.sql.exec<{
      message_id: string;
      session_id: string;
      client_id: string;
      client_name: string;
      message: string;
      timestamp: number;
      type: string;
    }>(
      `SELECT message_id, session_id, client_id, client_name, message, timestamp, type
       FROM messages
       WHERE session_id = ?
       ORDER BY timestamp DESC
       LIMIT ?`,
      sessionId,
      limit
    );

    return result.toArray().map((row) => ({
      id: row.message_id,
      sessionId: row.session_id,
      clientId: row.client_id,
      clientName: row.client_name,
      message: row.message,
      timestamp: row.timestamp,
      type: row.type as 'user' | 'system' | 'ai',
    }));
  }

  async addCodeSnippet(snippet: CodeSnippet): Promise<void> {
    this.sql.exec(
      `INSERT INTO code_snippets (snippet_id, session_id, client_id, language, code, file_name, line_start, line_end, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      snippet.id,
      snippet.sessionId,
      snippet.clientId,
      snippet.language,
      snippet.code,
      snippet.fileName ?? null,
      snippet.lineStart ?? null,
      snippet.lineEnd ?? null,
      snippet.timestamp
    );
  }

  async getCodeSnippet(snippetId: string): Promise<CodeSnippet | null> {
    const result = this.sql.exec<{
      snippet_id: string;
      session_id: string;
      client_id: string;
      language: string;
      code: string;
      file_name: string | null;
      line_start: number | null;
      line_end: number | null;
      timestamp: number;
    }>(`SELECT * FROM code_snippets WHERE snippet_id = ?`, snippetId);

    const row = result.toArray()[0];
    if (!row) {
      return null;
    }

    return {
      id: row.snippet_id,
      sessionId: row.session_id,
      clientId: row.client_id,
      language: row.language,
      code: row.code,
      fileName: row.file_name ?? undefined,
      lineStart: row.line_start ?? undefined,
      lineEnd: row.line_end ?? undefined,
      timestamp: row.timestamp,
    };
  }

  async addAnalysis(analysis: AIAnalysis): Promise<void> {
    this.sql.exec(
      `INSERT INTO analyses (analysis_id, session_id, snippet_id, classification, step_by_step_fix, execution_trace, explanation, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      analysis.id,
      analysis.sessionId,
      analysis.codeSnippetId,
      JSON.stringify(analysis.classification),
      JSON.stringify(analysis.stepByStepFix),
      analysis.executionTrace ?? null,
      analysis.explanation,
      analysis.timestamp
    );
  }

  async getAnalyses(sessionId: string, limit = 50): Promise<AIAnalysis[]> {
    const result = this.sql.exec<{
      analysis_id: string;
      session_id: string;
      snippet_id: string;
      classification: string;
      step_by_step_fix: string;
      execution_trace: string | null;
      explanation: string;
      timestamp: number;
    }>(
      `SELECT * FROM analyses WHERE session_id = ? ORDER BY timestamp DESC LIMIT ?`,
      sessionId,
      limit
    );

    return result.toArray().map((row) => ({
      id: row.analysis_id,
      sessionId: row.session_id,
      codeSnippetId: row.snippet_id,
      classification: JSON.parse(row.classification),
      stepByStepFix: JSON.parse(row.step_by_step_fix),
      executionTrace: row.execution_trace ?? undefined,
      explanation: row.explanation,
      timestamp: row.timestamp,
    }));
  }
}
