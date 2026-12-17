import { useEffect, useState, type FormEvent } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, TextArea, TextInput } from '../../../shared/ui/Field';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { Toggle } from '../../../shared/ui/Toggle';
import { RoommatePhoto, errorMessage } from '../../../features/roommates/components/RoommateBits';
import { ProfilePhotoUpload } from '../../../features/roommates/components/ProfilePhotoUpload';
import { ApiRequestError } from '../../../shared/api/http';
import {
  AVAILABILITY_LABEL,
  CLEANLINESS_LABEL,
  ENVIRONMENT_LABEL,
  GENDER_LABEL,
  OCCUPATION_LABEL,
  ROOMMATE_GENDER_LABEL,
  ROOM_TYPE_LABEL,
  SLEEP_LABEL,
  getMyRoommateProfile,
  saveRoommateProfile,
  type OwnRoommateProfile,
  type ProfileDefaults,
} from '../../../features/roommates/roommates.api';
import { useAuth } from '../../../features/auth/auth-context';
import {
  BlockedList,
  ChoiceField,
  InterestsSection,
  LifestyleSection,
  OptionalChoiceField,
  ProfileCompletionCard,
  Section,
  StatusCard,
  type FormState,
} from '../../../features/roommates/components/RoommateProfileParts';

export const Route = createFileRoute('/boarder/roommates/profile')({
  component: RoommateProfilePage,
});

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
      show_age: Boolean(profile.show_age),
      show_gender: Boolean(profile.show_gender),
      interests: profile.interests ?? [],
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
    availability_status: 'looking_for_roommate',
    show_age: true,
    show_gender: true,
    drinking: null,
    visitors: null,
    pets: null,
    cooking: null,
    interests: [],
    preferred_sleep_schedule: null,
    preferred_cleanliness: null,
    preferred_environment: null,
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

  // Local so an upload shows at once without refetching (which would reset unsaved edits).
  const [photoUrl, setPhotoUrl] = useState(defaults.photo_url);

  return (
    <>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <ProfileCompletionCard form={form} hasPhoto={Boolean(photoUrl)} />
      {profile ? <StatusCard profile={profile} push={push} /> : null}

      <form onSubmit={submit} className="space-y-6" noValidate>
        <Section title="About you">
          <div className="flex items-center gap-4 sm:col-span-2">
            <RoommatePhoto
              name={form.display_name || '?'}
              url={form.show_photo ? photoUrl : null}
              size={64}
            />
            <div className="min-w-0 space-y-3">
              <Toggle
                checked={form.show_photo}
                onChange={value => set('show_photo', value)}
                label="Show my profile photo"
                description="Uses your account photo, so changing it here also changes it in Settings."
              />
              <ProfilePhotoUpload
                hasPhoto={Boolean(photoUrl)}
                onUploaded={url => {
                  setPhotoUrl(url);
                  push({ tone: 'success', message: 'Photo updated.' });
                }}
                onError={error =>
                  push({
                    tone: 'error',
                    message: errorMessage(error, 'Could not upload the photo.'),
                  })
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
          <Field
            label="Birth date (only your age is shown)"
            htmlFor="rp-birth"
            error={errorFor('birth_date')}
          >
            <TextInput
              id="rp-birth"
              type="date"
              required
              value={form.birth_date}
              onChange={event => set('birth_date', event.target.value)}
            />
          </Field>
          <ChoiceField
            label="Gender"
            id="rp-gender"
            value={form.gender}
            options={GENDER_LABEL}
            onChange={v => set('gender', v)}
          />
          <ChoiceField
            label="Occupation"
            id="rp-occupation"
            value={form.occupation_type}
            options={OCCUPATION_LABEL}
            onChange={v => set('occupation_type', v)}
          />
          <Field
            label="School or workplace (optional)"
            htmlFor="rp-school"
            error={errorFor('school_or_workplace')}
          >
            <TextInput
              id="rp-school"
              maxLength={120}
              value={form.school_or_workplace}
              onChange={event => set('school_or_workplace', event.target.value)}
            />
          </Field>
          <ChoiceField
            label="Availability status"
            id="rp-availability"
            value={form.availability_status}
            options={AVAILABILITY_LABEL}
            onChange={v => set('availability_status', v)}
          />
          <Toggle
            checked={form.show_age}
            onChange={value => set('show_age', value)}
            label="Show my age"
            description="Hide this to keep your age off your public card and profile."
          />
          <Toggle
            checked={form.show_gender}
            onChange={value => set('show_gender', value)}
            label="Show my gender"
            description="Hide this to keep your gender private."
          />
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
          <Field
            label="Preferred city or area"
            htmlFor="rp-city"
            error={errorFor('preferred_city')}
          >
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
          <OptionalChoiceField
            label="Preferred sleep schedule"
            id="rp-psleep"
            value={form.preferred_sleep_schedule}
            options={SLEEP_LABEL}
            emptyLabel="No preference"
            onChange={v => set('preferred_sleep_schedule', v)}
          />
          <OptionalChoiceField
            label="Preferred cleanliness"
            id="rp-pclean"
            value={form.preferred_cleanliness}
            options={CLEANLINESS_LABEL}
            emptyLabel="No preference"
            onChange={v => set('preferred_cleanliness', v)}
          />
          <OptionalChoiceField
            label="Preferred noise level"
            id="rp-penv"
            value={form.preferred_environment}
            options={ENVIRONMENT_LABEL}
            emptyLabel="No preference"
            onChange={v => set('preferred_environment', v)}
          />
        </Section>

        <LifestyleSection form={form} set={set} errorFor={errorFor} />

        <InterestsSection
          interests={form.interests}
          onChange={next => set('interests', next)}
          error={errorFor('interests')}
        />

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
