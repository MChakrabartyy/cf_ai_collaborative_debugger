/**
 * AI Service
 * Handles interactions with Cloudflare Workers AI (Llama 3.3 70B)
 */

import { CodeSnippet, IssueClassification, LlamaMessage } from '../types';

export interface AIAnalysisResult {
  classification: IssueClassification;
  stepByStepFix: string[];
  executionTrace?: string;
  explanation: string;
}

export class AIService {
  private ai: Ai;
  private model = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

  constructor(ai: Ai) {
    this.ai = ai;
  }

  async analyzeCode(snippet: CodeSnippet): Promise<AIAnalysisResult> {
    // Step 1: Classify the issue
    const classification = await this.classifyIssue(snippet);

    // Step 2: Generate step-by-step fix
    const stepByStepFix = await this.generateStepByStepFix(snippet, classification);

    // Step 3: Generate explanation
    const explanation = await this.generateExplanation(snippet, classification, stepByStepFix);

    // Step 4: Generate execution trace (if applicable)
    const executionTrace = await this.generateExecutionTrace(snippet, classification);

    return {
      classification,
      stepByStepFix,
      executionTrace,
      explanation,
    };
  }

  private async classifyIssue(snippet: CodeSnippet): Promise<IssueClassification> {
    const messages: LlamaMessage[] = [
      {
        role: 'system',
        content: `You are an expert code analyzer. Classify code issues into one of these categories: syntax, runtime, logic, performance, security, or other.
For each issue, provide:
1. Category (syntax/runtime/logic/performance/security/other)
2. Severity (low/medium/high/critical)
3. Confidence score (0-1)
4. Brief description
5. 2-3 suggested fixes

Respond ONLY with valid JSON in this exact format:
{
  "category": "category_here",
  "severity": "severity_here",
  "confidence": 0.95,
  "description": "description here",
  "suggestedFixes": ["fix 1", "fix 2", "fix 3"]
}`,
      },
      {
        role: 'user',
        content: `Analyze this ${snippet.language} code${snippet.fileName ? ` from ${snippet.fileName}` : ''}:

\`\`\`${snippet.language}
${snippet.code}
\`\`\`

Classify the issue and provide analysis in JSON format.`,
      },
    ];

    const response = await this.runLlama(messages, 500);

    try {
      // Extract JSON from response
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('No JSON found in response');
      }

      const parsed = JSON.parse(jsonMatch[0]);

      return {
        category: parsed.category,
        severity: parsed.severity,
        confidence: parsed.confidence,
        description: parsed.description,
        suggestedFixes: parsed.suggestedFixes || [],
        timestamp: Date.now(),
      };
    } catch (error) {
      console.error('Failed to parse classification:', error);
      // Return default classification
      return {
        category: 'other',
        severity: 'medium',
        confidence: 0.5,
        description: 'Unable to automatically classify the issue',
        suggestedFixes: ['Manual review recommended'],
        timestamp: Date.now(),
      };
    }
  }

  private async generateStepByStepFix(
    snippet: CodeSnippet,
    classification: IssueClassification
  ): Promise<string[]> {
    const messages: LlamaMessage[] = [
      {
        role: 'system',
        content: `You are an expert debugging assistant. Provide clear, actionable step-by-step instructions to fix code issues.
Each step should be:
- Specific and actionable
- Easy to understand
- Ordered logically

Respond with a JSON array of strings, each string being one step.
Example: ["Step 1 description", "Step 2 description", "Step 3 description"]`,
      },
      {
        role: 'user',
        content: `Given this ${snippet.language} code with a ${classification.category} issue (severity: ${classification.severity}):

\`\`\`${snippet.language}
${snippet.code}
\`\`\`

Issue: ${classification.description}

Provide step-by-step instructions to fix this issue. Respond with ONLY a JSON array of steps.`,
      },
    ];

    const response = await this.runLlama(messages, 800);

    try {
      // Extract JSON array from response
      const jsonMatch = response.match(/\[[\s\S]*\]/);
      if (!jsonMatch) {
        throw new Error('No JSON array found in response');
      }

      const parsed = JSON.parse(jsonMatch[0]);
      return Array.isArray(parsed) ? parsed : [parsed.toString()];
    } catch (error) {
      console.error('Failed to parse step-by-step fix:', error);
      return [
        'Review the code carefully',
        'Identify the issue based on the classification',
        'Apply the suggested fixes',
        'Test the changes thoroughly',
      ];
    }
  }

  private async generateExplanation(
    snippet: CodeSnippet,
    classification: IssueClassification,
    stepByStepFix: string[]
  ): Promise<string> {
    const messages: LlamaMessage[] = [
      {
        role: 'system',
        content: `You are a helpful debugging assistant. Explain code issues clearly and concisely to help developers understand and fix them.
Your explanation should:
- Be clear and easy to understand
- Explain WHY the issue occurs
- Reference the code directly
- Be encouraging and helpful`,
      },
      {
        role: 'user',
        content: `Explain this ${classification.category} issue in the following ${snippet.language} code:

\`\`\`${snippet.language}
${snippet.code}
\`\`\`

Classification: ${classification.description}
Severity: ${classification.severity}

Provide a clear, helpful explanation in 2-3 paragraphs.`,
      },
    ];

    const response = await this.runLlama(messages, 600);
    return response.trim();
  }

  private async generateExecutionTrace(
    snippet: CodeSnippet,
    classification: IssueClassification
  ): Promise<string | undefined> {
    // Only generate execution traces for runtime and logic errors
    if (classification.category !== 'runtime' && classification.category !== 'logic') {
      return undefined;
    }

    const messages: LlamaMessage[] = [
      {
        role: 'system',
        content: `You are an expert at tracing code execution. Generate a step-by-step execution trace showing how the code would run and where it fails.
Format each step as: "Line X: [description of what happens]"`,
      },
      {
        role: 'user',
        content: `Generate an execution trace for this ${snippet.language} code:

\`\`\`${snippet.language}
${snippet.code}
\`\`\`

Show the execution flow and where the ${classification.category} error occurs.`,
      },
    ];

    try {
      const response = await this.runLlama(messages, 500);
      return response.trim();
    } catch (error) {
      console.error('Failed to generate execution trace:', error);
      return undefined;
    }
  }

  private async runLlama(messages: LlamaMessage[], maxTokens = 500): Promise<string> {
    try {
      const response = await this.ai.run(this.model, {
        messages,
        max_tokens: maxTokens,
        temperature: 0.7,
        top_p: 0.9,
      });

      // Extract response text
      if (response && typeof response === 'object' && 'response' in response) {
        return (response as { response: string }).response;
      }

      // Handle different response formats
      const result = response as unknown;
      if (typeof result === 'string') {
        return result;
      }

      throw new Error('Unexpected response format from AI');
    } catch (error) {
      console.error('AI Error:', error);
      throw new Error(`AI analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async generateChatResponse(message: string, context: string): Promise<string> {
    const messages: LlamaMessage[] = [
      {
        role: 'system',
        content: `You are a helpful AI debugging assistant. Help developers debug their code by:
- Answering questions about code and errors
- Providing insights and suggestions
- Being encouraging and supportive
- Keeping responses concise but informative

Context: You are in a collaborative debugging session where multiple developers are working together.`,
      },
      {
        role: 'user',
        content: `${context ? `Context: ${context}\n\n` : ''}${message}`,
      },
    ];

    return this.runLlama(messages, 400);
  }
}
