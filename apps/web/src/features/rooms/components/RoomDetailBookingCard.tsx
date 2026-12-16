import { Link } from '@tanstack/react-router';
import type { ListingDetail, RoomDetail } from '@haven-space/contracts/listings';
import { buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { cleanRoomType, formatAmount, formatPrice, freeSlotsLabel } from './detail-helpers';
import { SummaryRow } from './RoomDetailParts';

export function RoomDetailBookingCard({
  listing,
  activeRoom,
  activeRoomId,
  setSelectedRoomId,
  availableRooms,
  headlinePrice,
  canApply,
  openLabel,
  applyHref,
  applyLabel,
  secondaryHref,
  roomSearch,
  readOnly = false,
}: {
  listing: ListingDetail;
  activeRoom: RoomDetail | null;
  activeRoomId: number | null;
  setSelectedRoomId: (id: number) => void;
  availableRooms: RoomDetail[];
  headlinePrice: number;
  canApply: boolean;
  openLabel: string;
  applyHref: string;
  applyLabel: string;
  secondaryHref: string;
  roomSearch: { room: string } | undefined;
  readOnly?: boolean;
}) {
  return (
    <aside className="hidden lg:block" aria-label="Book this place">
      <div className="sticky top-24">
        <Card padding="p-6">
          <p className="text-sm text-gray-ink">
            {activeRoom ? cleanRoomType(activeRoom) + ' room' : 'Rent from'}
          </p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular font-display text-[2.25rem] font-medium leading-none tracking-[-0.025em] text-clay">
              {formatPrice(headlinePrice)}
            </span>
            <span className="text-gray-ink">/ month</span>
          </p>
          <div className="mt-3">
            <StatusBadge status={canApply ? 'available' : 'full'} label={openLabel} />
          </div>

          <dl className="mt-5 space-y-2.5 border-t border-border pt-5 text-sm">
            <SummaryRow label="Move in" value={listing.availability || 'Now'} />
            <SummaryRow
              label="Deposit"
              value={
                activeRoom && activeRoom.deposit > 0
                  ? formatPrice(activeRoom.deposit)
                  : formatAmount(listing.deposit)
              }
            />
            <SummaryRow label="Advance" value={listing.advance || '1 month'} />
          </dl>

          {availableRooms.length > 1 ? (
            <div className="mt-5 border-t border-border pt-5">
              <p id="booking-room-label" className="text-sm font-semibold text-ink">
                Choose a room
              </p>
              <div
                className="mt-2.5 space-y-2"
                role="radiogroup"
                aria-labelledby="booking-room-label"
              >
                {availableRooms.map(room => {
                  const selected = room.id === activeRoomId;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedRoomId(room.id)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-[border-color,background-color] duration-150 ${
                        selected
                          ? 'border-primary bg-mint/50'
                          : 'border-border hover:border-border-strong'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                            selected ? 'border-primary' : 'border-border-strong'
                          }`}
                        >
                          {selected ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-ink">
                            {cleanRoomType(room)}
                            {room.roomNumber ? ` · ${room.roomNumber}` : ''}
                          </span>
                          <span className="block text-xs text-gray-ink">
                            {freeSlotsLabel(room)}
                          </span>
                        </span>
                      </span>
                      <span className="tabular shrink-0 text-sm font-semibold text-ink">
                        {formatPrice(room.price)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {readOnly ? (
            <p className="mt-6 rounded-xl bg-subtle px-4 py-3 text-center text-sm font-medium text-gray-ink">
              View-only (Landlord account)
            </p>
          ) : (
            <>
              <div className="mt-6 flex flex-col gap-2.5">
                {canApply ? (
                  <Link
                    to={applyHref}
                    search={roomSearch}
                    className={buttonClasses({ size: 'lg', className: 'w-full' })}
                  >
                    {applyLabel}
                  </Link>
                ) : (
                  <p className="rounded-xl bg-subtle px-4 py-3 text-center text-sm text-gray-ink">
                    No rooms are open right now. You can still request a tour or message the
                    landlord.
                  </p>
                )}
                <Link
                  to={secondaryHref}
                  search={roomSearch}
                  className={buttonClasses({ variant: 'outline', size: 'lg', className: 'w-full' })}
                >
                  <Icon name="calendarDays" size={18} />
                  Request a tour
                </Link>
              </div>
              <p className="mt-4 text-center text-xs leading-relaxed text-gray-ink">
                Payment details are shared after the landlord accepts your application.
              </p>
            </>
          )}
        </Card>
      </div>
    </aside>
  );
}
