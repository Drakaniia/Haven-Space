import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { cleanRoomType, formatPrice, freeSlotsLabel } from './detail-helpers';
import { buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import type { RoomDetail } from '@haven-space/contracts/listings';

export type ApplyErrors = { room?: string; message?: string; terms?: string };

export function FormSection({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="mb-7 last-of-type:mb-6">
      <legend className="mb-3 flex items-center gap-2.5">
        <span className="tabular flex h-6 w-6 items-center justify-center rounded-full bg-mint text-xs font-semibold text-primary-dark">
          {n}
        </span>
        <span className="font-display text-lg font-medium text-ink">{title}</span>
      </legend>
      {children}
    </fieldset>
  );
}

export function CostLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-gray-ink">{label}</dt>
      <dd className="tabular font-medium text-ink">{value}</dd>
    </div>
  );
}

function NextStep({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-mint text-sm font-semibold text-primary-dark">
        {n}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-gray-ink">{children}</p>
      </div>
    </li>
  );
}

export function ApplyRoomChoice({
  id,
  availableRooms,
  roomId,
  setRoomId,
  fieldErrors,
  clearFieldError,
}: {
  id: string;
  availableRooms: RoomDetail[];
  roomId: string;
  setRoomId: (roomId: string) => void;
  fieldErrors: ApplyErrors;
  clearFieldError: (key: keyof ApplyErrors) => void;
}) {
  return (
    <FormSection n={1} title="Choose your room">
      {availableRooms.length > 0 ? (
        <div
          id="room-type-options"
          role="radiogroup"
          aria-label="Select room"
          aria-invalid={Boolean(fieldErrors.room)}
          aria-describedby={fieldErrors.room ? 'room-error' : undefined}
          className="space-y-2.5"
        >
          {availableRooms.map(room => {
            const selected = String(room.id) === roomId;
            return (
              <label
                key={room.id}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-4 transition-[border-color,background-color] duration-150 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary ${
                  selected
                    ? 'border-primary bg-mint/50'
                    : 'border-border-strong bg-surface hover:border-primary/50'
                }`}
              >
                <input
                  type="radio"
                  name="room-type"
                  value={room.id}
                  checked={selected}
                  onChange={() => {
                    setRoomId(String(room.id));
                    clearFieldError('room');
                  }}
                  className="sr-only"
                />
                <span className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      selected ? 'border-primary' : 'border-border-strong'
                    }`}
                  >
                    {selected ? <span className="h-2.5 w-2.5 rounded-full bg-primary" /> : null}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">
                      {cleanRoomType(room)}
                      {room.roomNumber ? (
                        <span className="font-normal text-gray-ink"> · {room.roomNumber}</span>
                      ) : null}
                    </span>
                    <span className="block text-xs text-gray-ink">
                      {room.capacity} {room.capacity === 1 ? 'person' : 'people'}
                      {room.size ? ` · ${room.size} sqm` : ''}
                      {room.furnishing && room.furnishing !== 'Not specified'
                        ? ` · ${room.furnishing}`
                        : ''}
                      {` · ${freeSlotsLabel(room)}`}
                    </span>
                  </span>
                </span>
                <span className="tabular shrink-0 text-sm font-semibold text-ink">
                  {formatPrice(room.price)}
                  <span className="font-normal text-gray-ink">/mo</span>
                </span>
              </label>
            );
          })}
          {fieldErrors.room ? (
            <p id="room-error" role="alert" className="text-sm text-error-ink">
              {fieldErrors.room}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border-strong p-6 text-center">
          <p className="font-display text-lg font-medium text-ink">No rooms open right now</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-gray-ink">
            Every room here is taken or under maintenance. You can still request a tour or message
            the landlord about upcoming openings.
          </p>
          <Link
            to="/boarder/find-a-room/$id/tour"
            params={{ id }}
            search={{ room: '' }}
            className={buttonClasses({ variant: 'outline', size: 'sm', className: 'mt-4' })}
          >
            Request a tour instead
          </Link>
        </div>
      )}
    </FormSection>
  );
}

export function ApplyNextSteps() {
  return (
    <Card padding="p-5 sm:p-6">
      <h2 className="font-display text-xl font-medium tracking-[-0.01em] text-ink">
        What happens next
      </h2>
      <ol className="mt-4 space-y-4">
        <NextStep n={1} title="The landlord reviews your application">
          You can follow its status in Applications.
        </NextStep>
        <NextStep n={2} title="You get notified">
          We&apos;ll let you know as soon as the landlord accepts or declines.
        </NextStep>
        <NextStep n={3} title="You confirm your booking">
          If accepted, choose how you&apos;ll pay and confirm to secure the room.
        </NextStep>
      </ol>
    </Card>
  );
}
