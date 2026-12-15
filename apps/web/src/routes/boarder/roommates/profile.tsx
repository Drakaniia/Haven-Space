import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, SelectInput, TextArea, TextInput } from '../../../shared/ui/Field';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { Toggle } from '../../../shared/ui/Toggle';
import { RoommatePhoto, errorMessage, formatDay } from '../../../features/roommates/components/RoommateBits';
import { ApiRequestError } from '../../../shared/api/http';
import {
  CLEANLINESS_LABEL,
  ENVIRONMENT_LABEL,
  GENDER_LABEL,
  OCCUPATION_LABEL,
  ROOMMATE_GENDER_LABEL,
  ROOM_TYPE_LABEL,
  SLEEP_LABEL,
  SMOKING_LABEL,
  SOCIAL_LABEL,
  getMyRoommateProfile,
  listRoommateBlocks,
  saveRoommateProfile,
  setRoommateProfileStatus,
  unblockRoommate,
  type OwnRoommateProfile,
  type ProfileDefaults,
  type RoommateProfileInput,
} from '../../../features/roommates/roommates.api';
import { useAuth } from '../../../features/auth/auth-context';

export const Route = createFileRoute('/boarder/roommates/profile')({
  component: RoommateProfilePage,
});

/** Form state keeps numbers as strings so inputs can be cleared while typing. */
type FormState = Omit<RoommateProfileInput, 'budget_min' | 'budget_max' | 'max_roommates'> & {
  budget_min: string;
  budget_max: string;
  max_roommates: string;
};

function initialForm(profile: OwnRoommateProfile | null, defaults: ProfileDefaults): FormState {
  if (profile) {
    return {
      ...profile,
      budget_min: String(profile.budget_min),
      budget_max: String(profile.budget_max),
      max_roommates: String(profile.max_roommates),
      show_photo: Boolean(profile.show_photo),
      smoking_strict: Boolean(profile.smoking_strict),
      is_discoverable: Boolean(profile.is_discoverable),
    };
  }

  // Prefill from the account and boarder profile (issue #101 §3: don't ask twice).
  return {
    display_name: defaults.display_name,
    birth_date: '',
    gender: 'male',
    occupation_type: /student/i.test(defaults.occupation) ? 'student' : 'working',
    school_or_workplace: '',
    show_photo: true,
    preferred_city: '',
    budget_min: '',
    budget_max: '',
    preferred_roommate_gender: 'any',
    move_in_date: defaults.move_in_date ?? '',
    preferred_room_type: 'any',
    max_roommates: '1',
    sleep_schedule: 'flexible',
    cleanliness: 'moderate',
    smoking: 'non_smoker',
    smoking_strict: false,
    environment: 'moderate',
    social: 'balanced',
    other_habits: '',
    about_me: defaults.about_me,
    is_discoverable: true,
  };
}

