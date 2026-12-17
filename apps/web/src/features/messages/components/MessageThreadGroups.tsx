import type { MessageDayGroup } from '../messages';
import { relativeTime } from '../messages';
import { AuthedImage, AuthedLink } from '../../files/AuthedFile';

export function MessageThreadGroups({
  groups,
  title,
  me,
  payload,
}: {
  groups: MessageDayGroup[];
  title: string;
  me: number | null;
  payload: { properties: Record<string, string> };
}) {
  return groups.length === 0 ? (
    <p className="py-8 text-center text-sm text-gray-ink">
      No messages yet — say hello to {title}.
    </p>
  ) : (
    groups.map(group => (
      <section key={group.key}>
        <p className="mb-3 text-center text-xs font-medium uppercase tracking-wider text-muted">
          {group.label}
        </p>
        <ul className="space-y-3">
          {group.messages.map(message => {
            const mine = message.sender_id === me;
            const chipTitle = message.property_id
              ? payload.properties[String(message.property_id)]
              : null;

            return (
              <li key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm shadow-card ${
                    mine ? 'bg-mint text-ink' : 'bg-surface text-ink'
                  } ${'pending' in message ? 'opacity-60' : ''}`}
                >
                  {chipTitle ? (
                    <p className="mb-1 inline-block rounded-full bg-subtle px-2 py-0.5 text-[11px] text-gray-ink">
                      {chipTitle}
                    </p>
                  ) : null}
                  {message.body ? (
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                  ) : null}
                  {message.attachments.length > 0 ? (
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {message.attachments.map((attachment, index) => (
                        <li key={`${message.id}-${index}`}>
                          <AuthedLink href={attachment.url}>
                            <AuthedImage
                              src={attachment.url}
                              alt={`Attached image ${index + 1}`}
                              className="h-28 w-28 rounded-lg object-cover"
                            />
                          </AuthedLink>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p
                    className="mt-1 text-right text-[11px] text-gray-ink"
                    title={new Date(message.created_at).toLocaleString()}
                  >
                    {'pending' in message ? 'Sending…' : relativeTime(message.created_at)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    ))
  );
}
