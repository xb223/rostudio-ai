/**
 * Chat route - streams LLM responses from the selected provider.
 *
 * Body: { providerId, label?, apiKey?, baseUrl?, model, messages[], tools?,
 *         temperature?, maxTokens?, topP?, stream? }
 *
 * If `label` is given, the key is retrieved from encrypted storage.
 * If `apiKey` is given directly, it's used for this request only (never stored).
 * Replies with text/event-stream.
 */

import { FastifyPluginAsync } from "fastify";
import { createAdapter, getProvider } from "@rostudio/providers";
import { keyStorage } from "../storage/keychain";
import { requireSessionToken } from "../auth/session";

export const chatRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook("onRequest", (req, reply, done) => {
    const check = requireSessionToken(req.headers as Record<string, string | string[] | undefined>);
    if (!check.ok) {
      return reply.status(401).send({ error: check.error });
    }
    done();
  });

  fastify.post<
    {
      Body: {
        providerId: string;
        label?: string;
        apiKey?: string;
        baseUrl?: string | null;
        model: string;
        messages: Array<{ role: string; content: string | null; toolCallId?: string }>;
        tools?: Array<{ name: string; description: string; parameters: Record<string, unknown> }>;
        temperature?: number | null;
        maxTokens?: number | null;
        topP?: number | null;
        stream?: boolean;
      };
    }
  >("/chat", async (req, reply) => {
    const { providerId, label, apiKey: directKey, baseUrl, model, messages, tools, temperature, maxTokens, topP, stream } = req.body;

    const provider = getProvider(providerId);
    if (!provider) {
      return reply.status(404).send({ error: "Provider not found" });
    }

    // Resolve the API key: stored label > direct key.
    let apiKey: string | null | undefined = directKey;
    if (!apiKey && label) {
      apiKey = await keyStorage.get(providerId, label);
    }
    if (!apiKey) {
      return reply.status(400).send({ error: "No API key configured for this provider" });
    }

    const adapter = createAdapter(provider);

    if (stream !== false) {
      reply.header("Content-Type", "text/event-stream");
      reply.header("Cache-Control", "no-cache");
      reply.header("Connection", "keep-alive");
      return reply.send(streamChat(adapter, { apiKey, baseUrl, model, messages, tools, temperature, maxTokens, topP }));
    }

    // Non-streaming: collect into a single response.
    const chunks: string[] = [];
    let text = "";
    for await (const chunk of streamChat(adapter, { apiKey, baseUrl, model, messages, tools, temperature, maxTokens, topP })) {
      chunks.push(chunk);
      if (chunk.startsWith('event: text')) {
        const m = chunk.match(/data: (.*)/);
        if (m) text += m[1];
      }
    }
    return reply.send({ text, raw: chunks.join("\n") });
  });
};

async function* streamChat(
  adapter: ReturnType<typeof createAdapter>,
  opts: {
    apiKey: string;
    baseUrl?: string | null;
    model: string;
    messages: Array<{ role: string; content: string | null; toolCallId?: string }>;
    tools?: Array<{ name: string; description: string; parameters: Record<string, unknown> }>;
    temperature?: number | null;
    maxTokens?: number | null;
    topP?: number | null;
  },
): AsyncGenerator<string> {
  const stream = adapter.chat({
    model: opts.model,
    apiKey: opts.apiKey,
    baseUrl: opts.baseUrl ?? undefined,
    messages: opts.messages as any,
    tools: opts.tools,
    temperature: opts.temperature ?? undefined,
    maxTokens: opts.maxTokens ?? undefined,
    topP: opts.topP ?? undefined,
    stream: true,
  });

  for await (const chunk of stream) {
    const data = JSON.stringify(chunk);
    yield `data: ${data}\n\n`;
  }
  yield "data: [DONE]\n\n";
}
