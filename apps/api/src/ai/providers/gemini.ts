import { GoogleGenerativeAI } from '@google/generative-ai';
import { env } from '../../config/env.js';
import type {
  AIProviderAdapter,
  AIRequestOptions,
  AIResponse,
  AIProviderCapabilities,
} from '../types.js';

export class GeminiAdapter implements AIProviderAdapter {
  id = 'gemini';
  name = 'Google Gemini';
  capabilities: AIProviderCapabilities = {
    streaming: true,
    structuredOutput: true,
    maxContextTokens: 1_000_000,
  };

  private client = env.GEMINI_API_KEY ? new GoogleGenerativeAI(env.GEMINI_API_KEY) : null;

  async isAvailable(): Promise<boolean> {
    return this.client !== null;
  }

  async complete(options: AIRequestOptions): Promise<AIResponse> {
    if (!this.client) throw new Error('AI provider unavailable');
    const model = this.client.getGenerativeModel({
      model: env.GEMINI_MODEL,
      ...(options.systemPrompt && { systemInstruction: options.systemPrompt }),
      generationConfig: {
        temperature: options.temperature ?? 0.7,
        maxOutputTokens: options.maxTokens ?? 1024,
        responseMimeType: options.jsonMode ? 'application/json' : 'text/plain',
      },
    });
    const contents = options.messages.map((message) => ({
      role: message.role === 'user' ? 'user' : 'model',
      parts: [{ text: message.content }],
    }));
    const { response } = await model.generateContent({ contents }, { timeout: 8500 });
    return {
      content: response.text(),
      model: env.GEMINI_MODEL,
      provider: this.id,
      tokensUsed: response.usageMetadata?.totalTokenCount ?? 0,
    };
  }
}
