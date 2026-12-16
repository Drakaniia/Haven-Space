import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import {
  counterpartName,
  groupMessagesByDay,
  inquiryDraft,
  latestMessageId,
  messagesPath,
  REPORT_REASONS,
} from '../messages';
import { ApiRequestError } from '../../../shared/api/http';
import {
  deleteThread,
  getThread,
  markThreadRead,
  reportThread,
  sendMessage,
  setThreadBlock,
  uploadMessageAttachments,
} from '../messages.api';
import { useAuth } from '../../auth/auth-context';
import type {
  MessageThread as MessageThreadRow,
  ThreadMessage,
} from '@haven-space/contracts/messages';
import { Button } from '../../../shared/ui/Button';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Spinner } from '../../../shared/ui/Spinner';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { MessageComposer } from './MessageComposer';
import { MessageThreadGroups } from './MessageThreadGroups';
import { MessageThreadHeader } from './MessageThreadHeader';
import { MessageThreadReportModal } from './MessageThreadReportModal';

interface PendingMessage extends ThreadMessage {
  pending: true;
}

/**
 * One open conversation (spec `messages-feature-review` §4.3/§4.5).
 *
 * Polls every 5s (D22) but the draft lives in `MessageComposer`'s state, so a
 * refetch can never clear typing (F13/R18). Sends are optimistic with a rollback
 * on failure (R19); opening the thread is the only writer of read state (R8).
 */