function RoommateProfilePage() {
  const { token } = useAuth();
  const query = useQuery({
    queryKey: ['roommates', 'profile'],
    queryFn: () => getMyRoommateProfile(token!),
    enabled: Boolean(token),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Roommate Profile"
        icon="userCircle"
        subtitle="Other boarders see your first name, age, budget and lifestyle — never your exact birth date or contact details."
      />
      {query.isLoading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : query.isError || !query.data ? (
        <ErrorState message={errorMessage(query.error, 'Could not load your roommate profile.')} />
      ) : (
        <ProfileEditor profile={query.data.data} defaults={query.data.defaults} />
      )}
    </div>
  );
}

function ProfileEditor({
  profile,
  defaults,
}: {
  profile: OwnRoommateProfile | null;
  defaults: ProfileDefaults;
}) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const { toasts, push, dismiss } = useToasts();
  const [form, setForm] = useState<FormState>(() => initialForm(profile, defaults));
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm(current => ({ ...current, [key]: value }));
  const errorFor = (field: string) => (fieldError?.field === field ? fieldError.message : null);

  useEffect(() => {
    if (profile) setForm(initialForm(profile, defaults));
  }, [profile, defaults]);

  const save = useMutation({
    mutationFn: () =>
      saveRoommateProfile(token!, {
        ...form,
        budget_min: Number(form.budget_min),
        budget_max: Number(form.budget_max),
        max_roommates: Number(form.max_roommates),
      }),
    onSuccess: () => {
      setFieldError(null);
      void queryClient.invalidateQueries({ queryKey: ['roommates'] });
      push({ tone: 'success', message: profile ? 'Profile saved.' : 'Roommate profile created.' });
    },
    onError: (error: Error) => {
      const field =
        error instanceof ApiRequestError
          ? (error.body as { details?: { field?: string } } | null)?.details?.field
          : undefined;
      if (field) setFieldError({ field, message: error.message });
      push({ tone: 'error', message: errorMessage(error, 'Could not save your profile.') });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  const photoUrl = defaults.photo_url;

  return (
    <>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      {profile ? <StatusCard profile={profile} push={push} /> : null}

      <form onSubmit={submit} className="space-y-6" noValidate>
        <Section title="About you">
          <div className="flex items-center gap-4 sm:col-span-2">
            <RoommatePhoto name={form.display_name || '?'} url={form.show_photo ? photoUrl : null} size={64} />
            <div className="min-w-0">
              <Toggle
                checked={form.show_photo}
                onChange={value => set('show_photo', value)}
                label="Show my profile photo"
                description={
                  photoUrl
                    ? 'Uses your account photo. Change it in Settings.'
                    : 'Add a photo in Settings to show one here.'
                }
              />
            </div>
          </div>
          <Field label="Display name" htmlFor="rp-name" error={errorFor('display_name')}>
            <TextInput
              id="rp-name"
              required
              maxLength={60}
              value={form.display_name}
              onChange={event => set('display_name', event.target.value)}
            />
          </Field>
          <Field label="Birth date (only your age is shown)" htmlFor="rp-birth" error={errorFor('birth_date')}>
            <TextInput
              id="rp-birth"
              type="date"
              required
              value={form.birth_date}
              onChange={event => set('birth_date', event.target.value)}
            />
          </Field>
          <ChoiceField label="Gender" id="rp-gender" value={form.gender} options={GENDER_LABEL} onChange={v => set('gender', v)} />
          <ChoiceField
            label="Occupation"
            id="rp-occupation"
            value={form.occupation_type}
            options={OCCUPATION_LABEL}
            onChange={v => set('occupation_type', v)}
          />
          <Field label="School or workplace (optional)" htmlFor="rp-school" error={errorFor('school_or_workplace')}>
            <TextInput
              id="rp-school"
              maxLength={120}
              value={form.school_or_workplace}
              onChange={event => set('school_or_workplace', event.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="About me (optional)" htmlFor="rp-about" error={errorFor('about_me')}>
              <TextArea
                id="rp-about"
                rows={3}
                maxLength={1000}
                value={form.about_me}
                onChange={event => set('about_me', event.target.value)}
              />
            </Field>
          </div>
        </Section>

        <Section title="What you're looking for">
          <Field label="Preferred city or area" htmlFor="rp-city" error={errorFor('preferred_city')}>
            <TextInput
              id="rp-city"
              required
              maxLength={80}
              value={form.preferred_city}
              onChange={event => set('preferred_city', event.target.value)}
            />
          </Field>
          <Field label="Move-in date" htmlFor="rp-move" error={errorFor('move_in_date')}>
            <TextInput
              id="rp-move"
              type="date"
              required
              value={form.move_in_date}
              onChange={event => set('move_in_date', event.target.value)}
            />
          </Field>
          <Field label="Monthly budget from (₱)" htmlFor="rp-bmin" error={errorFor('budget_min')}>
            <TextInput
              id="rp-bmin"
              type="number"
              inputMode="numeric"
              min={0}
              required
              value={form.budget_min}
              onChange={event => set('budget_min', event.target.value)}
            />
          </Field>
          <Field label="Monthly budget up to (₱)" htmlFor="rp-bmax" error={errorFor('budget_max')}>
            <TextInput
              id="rp-bmax"
              type="number"
              inputMode="numeric"
              min={0}
              required
              value={form.budget_max}
              onChange={event => set('budget_max', event.target.value)}
            />
          </Field>
          <ChoiceField
            label="Roommate gender"
            id="rp-rgender"
            value={form.preferred_roommate_gender}
            options={ROOMMATE_GENDER_LABEL}
            onChange={v => set('preferred_roommate_gender', v)}
          />
          <ChoiceField
            label="Room type"
            id="rp-room"
            value={form.preferred_room_type}
            options={ROOM_TYPE_LABEL}
            onChange={v => set('preferred_room_type', v)}
          />
          <Field label="Number of roommates" htmlFor="rp-max" error={errorFor('max_roommates')}>
            <TextInput
              id="rp-max"
              type="number"
              inputMode="numeric"
              min={1}
              max={10}
              required
              value={form.max_roommates}
              onChange={event => set('max_roommates', event.target.value)}
            />
          </Field>
        </Section>

        <Section title="Lifestyle">
          <ChoiceField label="Sleep schedule" id="rp-sleep" value={form.sleep_schedule} options={SLEEP_LABEL} onChange={v => set('sleep_schedule', v)} />
          <ChoiceField label="Cleanliness" id="rp-clean" value={form.cleanliness} options={CLEANLINESS_LABEL} onChange={v => set('cleanliness', v)} />
          <ChoiceField label="Noise level" id="rp-env" value={form.environment} options={ENVIRONMENT_LABEL} onChange={v => set('environment', v)} />
          <ChoiceField label="Social style" id="rp-social" value={form.social} options={SOCIAL_LABEL} onChange={v => set('social', v)} />
          <ChoiceField label="Smoking" id="rp-smoke" value={form.smoking} options={SMOKING_LABEL} onChange={v => set('smoking', v)} />
          <div className="self-end">
            <Toggle
              checked={form.smoking_strict}
              onChange={value => set('smoking_strict', value)}
              label="Non-smoking roommates only"
              description="Smokers will not see you, and you will not see them."
            />
          </div>
          <div className="sm:col-span-2">
            <Field label="Other habits (optional)" htmlFor="rp-habits" error={errorFor('other_habits')}>
              <TextArea
                id="rp-habits"
                rows={2}
                maxLength={500}
                placeholder="Pets, cooking, guests, study hours…"
                value={form.other_habits}
                onChange={event => set('other_habits', event.target.value)}
              />
            </Field>
          </div>
        </Section>

        {profile ? null : (
          <Card>
            <Toggle
              checked={form.is_discoverable}
              onChange={value => set('is_discoverable', value)}
              label="Let other boarders find me"
              description="Turn off to browse without appearing in search results."
            />
          </Card>
        )}

        <div className="flex justify-end">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : profile ? 'Save changes' : 'Create profile'}
          </Button>
        </div>
      </form>

      {profile ? <BlockedList /> : null}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <fieldset>
        <legend className="mb-4 text-base font-semibold text-ink">{title}</legend>
        <div className="grid gap-4 sm:grid-cols-2">{children}</div>
      </fieldset>
    </Card>
  );
}

function ChoiceField<T extends string>({
  label,
  id,
  value,
  options,
  onChange,
}: {
  label: string;
  id: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <Field label={label} htmlFor={id}>
      <SelectInput id={id} value={value} onChange={event => onChange(event.target.value as T)}>
        {(Object.entries(options) as [T, string][]).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </SelectInput>
    </Field>
  );
}

type Push = ReturnType<typeof useToasts>['push'];

function StatusCard({ profile, push }: { profile: OwnRoommateProfile; push: Push }) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const status = useMutation({
    mutationFn: (flags: { is_active?: boolean; is_discoverable?: boolean }) =>
      setRoommateProfileStatus(token!, flags),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['roommates'] }),
    onError: (error: Error) => push({ tone: 'error', message: errorMessage(error, 'Could not update your profile.') }),
  });

  if (profile.hidden_at) {
    return (
      <ErrorState
        message="Your roommate profile is hidden"
        hint={`An admin hid it on ${formatDay(profile.hidden_at)} after reviewing a report. Other boarders cannot see it.`}
      />
    );
  }

  return (
    <Card>
      <h2 className="mb-1 text-base font-semibold text-ink">Visibility</h2>
      <div className="divide-y divide-border">
        <Toggle
          checked={Boolean(profile.is_active)}
          disabled={status.isPending}
          onChange={value => status.mutate({ is_active: value })}
          label="Profile active"
          description="Deactivating hides you everywhere and pauses requests. Your connections stay."
        />
        <Toggle
          checked={Boolean(profile.is_discoverable)}
          disabled={status.isPending || !profile.is_active}
          onChange={value => status.mutate({ is_discoverable: value })}
          label="Show me in Roommate Finder"
          description="Turn off to browse without appearing in other boarders' results."
        />
      </div>
    </Card>
  );
}

function BlockedList() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const blocks = useQuery({
    queryKey: ['roommates', 'blocks'],
    queryFn: () => listRoommateBlocks(token!),
    enabled: Boolean(token),
  });
  const unblock = useMutation({
    mutationFn: (userId: number) => unblockRoommate(token!, userId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['roommates'] }),
  });
  const rows = blocks.data?.data ?? [];

  if (rows.length === 0) return null;

  return (
    <Card>
      <h2 className="mb-3 text-base font-semibold text-ink">Blocked boarders</h2>
      <ul className="divide-y divide-border">
        {rows.map(row => (
          <li key={row.blocked_id} className="flex items-center justify-between gap-3 py-3">
            <span className="min-w-0 truncate text-sm text-ink">
              {row.display_name}
              <span className="ml-2 text-xs text-muted">since {formatDay(row.created_at)}</span>
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={unblock.isPending}
              onClick={() => unblock.mutate(row.blocked_id)}
            >
              Unblock
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
