import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, SelectInput, TextArea } from '../../../shared/ui/Field';
import { useToasts } from '../../../shared/ui/Toast';
import { Toggle } from '../../../shared/ui/Toggle';
import { errorMessage, formatDay } from './RoommateBits';
import {
  CLEANLINESS_LABEL,
  ENVIRONMENT_LABEL,
  SLEEP_LABEL,
  SMOKING_LABEL,
  SOCIAL_LABEL,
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
