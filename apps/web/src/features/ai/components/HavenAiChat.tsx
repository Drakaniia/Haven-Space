import type { AiRoomMatches } from '@haven-space/contracts/ai';
import type { AiHistoryMessage } from '../ai.api';
import { Icon } from '../../../shared/ui/Icon';
import { AiRoomMatchCards } from './AiRoomMatchCards';

/**
 * Starter questions. Haven AI is given the current listings plus general knowledge of the app, so
 * these stay within what it can actually answer (rooms, and how things work here).
 */
const SUGGESTIONS = [
  'Which rooms are under ₱5,000 a month?',
  'Which rooms have air-conditioning?',
  'What should I check when I visit a room?',
  'How do I log a rent payment?',
];

function AiMark({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  const box = size === 'lg' ? 'h-12 w-12 rounded-2xl' : 'h-8 w-8 rounded-xl';
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center bg-mint text-primary ${box}`}
    >
      <Icon name="sparkles" size={size === 'lg' ? 24 : 16} />
    </span>
  );
}

function AssistantMessage({
  children,
  matches,
}: {
  children: React.ReactNode;
  matches?: AiRoomMatches;
}) {
  return (
    <div className="flex items-start gap-3">
      <AiMark />
      <div className="min-w-0 flex-1 pt-1">
        <p className="text-xs font-semibold text-gray-ink">Haven AI</p>
        <div className="mt-1 whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-ink">
          {children}
        </div>
        {matches ? <AiRoomMatchCards matches={matches} /> : null}
      </div>
    </div>
  );
}

export function HavenAiEmptyState({
  guestBlocked,
  sendMessage,
}: {
  guestBlocked: boolean;
  sendMessage: (message: string) => void;
}) {
  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center px-4 py-10 sm:px-6">
      <div className="rise-in">
        <AiMark size="lg" />
        <h1 className="display-lg mt-6 text-ink">What are you looking for?</h1>
        <p className="mt-4 max-w-lg text-lg leading-relaxed text-gray-ink">
          Ask Haven AI about the rooms listed here, or how renting through Haven works. It answers
          in plain language and points you to the right page.
        </p>
      </div>

      <div className="mt-10">
        <p className="text-sm font-semibold text-ink">Try asking</p>
        <ul className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
          {SUGGESTIONS.map(suggestion => (
            <li key={suggestion}>
              <button
                type="button"
                disabled={guestBlocked}
                onClick={() => sendMessage(suggestion)}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[0.9375rem] text-ink transition-colors hover:bg-subtle focus-visible:bg-subtle disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-transparent"
              >
                <Icon name="search" size={16} className="text-primary" />
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function HavenAiConversation({
  history,
  loading,
  streamingContent,
  error,
  dailyLimitHit,
}: {
  history: AiHistoryMessage[];
  loading: boolean;
  streamingContent: string;
  error: string | null;
  dailyLimitHit: boolean;
}) {
  return (
    <div
      role="log"
      aria-label="Conversation with Haven AI"
      aria-busy={loading}
      className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-8 sm:px-6"
    >
      {history.map((msg, index) =>
        msg.role === 'user' ? (
          <div key={index} className="flex justify-end">
            <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary-strong px-4 py-3 text-[0.9375rem] leading-relaxed text-white sm:max-w-[75%]">
              <span className="sr-only">You: </span>
              {msg.content}
            </p>
          </div>
        ) : (
          <AssistantMessage key={index} matches={msg.matches}>
            {msg.content}
          </AssistantMessage>
        )
      )}

      {loading ? (
        <AssistantMessage>
          {streamingContent ? (
            <>
              {streamingContent}
              <span
                aria-hidden="true"
                className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-primary align-middle"
              />
            </>
          ) : (
            <span className="inline-flex items-center gap-2 text-gray-ink">
              <span aria-hidden="true" className="flex gap-1">
                {[0, 1, 2].map(i => (
                  <span
                    key={i}
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary"
                    style={{ animationDelay: `${i * 0.2}s` }}
                  />
                ))}
              </span>
              Thinking
            </span>
          )}
        </AssistantMessage>
      ) : null}

      {error ? (
        <p
          role="alert"
          className={`rounded-xl border px-4 py-3 text-sm ${
            dailyLimitHit
              ? 'border-warning-border bg-warning-tint text-warning-ink'
              : 'border-error-border bg-error-tint text-error-ink'
          }`}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
