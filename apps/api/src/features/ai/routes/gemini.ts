import { HttpError, jsonResponse } from '../../../lib/http';
import { formatRoomContext, type RoomListing } from './room-context';

const DEFAULT_MODEL = 'gemini-3.6-flash';
const FALLBACK_MODEL = 'gemini-3.5-flash';
const GEMINI_GENERATE_URL = `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODEL}:generateContent`;
const GEMINI_STREAM_URL = `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODEL}:streamGenerateContent?alt=sse`;
const GEMINI_GENERATE_FALLBACK_URL = `https://generativelanguage.googleapis.com/v1beta/models/${FALLBACK_MODEL}:generateContent`;
const GEMINI_STREAM_FALLBACK_URL = `https://generativelanguage.googleapis.com/v1beta/models/${FALLBACK_MODEL}:streamGenerateContent?alt=sse`;

export interface ChatMessage {
  role: string;
  content: string;
}

export function isRegionBlocked(detail: string): boolean {
  const lower = detail.toLowerCase();
  return (
    lower.includes('user location is not supported') ||
    (lower.includes('failed_precondition') && lower.includes('location'))
  );
}

function isModelNotFound(detail: string): boolean {
  const lower = detail.toLowerCase();
  return lower.includes('not found') || lower.includes('404') || lower.includes('model_not_found');
}

function isHighDemand(detail: string): boolean {
  const lower = detail.toLowerCase();
  return lower.includes('high demand') || lower.includes('503') || lower.includes('unavailable');
}

export function buildFallbackResponse(userMessage: string, listings: RoomListing[]): string {
  if (listings.length > 0) {
    return `Haven AI is temporarily running in offline mode due to a regional AI limitation, but I can still help!\n\n${formatRoomContext(
      listings
    )}\n\nYou asked: "${userMessage}" — you can view these listings on the Find a Room page. If you need help with payments, maintenance, or tenancy, let me know and I'll point you to the right place in the app.`;
  }
  return `Haven AI is temporarily running in offline mode due to a regional AI limitation, but I'm still here to help! You asked: "${userMessage}"\n\nTry browsing Find a Room for listings, or ask about payments, maintenance requests, or tenancy — I can guide you to the right page in the app.`;
}

/** Fields sent with the final `done` SSE frame (listing count, matched listings). */
export type DoneFrame = Record<string, unknown>;

