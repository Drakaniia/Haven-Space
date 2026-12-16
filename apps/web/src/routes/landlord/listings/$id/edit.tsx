import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { VerificationNotice } from '../../../../features/landlord/components/VerificationNotice';
import { Button, buttonClasses } from '../../../../shared/ui/Button';
import { Card } from '../../../../shared/ui/Card';
import { ErrorState } from '../../../../shared/ui/ErrorState';
import { Icon } from '../../../../shared/ui/Icon';
import { PageHeader } from '../../../../shared/ui/PageHeader';
import { Spinner } from '../../../../shared/ui/Spinner';
import { ApiRequestError } from '../../../../shared/api/http';
import {
  getProperty,
  getRooms,
  removePropertyAccess,
  updateListing,
  uploadPropertyPhotos,
} from '../../../../features/landlord/properties.api';
import { useAuth } from '../../../../features/auth/auth-context';
import {
  DEFAULT_LISTING_STATUS,
  DEFAULT_MIN_STAY,
  NOT_VISIBLE_TO_BOARDERS,
  PUBLISH_NEEDS_ROOM,
  listingModerationHint,
  listingUpdatePayload,
  normalizeMinStay,
  sharedPricingState,
  toListingStatusValue,
} from '../../../../features/properties/listing-status';
import { setPendingToast } from '../../../../shared/ui/pending-toast';
import { ToastStack, useToasts } from '../../../../shared/ui/Toast';
import {
  AMENITY_OPTIONS,
  EditListingPhotosCard,
} from '../../../../features/properties/components/EditListingParts';
import {
  EditListingFormFields,
  type EditListingFormState,
} from '../../../../features/properties/components/EditListingFormFields';
import {
  AuthorizedLandlordsCard,
  RemoveAccessDialog,
} from '../../../../features/properties/components/AuthorizedLandlordsSection';

export const Route = createFileRoute('/landlord/listings/$id/edit')({
  component: EditListingPage,
});

/**
 * The property-wide public information form (`edit-listing-property-info`).
 *
 * Rooms are **not** editable here: they are managed on the dedicated rooms page
 * (`/landlord/properties/$id/rooms`), so this form only reads the room rows to
 * derive the shared-pricing state and the publish precondition. It never sends
 * `total_rooms`/`capacity` — the old PUT path that created, deleted and re-priced
 * rooms in bulk (`D8`).
 */
