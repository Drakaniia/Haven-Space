import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, SelectInput, TextArea, TextInput } from '../../../shared/ui/Field';
import { useToasts } from '../../../shared/ui/Toast';
import { Toggle } from '../../../shared/ui/Toggle';
import { errorMessage, formatDay } from './RoommateBits';
import {
  CLEANLINESS_LABEL,
  COOKING_LABEL,
  DRINKING_LABEL,
  ENVIRONMENT_LABEL,
  PETS_LABEL,
  SLEEP_LABEL,
  SMOKING_LABEL,
  SOCIAL_LABEL,
  SUGGESTED_INTERESTS,
  VISITORS_LABEL,
  listRoommateBlocks,
  setRoommateProfileStatus,
  unblockRoommate,
  type OwnRoommateProfile,
  type RoommateProfileInput,
} from '../roommates.api';
import { useAuth } from '../../auth/auth-context';

/** Form state keeps numbers as strings so inputs can be cleared while typing. */
export type FormState = Omit<
  RoommateProfileInput,
  'budget_min' | 'budget_max' | 'max_roommates'
> & {
  budget_min: string;
  budget_max: string;
  max_roommates: string;
};

export function LifestyleSection({
  form,
  set,
  errorFor,
}: {
  form: FormState;
  set: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
  errorFor: (field: string) => string | null;
}) {
  return (
    <Section title="Lifestyle">
      <ChoiceField
        label="Sleep schedule"
        id="rp-sleep"
        value={form.sleep_schedule}
        options={SLEEP_LABEL}
        onChange={v => set('sleep_schedule', v)}
      />
      <ChoiceField
        label="Cleanliness"
        id="rp-clean"
        value={form.cleanliness}
        options={CLEANLINESS_LABEL}
        onChange={v => set('cleanliness', v)}
      />
      <ChoiceField
        label="Noise level"
        id="rp-env"
        value={form.environment}
        options={ENVIRONMENT_LABEL}
        onChange={v => set('environment', v)}
      />
      <ChoiceField
        label="Social style"
        id="rp-social"
        value={form.social}
        options={SOCIAL_LABEL}
        onChange={v => set('social', v)}
      />
      <ChoiceField
        label="Smoking"
        id="rp-smoke"
        value={form.smoking}
        options={SMOKING_LABEL}
        onChange={v => set('smoking', v)}
      />
      <OptionalChoiceField
        label="Drinking (optional)"
        id="rp-drinking"
        value={form.drinking}
        options={DRINKING_LABEL}
        emptyLabel="Not shared"
        onChange={v => set('drinking', v)}
      />
      <OptionalChoiceField
        label="Visitors (optional)"
        id="rp-visitors"
        value={form.visitors}
        options={VISITORS_LABEL}
        emptyLabel="Not shared"
        onChange={v => set('visitors', v)}
      />
      <OptionalChoiceField
        label="Pets (optional)"
        id="rp-pets"
        value={form.pets}
        options={PETS_LABEL}
        emptyLabel="Not shared"
        onChange={v => set('pets', v)}
      />
      <OptionalChoiceField
        label="Cooking (optional)"
        id="rp-cooking"
        value={form.cooking}
        options={COOKING_LABEL}
        emptyLabel="Not shared"
        onChange={v => set('cooking', v)}
      />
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
            placeholder="Study hours, routines, anything else to know…"
            value={form.other_habits}
            onChange={event => set('other_habits', event.target.value)}
          />
        </Field>
      </div>
    </Section>
  );
}

const MAX_INTERESTS = 20;