function fallbackSseResponse(
  message: string,
  doneFrame: DoneFrame,
  usageCookie: string | null
): Response {
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  void (async () => {
    const chunkSize = 24;
    for (let i = 0; i < message.length; i += chunkSize) {
      const delta = message.slice(i, i + chunkSize);
      await writer.write(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
      await new Promise(r => setTimeout(r, 12));
    }
    await writer.write(encoder.encode(`data: ${JSON.stringify({ ...doneFrame, done: true })}\n\n`));
    await writer.close().catch(() => {});
  })();
  const headers = new Headers({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Haven-Fallback': '1',
  });
  if (usageCookie) headers.append('Set-Cookie', usageCookie);
  return new Response(readable, { headers });
}

function toGeminiPayload(messages: ChatMessage[]): Record<string, unknown> {
  const systemTexts: string[] = [];
  const contents: Array<{ role: string; parts: Array<{ text: string }> }> = [];
  for (const m of messages) {
    if (m.role === 'system') systemTexts.push(m.content);
    else
      contents.push({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      });
  }
  const body: Record<string, unknown> = {
    contents,
    generationConfig: { temperature: 0.7, maxOutputTokens: 1024 },
  };
  if (systemTexts.length) body.systemInstruction = { parts: [{ text: systemTexts.join('\n\n') }] };
  return body;
}

export async function geminiChatCompletion(
  apiKey: string,
  messages: ChatMessage[]
): Promise<string> {
  const payload = JSON.stringify(toGeminiPayload(messages));
  const headers = {
    'x-goog-api-key': apiKey,
    'Content-Type': 'application/json',
  };

  let response = await fetch(GEMINI_GENERATE_URL, {
    method: 'POST',
    headers,
    body: payload,
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    const detail = await response.text();
    if (isModelNotFound(detail) || isHighDemand(detail)) {
      // Fallback if primary model is not found or high demand (e.g. 404/503)
      response = await fetch(GEMINI_GENERATE_FALLBACK_URL, {
        method: 'POST',
        headers,
        body: payload,
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        const fallbackDetail = await response.text();
        throw new HttpError(502, 'AI provider request failed', {
          code: 'AI_PROVIDER_ERROR',
          details: fallbackDetail.slice(0, 500),
        });
      }
    } else {
      throw new HttpError(502, 'AI provider request failed', {
        code: 'AI_PROVIDER_ERROR',
        details: detail.slice(0, 500),
      });
    }
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const content = data.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('');
  if (!content || !content.trim()) {
    throw new HttpError(502, 'AI provider returned no response', { code: 'AI_EMPTY_RESPONSE' });
  }

  return content;
}

export function streamGeminiChat(
  apiKey: string,
  messages: ChatMessage[],
  doneFrame: DoneFrame,
  usageCookie: string | null,
  fallbackMessage?: string
): Promise<Response> {
  const payload = JSON.stringify(toGeminiPayload(messages));
  const headers = {
    'x-goog-api-key': apiKey,
    'Content-Type': 'application/json',
  };

  const fetchWithFallback = async (url: string): Promise<Response> => {
    let upstream = await fetch(url, {
      method: 'POST',
      headers,
      body: payload,
      signal: AbortSignal.timeout(60_000),
    });
    if (!upstream.ok) {
      const detail = await upstream.text();
      if (isRegionBlocked(detail) && fallbackMessage) {
        return fallbackSseResponse(fallbackMessage, doneFrame, usageCookie);
      }
      if ((isModelNotFound(detail) || isHighDemand(detail)) && url === GEMINI_STREAM_URL) {
        // Retry with fallback model once on 404 or 503 high demand
        upstream = await fetch(GEMINI_STREAM_FALLBACK_URL, {
          method: 'POST',
          headers,
          body: payload,
          signal: AbortSignal.timeout(60_000),
        });
        if (!upstream.ok) {
          const fallbackDetail = await upstream.text();
          if (isRegionBlocked(fallbackDetail) && fallbackMessage) {
            return fallbackSseResponse(fallbackMessage, doneFrame, usageCookie);
          }
          return jsonResponse(
            {
              success: false,
              error: 'AI provider request failed',
              code: 'AI_PROVIDER_ERROR',
              details: fallbackDetail.slice(0, 500),
            },
            200
          );
        }
        // fallback succeeded — fall through to stream piping
        return upstream;
      }
      return jsonResponse(
        {
          success: false,
          error: 'AI provider request failed',
          code: 'AI_PROVIDER_ERROR',
          details: detail.slice(0, 500),
        },
        200
      );
    }
    return upstream;
  };

  return fetchWithFallback(GEMINI_STREAM_URL)
    .then(async upstream => {
      // JSON errors or our own fallback SSE should be returned directly (fallback has X-Haven-Fallback header)
      if (
        upstream.headers.get('Content-Type')?.includes('application/json') ||
        upstream.headers.get('X-Haven-Fallback') === '1'
      ) {
        return upstream;
      }
      if (!upstream.body) {
        return jsonResponse(
          { success: false, error: 'AI provider returned no stream', code: 'AI_EMPTY_RESPONSE' },
          200
        );
      }

      const encoder = new TextEncoder();
      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();

      void (async () => {
        const reader = upstream.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const payload = trimmed.slice(5).trim();
              if (!payload || payload === '[DONE]') continue;
              try {
                const parsed = JSON.parse(payload) as {
                  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
                };
                const delta = parsed.candidates?.[0]?.content?.parts
                  ?.map(p => p.text ?? '')
                  .join('');
                if (delta) {
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
                }
              } catch {
                // ignore malformed upstream frames
              }
            }
          }
          await writer.write(
            encoder.encode(`data: ${JSON.stringify({ ...doneFrame, done: true })}\n\n`)
          );
        } catch {
          await writer.write(
            encoder.encode(
              `data: ${JSON.stringify({ done: true, error: 'stream interrupted' })}\n\n`
            )
          );
        } finally {
          await writer.close().catch(() => {});
        }
      })();

      const headers = new Headers({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      if (usageCookie) {
        headers.append('Set-Cookie', usageCookie);
      }

      return new Response(readable, { headers });
    })
    .catch(error => {
      const msg = error instanceof Error ? error.message : 'AI provider request failed';
      if (fallbackMessage && isRegionBlocked(msg)) {
        return fallbackSseResponse(fallbackMessage, doneFrame, usageCookie);
      }
      return jsonResponse(
        {
          success: false,
          error: msg,
          code: 'AI_PROVIDER_ERROR',
        },
        200
      );
    });
}