function EditListingPage() {
  const { id } = Route.useParams();
  const { token, user } = useAuth();
  // Unverified landlords cannot save edits (API returns 403) — see BUG-09.
  const needsVerification = !user?.is_verified;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const { toasts, push, dismiss } = useToasts();
  const [uploading, setUploading] = useState(false);
  const [photosToDelete, setPhotosToDelete] = useState<string[]>([]);
  const [removeTarget, setRemoveTarget] = useState<{ id: number; name: string } | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const [removeError, setRemoveError] = useState<string | null>(null);

  const propertyId = Number(id);

  const property = useQuery({
    queryKey: ['landlord-property', propertyId],
    queryFn: () => getProperty(token!, propertyId),
    enabled: Boolean(token),
  });

  // The rooms are read-only context here: they decide whether the rent can be
  // presented as shared (D6) and whether publishing is allowed (R9). Rooms are
  // managed on the dedicated rooms page, so this form never renders or edits them.
  const rooms = useQuery({
    queryKey: ['landlord-rooms', propertyId],
    queryFn: () => getRooms(token!, propertyId),
    enabled: Boolean(token),
  });
  const roomRows = rooms.data?.data.rooms ?? [];

  const [form, setForm] = useState<EditListingFormState>({
    name: '',
    type: 'boarding-house',
    gender_preference: 'any',
    min_stay: DEFAULT_MIN_STAY,
    description: '',
    price: '',
    deposit: '',
    address: '',
    city: '',
    province: '',
    status: DEFAULT_LISTING_STATUS,
    latitude: null,
    longitude: null,
  });
  const [amenities, setAmenities] = useState<string[]>([]);
  const [sharedPricing, setSharedPricing] = useState(true);
  const [seeded, setSeeded] = useState(false);
  const [pricingSeeded, setPricingSeeded] = useState(false);

  // Seed the form once the property detail loads.
  const detail = property.data?.data as Record<string, unknown> | undefined;
  if (detail && !seeded) {
    setForm({
      name: String(detail.name ?? ''),
      type: String(detail.type ?? 'boarding-house'),
      gender_preference: String(detail.gender_preference ?? 'any'),
      min_stay: normalizeMinStay(detail.min_stay),
      description: String(detail.description ?? ''),
      price: String(Number(detail.monthlyPayment ?? detail.price ?? 0)),
      deposit: String(Number(detail.monthlyDeposit ?? detail.deposit ?? 0)),
      address: String(detail.address ?? ''),
      city: String(detail.city ?? ''),
      province: String(detail.province ?? ''),
      status: toListingStatusValue(detail.status, detail.listing_moderation_status as string),
      latitude: typeof detail.latitude === 'number' ? detail.latitude : null,
      longitude: typeof detail.longitude === 'number' ? detail.longitude : null,
    });
    setAmenities(
      Array.isArray(detail.amenities)
        ? detail.amenities.map(a => String(a)).filter(a => AMENITY_OPTIONS.includes(a))
        : []
    );
    setSeeded(true);
  }

  // The toggle's initial state comes from the rooms and is **not persisted** (D6):
  // it says whether the property's rent can honestly be presented as shared, so a
  // later room change must not silently flip it while the landlord is editing.
  const pricing = sharedPricingState(roomRows);
  if (rooms.isSuccess && !pricingSeeded) {
    setSharedPricing(pricing.shared);
    setPricingSeeded(true);
  }

  const photos: string[] = Array.isArray(detail?.photos) ? detail.photos.map(p => String(p)) : [];

  // Only the primary owner receives this field from the API.
  const authorizedLandlords = Array.isArray(detail?.authorized_landlords)
    ? detail.authorized_landlords.map(landlord => {
        const record = landlord as Record<string, unknown>;
        return {
          id: Number(record.id),
          name: `${String(record.first_name ?? '')} ${String(record.last_name ?? '')}`.trim(),
          email: String(record.email ?? ''),
          granted_at: String(record.granted_at ?? ''),
        };
      })
    : null;

  const moderationHint = listingModerationHint(
    detail?.listing_moderation_status as string | undefined,
    form.status
  );

  const submit = useMutation({
    // An allow-list, never `...form` (R2): the payload can no longer carry room
    // fields, and price/deposit only travel while pricing is claimed as shared.
    mutationFn: () =>
      updateListing(token!, propertyId, {
        ...listingUpdatePayload(form, { sharedPricing }),
        amenities,
        photos_to_delete: photosToDelete,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['landlord-properties'] });
      void queryClient.invalidateQueries({ queryKey: ['landlord-property', propertyId] });
      setPendingToast('success', 'Listing updated.');
      // Back to the property this listing belongs to — the list page it used to
      // return to no longer exists (`landlord-property-detail-page` D24).
      void navigate({ to: '/landlord/properties/$id', params: { id: String(propertyId) } });
    },
    onError: err =>
      setError(err instanceof ApiRequestError ? err.message : 'Failed to update listing.'),
  });

  const removeAccess = useMutation({
    mutationFn: ({ landlordId, reason }: { landlordId: number; reason: string }) => {
      const trimmed = reason.trim();
      return removePropertyAccess(
        token!,
        propertyId,
        landlordId,
        trimmed ? { reason: trimmed } : {}
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['landlord-property', propertyId] });
      void queryClient.invalidateQueries({ queryKey: ['landlord-properties'] });
      setRemoveTarget(null);
      setRemoveReason('');
      setRemoveError(null);
      push({ tone: 'success', message: 'Access removed.' });
    },
    onError: err => {
      const code =
        err instanceof ApiRequestError &&
        typeof err.body === 'object' &&
        err.body !== null &&
        'code' in err.body
          ? (err.body as { code?: unknown }).code
          : undefined;
      if (err instanceof ApiRequestError && err.status === 409 && code === 'not_shared') {
        void queryClient.invalidateQueries({ queryKey: ['landlord-property', propertyId] });
        void queryClient.invalidateQueries({ queryKey: ['landlord-properties'] });
      }
      setRemoveError(err instanceof ApiRequestError ? err.message : 'Failed to remove access.');
    },
  });

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm(f => ({ ...f, [key]: value }));
  }

  function toggleAmenity(amenity: string) {
    setAmenities(list =>
      list.includes(amenity) ? list.filter(a => a !== amenity) : [...list, amenity]
    );
  }

  function handlePhotos(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setPhotoError(null);
    setUploading(true);
    uploadPropertyPhotos(token!, propertyId, files)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ['landlord-property', propertyId] });
        push({ tone: 'success', message: 'Photos uploaded.' });
      })
      .catch(err =>
        setPhotoError(err instanceof ApiRequestError ? err.message : 'Failed to upload photos.')
      )
      .finally(() => setUploading(false));
    e.target.value = '';
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();

    if (needsVerification) return;

    // Publishing without a room would show boarders an empty listing (R9). The
    // room list is the source of truth, so the check waits for it to load rather
    // than blocking on an unfinished request.
    if (form.status === 'available' && rooms.isSuccess && roomRows.length === 0) {
      setError(PUBLISH_NEEDS_ROOM);
      return;
    }

    setError(null);
    submit.mutate();
  }

  if (property.isLoading) return <Spinner />;
  if (property.error) return <ErrorState message={property.error.message} />;

  if (!detail) return <ErrorState message="Property not found." />;

  return (
    <div className="mx-auto w-full max-w-[800px]">
      <ToastStack toasts={toasts} onDismiss={dismiss} />

      <PageHeader
        icon="list"
        title="Edit listing"
        actions={
          <>
            <Link
              to="/landlord/properties/$id"
              params={{ id: String(propertyId) }}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <Icon name="chevronLeft" size={16} />
              Back to property
            </Link>
            {/* Landlords preview the tenant view through the public listing page. */}
            <Link
              to="/rooms/$id"
              params={{ id: String(propertyId) }}
              className={buttonClasses({ variant: 'outline', size: 'sm' })}
            >
              Preview as boarder
              <Icon name="arrowRight" size={16} className="ml-1.5" />
            </Link>
          </>
        }
      />

      {form.status !== 'available' ? (
        <p className="mb-4 text-sm text-gray-ink">{NOT_VISIBLE_TO_BOARDERS}</p>
      ) : null}

      {needsVerification ? <VerificationNotice /> : null}

      {error ? (
        <div className="mb-4">
          <ErrorState message={error} />
        </div>
      ) : null}

      <Card padding="p-0">
        <form onSubmit={handleSubmit}>
          <div className="divide-y divide-border px-6 py-6 sm:px-8 sm:py-8">
            <EditListingFormFields
              form={form}
              setForm={setForm}
              set={set}
              sharedPricing={sharedPricing}
              setSharedPricing={setSharedPricing}
              pricing={pricing}
              propertyId={propertyId}
              needsVerification={needsVerification}
              amenities={amenities}
              toggleAmenity={toggleAmenity}
              moderationHint={moderationHint}
            />
          </div>

          {/*
            Sticky so the primary action stays reachable from anywhere in the
            form. Opaque (never translucent) because content scrolls beneath it.
          */}
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 rounded-b-2xl border-t border-border bg-surface px-6 py-4 sm:px-8">
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                void navigate({
                  to: '/landlord/properties/$id',
                  params: { id: String(propertyId) },
                })
              }
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submit.isPending || needsVerification}>
              {needsVerification
                ? 'Verify your account to save'
                : submit.isPending
                ? 'Saving…'
                : 'Save changes'}
            </Button>
          </div>
        </form>
      </Card>

      <EditListingPhotosCard
        photoError={photoError}
        uploading={uploading}
        handlePhotos={handlePhotos}
        photos={photos}
        photosToDelete={photosToDelete}
        setPhotosToDelete={setPhotosToDelete}
      />

      {authorizedLandlords !== null ? (
        <AuthorizedLandlordsCard
          authorizedLandlords={authorizedLandlords}
          setRemoveTarget={setRemoveTarget}
          setRemoveReason={setRemoveReason}
          setRemoveError={setRemoveError}
        />
      ) : null}

      {authorizedLandlords !== null ? (
        <RemoveAccessDialog
          detail={detail}
          removeTarget={removeTarget}
          setRemoveTarget={setRemoveTarget}
          removeReason={removeReason}
          setRemoveReason={setRemoveReason}
          removeError={removeError}
          setRemoveError={setRemoveError}
          removeAccess={removeAccess}
        />
      ) : null}
    </div>
  );
}
