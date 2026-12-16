import type { Dispatch, SetStateAction } from 'react';
import type { MessageThread as MessageThreadRow } from '@haven-space/contracts/messages';
import { Avatar } from '../../../shared/ui/Avatar';

export function MessageThreadHeader({
  row,
  title,
  originPropertyTitle,
  menuOpen,
  setMenuOpen,
  setReportOpen,
  block,
  remove,
}: {
  row: MessageThreadRow;
  title: string;
  originPropertyTitle: string | null;
  menuOpen: boolean;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
  setReportOpen: (open: boolean) => void;
  block: { mutate: (blocked: boolean) => void };
  remove: { mutate: () => void };
}) {
  return (
    <header className="flex items-start justify-between gap-3 border-b border-border bg-surface px-4 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar
          user={{
            avatar_url: row.counterpart_avatar_url,
            first_name: row.counterpart_first_name,
            last_name: row.counterpart_last_name,
          }}
          size={40}
        />
        <div className="min-w-0">
          <h2 className="truncate font-semibold text-ink">{title}</h2>
          {originPropertyTitle ? (
            <p className="truncate text-xs text-gray-ink">About {originPropertyTitle}</p>
          ) : null}
        </div>
      </div>

      <div className="relative shrink-0">
        <button
          type="button"
          aria-label="Conversation actions"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(value => !value)}
          onKeyDown={event => {
            if (event.key === 'Escape') setMenuOpen(false);
          }}
          className="rounded-full px-2 py-1 text-lg leading-none text-gray-ink hover:bg-subtle"
        >
          ⋯
        </button>
        {menuOpen ? (
          <div className="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-border bg-surface py-1 shadow-lg">
            <button
              type="button"
              className="block w-full px-3 py-2 text-left text-sm text-gray-ink hover:bg-subtle"
              onClick={() => block.mutate(row.blocked_by_me !== 1)}
            >
              {row.blocked_by_me === 1 ? 'Unblock this person' : 'Block this person'}
            </button>
            <button
              type="button"
              className="block w-full px-3 py-2 text-left text-sm text-gray-ink hover:bg-subtle"
              onClick={() => {
                setMenuOpen(false);
                setReportOpen(true);
              }}
            >
              Report conversation
            </button>
            <button
              type="button"
              className="block w-full px-3 py-2 text-left text-sm text-error-ink hover:bg-error-tint"
              onClick={() => remove.mutate()}
            >
              Delete for me
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
