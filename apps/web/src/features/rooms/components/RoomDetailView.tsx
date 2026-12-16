import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useAuth } from '../../auth/auth-context';
import { osmEmbedUrl } from '../maps';
import {
  BOARDER_MESSAGES_PATH,
  BROWSE_LISTINGS_PATH,
  boarderApplyPath,
  boarderTourPath,
  loginRedirectPath,
} from '../../../shared/navigation/routes';
import type { SimilarProperty } from '@haven-space/contracts/auth';
import type { ListingDetail } from '@haven-space/contracts/listings';
import { useMapLocation } from '../use-map-location';
import { buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { MapLocationControl } from './MapLocationControl';
import { SaveButton } from './SaveButton';
import {
  capitalize,
  cleanRoomType,
  formatPrice,
  freeSlotsLabel,
  genderInfo,
  isRoomAvailable,
} from './detail-helpers';
import { DetailSection, Fact, Gallery, listingBadge } from './RoomDetailParts';
import { RoomDetailAmenitiesRules } from './RoomDetailAmenitiesRules';
import { RoomDetailBookingCard } from './RoomDetailBookingCard';
import { RoomDetailReviews } from './RoomDetailReviews';
import { RoomDetailRooms } from './RoomDetailRooms';
import { RoomDetailSimilar } from './RoomDetailSimilar';

function ListingMap({
  latitude,
  longitude,
  title,
}: {
  latitude: number;
  longitude: number;
  title: string;
}) {
  // The bbox math lives in `lib/maps` so the listing marker and the user's position are framed
  // identically (spec `map-use-location` R11).
  return (
    <iframe
      title={`Map of ${title}`}
      src={osmEmbedUrl(latitude, longitude)}
      className="h-[320px] w-full rounded-xl border-0 bg-subtle sm:h-[420px]"
      loading="lazy"
    />
  );
}

export function RoomDetailView({
  listing,
  showSave = false,
  applyTo,
  similar = [],
}: {
  listing: ListingDetail;
  showSave?: boolean;
  applyTo?: string;
  similar?: SimilarProperty[];
}) {
  // No auto-apply here: this map's default is the listing itself, and re-centring it on a
  // remembered user position would hide the listing the page opened the map to show.
  const mapLocation = useMapLocation({ autoApply: false });
  const [roomFilter, setRoomFilter] = useState('all');
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const { isAuthenticated, user } = useAuth();
  // A signed-in boarder applies through the in-shell form; everyone else has to
  // authenticate first. The session only exists client-side, so the signed-out
  // link is what the server renders — the client re-renders with the real
  // destination once auth hydrates.
  const isBoarder = isAuthenticated && user?.role === 'boarder';
  const isLandlord = isAuthenticated && user?.role === 'landlord';

  const images = useMemo(() => {
    if (listing.images.length > 0) return listing.images;
    return listing.coverImage ? [listing.coverImage] : [];
  }, [listing.images, listing.coverImage]);

  const hasCoords = typeof listing.latitude === 'number' && typeof listing.longitude === 'number';
  const availableRooms = useMemo(() => listing.rooms.filter(isRoomAvailable), [listing.rooms]);
  const gender = genderInfo(listing.genderPreference);

  const roomTypeFilters = useMemo(() => {
    const seen = new Set<string>();
    for (const room of listing.rooms) {
      const cleaned = cleanRoomType(room);
      if (cleaned && cleaned !== 'Room') seen.add(cleaned);
    }
    return Array.from(seen);
  }, [listing.rooms]);

  const filteredRooms = useMemo(() => {
    if (roomFilter === 'all') return listing.rooms;
    return listing.rooms.filter(
      room => cleanRoomType(room).toLowerCase() === roomFilter.toLowerCase()
    );
  }, [listing.rooms, roomFilter]);

  const activeRoomId = selectedRoomId ?? availableRooms[0]?.id ?? null;
  const activeRoom = availableRooms.find(room => room.id === activeRoomId) ?? null;
  const roomParam = activeRoomId ? String(activeRoomId) : '';
  const applyPath = boarderApplyPath(listing.id);
  // Guests are sent to login and come back to the form itself, not to this page.
  const authRedirect = loginRedirectPath(applyPath);
  const applyHref = applyTo ?? (isBoarder ? applyPath : authRedirect);
  // Apply/tour/messaging all live inside the boarder shell, so an explicit
  // `applyTo` (in-shell callers) and a signed-in boarder share the same gate.
  const inBoarderFlow = Boolean(applyTo) || isBoarder;
  const tourPath = boarderTourPath(listing.id);
  const secondaryHref = inBoarderFlow ? tourPath : authRedirect;
  // The chosen room travels with the boarder into the apply/tour forms; a guest's
  // login link carries its own `redirect`, so it gets no extra search.
  const roomSearch = inBoarderFlow ? { room: roomParam } : undefined;
  // Messaging lives in the boarder shell and is gated on a session, never on a
  // tenancy (spec `messages-feature-review` D12/R14). Guests still authenticate
  // first, and the inbox then opens the thread for *this* listing.
  const contactHref = inBoarderFlow ? BOARDER_MESSAGES_PATH : authRedirect;
  const contactSearch = inBoarderFlow ? { compose: listing.id } : undefined;
  const browseHref = BROWSE_LISTINGS_PATH;

  const descriptionParagraphs = listing.description
    .split(/\n\s*\n/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean);

  const rules =
    listing.houseRules.length > 0
      ? listing.houseRules
      : listing.propertyRules
      ? [listing.propertyRules]
      : [];

  const address = [listing.address, listing.city, listing.province].filter(Boolean).join(', ');
  const hasRating = listing.reviews > 0 && listing.rating > 0;
  const headlinePrice = activeRoom?.price ?? listing.price;
  const canApply = availableRooms.length > 0;
  const openLabel =
    availableRooms.length > 0
      ? `${availableRooms.length} of ${listing.totalRooms || listing.rooms.length} rooms open`
      : 'Fully booked';

  const applyLabel = inBoarderFlow ? 'Apply for this room' : 'Log in to apply';

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 lg:pb-12">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="text-sm">
        <ol className="flex min-w-0 items-center gap-1.5">
          <li>
            <Link to={browseHref} className="font-medium text-primary hover:underline">
              Find a room
            </Link>
          </li>
          <li aria-hidden="true" className="text-muted">
            <Icon name="chevronRight" size={14} />
          </li>
          <li className="min-w-0">
            <span aria-current="page" className="block truncate text-gray-ink">
              {listing.title}
            </span>
          </li>
        </ol>
      </nav>

      {/* Title block */}
      <header className="rise-in mt-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          {listing.badges.length > 0 ? (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {listing.badges.map(badge => {
                const meta = listingBadge(badge);
                return (
                  <StatusBadge
                    key={badge}
                    status={meta.status}
                    label={meta.label}
                    icon={meta.icon}
                  />
                );
              })}
            </div>
          ) : null}
          <h1 className="display-lg max-w-3xl text-ink">{listing.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-gray-ink">
            <span className="flex items-center gap-1.5">
              <Icon name="location" size={16} className="shrink-0 text-primary" />
              {address || 'Address shared by the landlord'}
            </span>
            {hasRating ? (
              <span className="tabular flex items-center gap-1.5">
                <span aria-hidden="true" className="text-ink">
                  ★
                </span>
                <span className="font-semibold text-ink">{listing.rating.toFixed(1)}</span>(
                {listing.reviews} review{listing.reviews === 1 ? '' : 's'})
              </span>
            ) : null}
            <span>{openLabel}</span>
          </div>
        </div>
        {showSave || isBoarder ? <SaveButton propertyId={listing.id} /> : null}
      </header>

      {/* Gallery */}
      <section className="mt-6" aria-label="Photos">
        <Gallery images={images} title={listing.title} />
      </section>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
        {/* Left column */}
        <div className="flex min-w-0 flex-col gap-10">
          {/* Quick facts */}
          <Card padding="p-0">
            <dl className="grid grid-cols-2 divide-border sm:grid-cols-4 sm:divide-x [&>div]:p-4 sm:[&>div]:p-5">
              <Fact
                icon="users"
                label="Room types"
                value={capitalize(listing.roomTypes) || 'Ask the landlord'}
              />
              <Fact
                icon="calendar"
                label="Availability"
                value={listing.availability || 'Contact for availability'}
              />
              <Fact
                icon="clock"
                label="Minimum stay"
                value={listing.minStay || '1 month or longer'}
              />
              <Fact icon={gender.icon} label="Who can stay" value={gender.label} />
            </dl>
          </Card>

          <DetailSection title="About this place">
            {descriptionParagraphs.length > 0 ? (
              <div className="max-w-[68ch] space-y-3 leading-relaxed text-gray-ink">
                {descriptionParagraphs.map(paragraph => (
                  <p key={paragraph.slice(0, 40)}>{paragraph}</p>
                ))}
              </div>
            ) : (
              <p className="text-gray-ink">The landlord hasn&apos;t written a description yet.</p>
            )}
          </DetailSection>

          {/* Rooms */}
          <RoomDetailRooms
            listing={listing}
            roomTypeFilters={roomTypeFilters}
            roomFilter={roomFilter}
            setRoomFilter={setRoomFilter}
            filteredRooms={filteredRooms}
            activeRoomId={activeRoomId}
            setSelectedRoomId={setSelectedRoomId}
          />

          <RoomDetailAmenitiesRules listing={listing} rules={rules} />

          <DetailSection title="Location">
            <p className="mb-4 flex items-start gap-1.5 text-sm text-gray-ink">
              <Icon name="location" size={16} className="mt-0.5 shrink-0 text-primary" />
              {address || 'Address shared by the landlord'}
            </p>
            {hasCoords ? (
              <>
                <MapLocationControl state={mapLocation} resetLabel="Reset to listing" />
                <ListingMap
                  latitude={mapLocation.coordinates?.latitude ?? (listing.latitude as number)}
                  longitude={mapLocation.coordinates?.longitude ?? (listing.longitude as number)}
                  title={mapLocation.coordinates ? 'your location' : listing.title}
                />
              </>
            ) : (
              <p className="rounded-2xl border border-dashed border-border-strong p-6 text-center text-sm text-gray-ink">
                This property hasn&apos;t been pinned on the map yet.
              </p>
            )}
          </DetailSection>

          <DetailSection title="Your landlord">
            <Card>
              <div className="flex flex-wrap items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-mint text-primary">
                  <Icon name="userCircle" size={26} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">
                    {listing.landlord?.name || 'Property owner'}
                  </p>
                  <p className="tabular mt-0.5 text-sm text-gray-ink">
                    {listing.landlord?.properties ?? 0} propert
                    {(listing.landlord?.properties ?? 0) === 1 ? 'y' : 'ies'} on Haven Space
                    {listing.landlord?.rating
                      ? ` · ${listing.landlord.rating.toFixed(1)} rating`
                      : ''}
                  </p>
                </div>
                {!isLandlord ? (
                  <Link
                    to={contactHref}
                    search={contactSearch}
                    className={buttonClasses({ variant: 'outline', size: 'sm' })}
                  >
                    <Icon name="chat" size={16} />
                    {inBoarderFlow ? 'Message landlord' : 'Log in to message'}
                  </Link>
                ) : null}
              </div>
            </Card>
          </DetailSection>

          <RoomDetailReviews listing={listing} hasRating={hasRating} />
        </div>

        {/* Right column: the booking card (desktop). Phones get the action bar below. */}
        <RoomDetailBookingCard
          listing={listing}
          activeRoom={activeRoom}
          activeRoomId={activeRoomId}
          setSelectedRoomId={setSelectedRoomId}
          availableRooms={availableRooms}
          headlinePrice={headlinePrice}
          canApply={canApply}
          openLabel={openLabel}
          applyHref={applyHref}
          applyLabel={applyLabel}
          secondaryHref={secondaryHref}
          roomSearch={roomSearch}
          readOnly={isLandlord}
        />
      </div>

      {/* Similar properties */}
      <RoomDetailSimilar similar={similar} />

      {/* Phones and tablets: the booking summary as a pinned action bar. `sticky` rather than
          `fixed`, so it settles at the end of the page instead of covering the footer. */}
      <div className="chrome-float sticky bottom-0 z-30 -mx-4 mt-10 border-t border-border pb-[env(safe-area-inset-bottom)] sm:-mx-6 lg:hidden">
        <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline gap-1">
              <span className="tabular font-display text-xl font-medium leading-none text-clay">
                {formatPrice(headlinePrice)}
              </span>
              <span className="text-xs text-gray-ink">/ month</span>
            </p>
            <p className="mt-1 truncate text-xs text-gray-ink">
              {activeRoom
                ? `${cleanRoomType(activeRoom)}${
                    activeRoom.roomNumber ? ` · ${activeRoom.roomNumber}` : ''
                  } · ${freeSlotsLabel(activeRoom)}`
                : openLabel}
            </p>
          </div>
          {isLandlord ? (
            <span className="rounded-lg bg-subtle px-3 py-1.5 text-xs font-medium text-gray-ink">
              View-only (Landlord account)
            </span>
          ) : (
            <>
              <Link
                to={secondaryHref}
                search={roomSearch}
                aria-label="Request a tour"
                className={buttonClasses({ variant: 'outline', className: 'px-3 sm:px-4' })}
              >
                <Icon name="calendarDays" size={18} />
                <span className="hidden sm:inline">Tour</span>
              </Link>
              {canApply ? (
                <Link to={applyHref} search={roomSearch} className={buttonClasses()}>
                  {inBoarderFlow ? 'Apply' : 'Log in to apply'}
                </Link>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