export function InterestsSection({
  interests,
  onChange,
  error,
}: {
  interests: string[];
  onChange: (next: string[]) => void;
  error: string | null;
}) {
  const [custom, setCustom] = useState('');
  const lowerSet = new Set(interests.map(i => i.toLowerCase()));
  const suggestedLower = new Set(SUGGESTED_INTERESTS.map(i => i.toLowerCase()));
  const customTags = interests.filter(i => !suggestedLower.has(i.toLowerCase()));

  function toggleInterest(tag: string) {
    const key = tag.toLowerCase();
    if (lowerSet.has(key)) {
      onChange(interests.filter(i => i.toLowerCase() !== key));
    } else if (interests.length < MAX_INTERESTS) {
      onChange([...interests, tag]);
    }
  }

  function addCustom() {
    const tag = custom.trim().replace(/\s+/g, ' ').slice(0, 30);
    if (!tag || lowerSet.has(tag.toLowerCase()) || interests.length >= MAX_INTERESTS) return;
    onChange([...interests, tag]);
    setCustom('');
  }

  return (
    <Card>
      <fieldset className="space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <legend className="text-base font-semibold text-ink">Interests and hobbies</legend>
          <span className="text-xs text-muted">
            {interests.length}/{MAX_INTERESTS} selected
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_INTERESTS.map(tag => {
            const active = lowerSet.has(tag.toLowerCase());
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => toggleInterest(tag)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-primary-strong text-white'
                    : 'border border-border bg-surface text-gray-ink hover:border-primary/50'
                }`}
              >
                {tag}
              </button>
            );
          })}
          {customTags.map(tag => (
            <button
              key={tag}
              type="button"
              aria-pressed
              onClick={() => toggleInterest(tag)}
              className="rounded-full bg-primary-strong px-3 py-1 text-xs font-medium text-white"
            >
              {tag} ×
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <TextInput
            aria-label="Add custom interest"
            placeholder="Add a custom interest (e.g. Board games)"
            maxLength={30}
            value={custom}
            onChange={event => setCustom(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addCustom();
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!custom.trim() || interests.length >= MAX_INTERESTS}
            onClick={addCustom}
          >
            Add
          </Button>
        </div>
        {error ? <p className="text-xs text-error-ink">{error}</p> : null}
      </fieldset>
    </Card>
  );
}

export function ProfileCompletionCard({
  form,
  hasPhoto,
}: {
  form: FormState;
  hasPhoto: boolean;
}) {
  const checks: { label: string; done: boolean; weight: number }[] = [
    {
      label: 'Display name and city',
      done: Boolean(form.display_name.trim() && form.preferred_city.trim()),
      weight: 15,
    },
    { label: 'Profile picture', done: form.show_photo && hasPhoto, weight: 10 },
    { label: 'About me', done: Boolean(form.about_me.trim()), weight: 15 },
    { label: 'Availability status', done: Boolean(form.availability_status), weight: 10 },
    {
      label: 'Lifestyle details',
      done:
        [form.drinking, form.visitors, form.pets, form.cooking].filter(Boolean).length >= 2,
      weight: 20,
    },
    { label: 'Interests', done: form.interests.length > 0, weight: 15 },
    {
      label: 'Roommate preferences',
      done: Boolean(
        form.preferred_sleep_schedule || form.preferred_cleanliness || form.preferred_environment
      ),
      weight: 15,
    },
  ];
  const score = checks.reduce((sum, item) => sum + (item.done ? item.weight : 0), 0);
  const missing = checks.filter(item => !item.done).map(item => item.label);

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-ink">Profile Completion: {score}%</h2>
        <span className="text-xs font-medium text-muted">
          {score === 100 ? 'All set' : `${missing.length} suggested`}
        </span>
      </div>
      <div
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-cream"
        role="progressbar"
        aria-valuenow={score}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-primary-strong transition-all"
          style={{ width: `${score}%` }}
        />
      </div>
      {missing.length > 0 ? (
        <p className="mt-2 text-xs text-muted">
          Complete to improve matches: {missing.join(', ')}.
        </p>
      ) : null}
    </Card>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <fieldset>
        <legend className="mb-4 text-base font-semibold text-ink">{title}</legend>
        <div className="grid gap-4 sm:grid-cols-2">{children}</div>
      </fieldset>
    </Card>
  );
}

export function ChoiceField<T extends string>({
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

export function OptionalChoiceField<T extends string>({
  label,
  id,
  value,
  options,
  emptyLabel,
  onChange,
}: {
  label: string;
  id: string;
  value: T | null;
  options: Record<T, string>;
  emptyLabel: string;
  onChange: (value: T | null) => void;
}) {
  return (
    <Field label={label} htmlFor={id}>
      <SelectInput
        id={id}
        value={value ?? ''}
        onChange={event => onChange(event.target.value ? (event.target.value as T) : null)}
      >
        <option value="">{emptyLabel}</option>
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

export function StatusCard({ profile, push }: { profile: OwnRoommateProfile; push: Push }) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const status = useMutation({
    mutationFn: (flags: { is_active?: boolean; is_discoverable?: boolean }) =>
      setRoommateProfileStatus(token!, flags),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['roommates'] }),
    onError: (error: Error) =>
      push({ tone: 'error', message: errorMessage(error, 'Could not update your profile.') }),
  });

  if (profile.hidden_at) {
    return (
      <ErrorState
        message="Your roommate profile is hidden"
        hint={`An admin hid it on ${formatDay(
          profile.hidden_at
        )} after reviewing a report. Other boarders cannot see it.`}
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

export function BlockedList() {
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
