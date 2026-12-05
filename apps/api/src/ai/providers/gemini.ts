import {
  GoogleGenerativeAI,
  GoogleGenerativeAIAbortError,
  GoogleGenerativeAIFetchError,
} from '@google/generative-ai';
import { env } from '../../config/env.js';
import { createError } from '../../middleware/errorHandler.js';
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
    if (!this.client) throw createError('Configure the Gemini API key.', 503, 'AI_UNAVAILABLE');
    const model = this.client.getGenerativeModel({
      model: env.GEMINI_MODEL,
      ...(options.systemPrompt && { systemInstruction: options.systemPrompt }),
      generationConfig: {
        temperature: options.temperature ?? 0.7,
        maxOutputTokens: options.maxTokens ?? 1024,
        responseMimeType: options.jsonMode ? 'application/json' : 'text/plain',
        ...(env.GEMINI_MODEL === 'gemini-3.5-flash-lite' && {
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
        }),
      },
    });
    const contents = options.messages.map((message) => ({
      role: message.role === 'user' ? 'user' : 'model',
      parts: [{ text: message.content }],
    }));
    try {
      const { response } = await model.generateContent({ contents }, { timeout: 8500 });
      return {
        content: response.text(),
        model: env.GEMINI_MODEL,
        provider: this.id,
        tokensUsed: response.usageMetadata?.totalTokenCount ?? 0,
      };
    } catch (error) {
      if (error instanceof GoogleGenerativeAIAbortError)
        throw createError('Gemini took too long to respond. Try again shortly.', 504, 'AI_TIMEOUT');
      if (error instanceof GoogleGenerativeAIFetchError) {
        if (error.status === 429)
          throw createError('Gemini has reached its request or usage limit.', 429, 'AI_RATE_LIMITED');
        if (error.status && [401, 403, 404].includes(error.status))
          throw createError('Gemini rejected the configured key or model.', 500, 'AI_CONFIGURATION');
      }
      throw error;
    }
  }
}
