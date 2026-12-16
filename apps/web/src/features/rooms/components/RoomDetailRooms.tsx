import type { ListingDetail, RoomDetail } from '@haven-space/contracts/listings';
import { buttonClasses } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import {
  cleanRoomType,
  formatPrice,
  freeSlotsLabel,
  isRoomAvailable,
  roomStatusLabel,
} from './detail-helpers';
import { DetailSection, FilterChip, PLACEHOLDER_IMAGE, roomTone } from './RoomDetailParts';

export function RoomDetailRooms({
  listing,
  roomTypeFilters,
  roomFilter,
  setRoomFilter,
  filteredRooms,
  activeRoomId,
  setSelectedRoomId,
}: {
  listing: ListingDetail;
  roomTypeFilters: string[];
  roomFilter: string;
  setRoomFilter: (filter: string) => void;
  filteredRooms: RoomDetail[];
  activeRoomId: number | null;
  setSelectedRoomId: (id: number) => void;
}) {
  return (
    <DetailSection
      title="Rooms"
      id="rooms"
      aside={
        roomTypeFilters.length > 1 ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter rooms by type">
            <FilterChip active={roomFilter === 'all'} onClick={() => setRoomFilter('all')}>
              All
            </FilterChip>
            {roomTypeFilters.map(type => (
              <FilterChip
                key={type}
                active={roomFilter === type}
                onClick={() => setRoomFilter(type)}
              >
                {type}
              </FilterChip>
            ))}
          </div>
        ) : null
      }
    >
      {filteredRooms.length > 0 ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {filteredRooms.map(room => {
            const status = roomStatusLabel(room);
            const bookable = isRoomAvailable(room);
            const selected = bookable && room.id === activeRoomId;
            const roomImage = room.images[0];
            return (
              <li
                key={room.id}
                className={`flex flex-col overflow-hidden rounded-2xl border bg-surface shadow-card transition-[border-color,box-shadow] duration-200 ${
                  selected ? 'border-primary ring-4 ring-primary/10' : 'border-border/80'
                }`}
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-subtle">
                  {roomImage ? (
                    <img
                      src={roomImage}
                      alt=""
                      className="h-full w-full object-cover"
                      onError={e => {
                        e.currentTarget.src = PLACEHOLDER_IMAGE;
                      }}
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-muted">
                      <Icon name="photo" size={24} />
                    </span>
                  )}
                  <span className="absolute left-3 top-3">
                    <StatusBadge status={roomTone(room)} label={status.label} />
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="truncate font-semibold text-ink">
                      {cleanRoomType(room)}
                      {room.roomNumber ? (
                        <span className="font-normal text-gray-ink"> · {room.roomNumber}</span>
                      ) : null}
                    </h3>
                    <p className="tabular shrink-0 font-semibold text-ink">
                      {formatPrice(room.price)}
                      <span className="text-xs font-normal text-gray-ink"> / mo</span>
                    </p>
                  </div>
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-gray-ink">
                    <span>
                      {room.capacity} {room.capacity === 1 ? 'person' : 'people'}
                    </span>
                    <span>{freeSlotsLabel(room)}</span>
                    {room.size ? <span>{room.size} sqm</span> : null}
                    {room.furnishing && room.furnishing !== 'Not specified' ? (
                      <span>{room.furnishing}</span>
                    ) : null}
                  </p>
                  {room.deposit > 0 ? (
                    <p className="mt-1 text-sm text-gray-ink">
                      Deposit{' '}
                      <span className="tabular font-medium text-ink">
                        {formatPrice(room.deposit)}
                      </span>
                    </p>
                  ) : null}
                  {room.description ? (
                    <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-gray-ink">
                      {room.description}
                    </p>
                  ) : null}
                  <div className="mt-auto pt-4">
                    {bookable ? (
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedRoomId(room.id)}
                        className={buttonClasses({
                          variant: selected ? 'primary' : 'outline',
                          size: 'sm',
                          className: 'w-full',
                        })}
                      >
                        {selected ? (
                          <>
                            <Icon name="check" size={14} />
                            Selected
                          </>
                        ) : (
                          'Choose this room'
                        )}
                      </button>
                    ) : (
                      <p className="text-sm text-muted">Not taking boarders right now</p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-border-strong p-6 text-center text-sm text-gray-ink">
          {listing.rooms.length === 0
            ? 'The landlord hasn’t listed individual rooms yet.'
            : 'No rooms of this type. Try another filter.'}
        </p>
      )}
    </DetailSection>
  );
}