export function MessageThread({
  role,
  threadId,
  draftPropertyId = null,
}: {
  role: 'landlord' | 'boarder';
  threadId: number;
  /** Set by the listing CTA: prefill the first message with that listing (R14/§4.4). */
  draftPropertyId?: number | null;
}) {
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toasts, push, dismiss } = useToasts();
  const [olderMessages, setOlderMessages] = useState<ThreadMessage[]>([]);
  const [olderCursor, setOlderCursor] = useState<number | null>(null);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0].value);
  const [reportDetails, setReportDetails] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const readCursorRef = useRef<number | null>(null);
  const announceRef = useRef<number | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const thread = useQuery({
    queryKey: ['message-thread', threadId],
    queryFn: () => getThread(token!, threadId),
    enabled: Boolean(token),
    refetchInterval: 5_000,
    refetchOnWindowFocus: true,
  });

  const payload = thread.data?.data;
  const row: MessageThreadRow | undefined = payload?.thread;
  const messages = [...olderMessages, ...(payload?.messages ?? [])];
  const me = user?.id ?? null;
  const blockedBy = payload?.blocked_by ?? null;

  const refreshInbox = () => {
    void queryClient.invalidateQueries({ queryKey: ['message-threads'] });
    void queryClient.invalidateQueries({ queryKey: ['message-unread'] });
  };

  // R8: opening a thread clears its unread state once per new inbound message.
  useEffect(() => {
    if (!token || !payload) return;

    const newestInbound = payload.messages.filter(message => message.sender_id !== me).at(-1);

    if (!newestInbound || readCursorRef.current === newestInbound.id) return;

    readCursorRef.current = newestInbound.id;
    void markThreadRead(token, threadId).then(refreshInbox);
  }, [token, threadId, payload, me]);

  // A message arriving by poll is announced once, politely (spec §7).
  useEffect(() => {
    const newest = latestMessageId(payload?.messages ?? []);

    if (newest === null) return;
    if (announceRef.current === null) {
      announceRef.current = newest;
      return;
    }
    if (newest !== announceRef.current) {
      announceRef.current = newest;
      setAnnouncement('New message received');
    }
  }, [payload]);

  // Reset paging when the pane switches threads.
  useEffect(() => {
    setOlderMessages([]);
    setOlderCursor(null);
    setPending([]);
    readCursorRef.current = null;
  }, [threadId]);

  // Land at the newest message when the thread opens, and follow new sends.
  useEffect(() => {
    const container = scrollRef.current;

    if (!container) return;

    const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 200;

    if (nearBottom) container.scrollTop = container.scrollHeight;
  }, [messages.length, threadId]);

  const loadEarlier = useMutation({
    mutationFn: () => {
      const oldest = messages[0]?.id ?? null;
      const before =
        olderCursor ?? (olderMessages.length > 0 ? oldest : payload?.next_before ?? null);

      return getThread(token!, threadId, before);
    },
    onSuccess: response => {
      const container = scrollRef.current;
      const previousHeight = container?.scrollHeight ?? 0;
      setOlderMessages(previous => [...response.data.messages, ...previous]);
      setOlderCursor(response.data.next_before);
      // "Load earlier" must not jump the reader: keep the same content in view.
      requestAnimationFrame(() => {
        if (container) container.scrollTop = container.scrollHeight - previousHeight;
      });
    },
    onError: failure =>
      push({
        tone: 'error',
        message:
          failure instanceof ApiRequestError ? failure.message : 'Could not load earlier messages.',
      }),
  });

  const send = useMutation({
    mutationFn: async ({ text, files }: { text: string; files: File[] }) => {
      const attachments = files.length ? (await uploadMessageAttachments(token!, files)).data : [];

      return sendMessage(token!, threadId, { body: text, attachments });
    },
    onMutate: ({ text, files }) => {
      const previews = files.map(file => URL.createObjectURL(file));
      const optimistic: PendingMessage = {
        id: -Date.now(),
        sender_id: me ?? 0,
        body: text,
        property_id: null,
        read_at: null,
        created_at: new Date().toISOString(),
        attachments: previews.map(url => ({ url, key: null })),
        pending: true,
      };

      setPending(previous => [...previous, optimistic]);

      return { optimisticId: optimistic.id, previews };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['message-thread', threadId] });
      refreshInbox();
    },
    onError: failure =>
      push({
        tone: 'error',
        message:
          failure instanceof ApiRequestError ? failure.message : 'Message could not be sent.',
      }),
    // The optimistic bubble is dropped once the real row is in the cache, so a
    // failed send never leaves a phantom message behind (R19).
    onSettled: (_data, _error, _variables, context) => {
      const saved = context as { optimisticId?: number; previews?: string[] } | undefined;

      saved?.previews?.forEach(url => URL.revokeObjectURL(url));
      setPending(previous => previous.filter(message => message.id !== saved?.optimisticId));
    },
  });

  const block = useMutation({
    mutationFn: (blocked: boolean) => setThreadBlock(token!, threadId, blocked),
    onSuccess: (_data, blocked) => {
      setMenuOpen(false);
      refreshInbox();
      void queryClient.invalidateQueries({ queryKey: ['message-thread', threadId] });
      push({
        tone: 'success',
        message: blocked ? 'You blocked this conversation.' : 'You unblocked this conversation.',
      });
    },
    onError: failure =>
      push({
        tone: 'error',
        message:
          failure instanceof ApiRequestError ? failure.message : 'Could not update the block.',
      }),
  });

  const remove = useMutation({
    mutationFn: () => deleteThread(token!, threadId),
    onSuccess: () => {
      refreshInbox();
      push({ tone: 'success', message: 'Conversation removed.' });
      void navigate({ to: role === 'landlord' ? '/landlord/messages' : '/boarder/messages' });
    },
    onError: failure =>
      push({
        tone: 'error',
        message:
          failure instanceof ApiRequestError
            ? failure.message
            : 'Could not remove the conversation.',
      }),
  });

  const report = useMutation({
    mutationFn: () =>
      reportThread(token!, threadId, {
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      }),
    onSuccess: response => {
      setReportOpen(false);
      setReportDetails('');
      push({
        tone: 'success',
        message: response.data.already_reported
          ? 'You already reported this conversation.'
          : 'Report submitted. Our team will review it.',
      });
    },
    onError: failure =>
      push({
        tone: 'error',
        message:
          failure instanceof ApiRequestError ? failure.message : 'Could not send the report.',
      }),
  });

  if (thread.isLoading) return <Spinner />;

  if (thread.error || !payload || !row) {
    return <ErrorState message={thread.error?.message ?? 'Conversation not found'} />;
  }

  const title = counterpartName(row);
  const originPropertyTitle = row.property_id
    ? payload.properties[String(row.property_id)] ?? row.property_title
    : row.property_title;
  const draftText =
    draftPropertyId && draftPropertyId === row.property_id
      ? inquiryDraft(originPropertyTitle)
      : draftPropertyId
      ? inquiryDraft(null)
      : '';

  const groups = groupMessagesByDay([...messages, ...pending]);

  return (
    <div className="flex min-h-[60vh] flex-col rounded-2xl border border-border bg-cream/60">
      <ToastStack toasts={toasts} onDismiss={dismiss} />

      {/* Below `lg` the list pane is hidden, so the thread owns the way back (D14). */}
      <Link
        to={messagesPath(role)}
        className="flex items-center gap-1.5 border-b border-border px-4 py-2 text-sm font-medium text-primary lg:hidden"
      >
        <span aria-hidden="true">←</span> All conversations
      </Link>

      <MessageThreadHeader
        row={row}
        title={title}
        originPropertyTitle={originPropertyTitle}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        setReportOpen={setReportOpen}
        block={block}
        remove={remove}
      />

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {payload.has_more || olderMessages.length > 0 ? (
          <div className="text-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loadEarlier.isPending}
              onClick={() => loadEarlier.mutate()}
            >
              {loadEarlier.isPending ? 'Loading…' : 'Load earlier messages'}
            </Button>
          </div>
        ) : null}

        <MessageThreadGroups groups={groups} title={title} me={me} payload={payload} />
      </div>

      <div className="border-t border-border bg-surface/60 p-3">
        {blockedBy === 'you' ? (
          <div className="rounded-xl border border-border bg-cream px-4 py-3">
            <p className="text-sm text-ink">You blocked this conversation.</p>
            <p className="mt-0.5 text-xs text-gray-ink">
              They cannot message you, and you cannot message them, until you unblock.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={block.isPending}
              onClick={() => block.mutate(false)}
            >
              Unblock
            </Button>
          </div>
        ) : blockedBy === 'them' ? (
          <div className="rounded-xl border border-border bg-cream px-4 py-3">
            <p className="text-sm text-ink">You can no longer message this person.</p>
            <p className="mt-0.5 text-xs text-gray-ink">
              This conversation stays readable. If you think it is abuse, report it from the menu
              above.
            </p>
          </div>
        ) : (
          <MessageComposer
            initialText={draftText}
            onSend={async ({ text, files }) => {
              await send.mutateAsync({ text, files });
            }}
          />
        )}
      </div>

      <MessageThreadReportModal
        reportOpen={reportOpen}
        setReportOpen={setReportOpen}
        reportReason={reportReason}
        setReportReason={setReportReason}
        reportDetails={reportDetails}
        setReportDetails={setReportDetails}
        report={report}
      />
    </div>
  );
}
