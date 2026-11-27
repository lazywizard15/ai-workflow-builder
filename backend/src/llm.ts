export interface LlmResponse { text: string; model?: string }

export interface ModelProfile {
  name: string;
  baseUrl: string;
  apiKey: string;
  providerModel: string;
}

export class OpenAICompatibleClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model: string,
    private readonly maxRetries = 2
  ) {}

  async complete(prompt: string): Promise<LlmResponse> {
    if (!prompt.trim()) throw new Error('Prompt cannot be empty');
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${this.apiKey}`
          },
          body: JSON.stringify({
            model: this.model,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.2
          })
        });
        if (!response.ok) throw new Error(`LLM HTTP ${response.status}`);
        const body = await response.json() as any;
        const text = body?.choices?.[0]?.message?.content;
        if (typeof text !== 'string' || !text.trim()) throw new Error('Invalid LLM response');
        return { text, model: body.model ?? this.model };
      } catch (error) {
        lastError = error;
        if (attempt < this.maxRetries) await new Promise(r => setTimeout(r, 100 * (attempt + 1)));
      }
    }
    throw lastError;
  }
}

export class ModelRouter {
  private readonly clients = new Map<string, OpenAICompatibleClient>();

  constructor(profiles: ModelProfile[], maxRetries = 2) {
    for (const profile of profiles) {
      this.clients.set(
        profile.name,
        new OpenAICompatibleClient(profile.baseUrl, profile.apiKey, profile.providerModel, maxRetries)
      );
    }
  }

  async complete(model: string, prompt: string): Promise<string> {
    const client = this.clients.get(model) ?? this.clients.values().next().value;
    if (!client) throw new Error('No LLM model profiles configured');
    return (await client.complete(prompt)).text;
  }
}
