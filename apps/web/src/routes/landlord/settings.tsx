import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { DeleteAccount } from '../../features/deposits/DeleteAccount';
import { AccountSecurityCard } from '../../features/settings/components/AccountSecurityCard';
import { AvatarCropModal } from '../../features/settings/components/AvatarCropModal';
import { NotificationPreferencesCard } from '../../features/settings/components/NotificationPreferencesCard';
import { SettingsSection } from '../../features/settings/components/SettingsSection';
import { Avatar } from '../../shared/ui/Avatar';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { ErrorState } from '../../shared/ui/ErrorState';
import { Field, TextInput } from '../../shared/ui/Field';
import { Icon } from '../../shared/ui/Icon';
import { PageHeader } from '../../shared/ui/PageHeader';
import { Spinner } from '../../shared/ui/Spinner';
import { ToastStack, useToasts } from '../../shared/ui/Toast';
import { ApiRequestError } from '../../shared/api/http';
import {
  getProfile,
  syncAuthUserAvatar,
  updateProfile,
  uploadAvatar,
} from '../../features/settings/account.api';
import { useAuth } from '../../features/auth/auth-context';
import { setStoredAuth } from '../../features/auth/auth-store';
import { LANDLORD_NAV } from '../../shared/navigation/nav';

export const Route = createFileRoute('/landlord/settings')({
  component: () => (
    <Protected role="landlord">
      <SettingsPage />
    </Protected>
  ),
});

function SettingsPage() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);
  const { toasts, push, dismiss } = useToasts();

  const profile = useQuery({
    queryKey: ['profile'],
    queryFn: () => getProfile(token!),
    enabled: Boolean(token),
  });

  const [seeded, setSeeded] = useState(false);
  if (profile.data && !seeded) {
    const user = profile.data.user as {
      first_name?: string;
      last_name?: string;
      phone_number?: string;
      city?: string | null;
      province?: string | null;
    };
    setFirstName(user.first_name ?? '');
    setLastName(user.last_name ?? '');
    setPhone(user.phone_number ?? '');
    setCity(user.city ?? '');
    setProvince(user.province ?? '');
    setSeeded(true);
  }

  const saveProfile = useMutation({
    mutationFn: () =>
      updateProfile(token!, {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone_number: phone.trim() || null,
        city: city.trim() || null,
        province: province.trim() || null,
      }),
    onSuccess: data => {
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
      // Write the fresh user to the store so the navbar/user menu updates
      // immediately (AUTH_CHANGED_EVENT re-syncs the auth context).
      setStoredAuth(token!, undefined, data.user);
      push({ tone: 'success', message: 'Profile updated.' });
    },
    onError: err =>
      setError(err instanceof ApiRequestError ? err.message : 'Failed to update profile.'),
  });

  const avatar = useMutation({
    mutationFn: (file: File) => uploadAvatar(token!, file),
    onSuccess: data => {
      const updatedUser = syncAuthUserAvatar(token!, data);
      if (updatedUser) {
        queryClient.setQueryData(['profile'], (prev: typeof profile.data) =>
          prev ? { ...prev, user: { ...prev.user, ...updatedUser } } : prev
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
      setPendingAvatarFile(null);
      push({ tone: 'success', message: 'Avatar updated.' });
    },
    onError: err =>
      setError(err instanceof ApiRequestError ? err.message : 'Failed to upload avatar.'),
  });

  function handleProfileSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    saveProfile.mutate();
  }

  function focusProfileForm() {
    firstNameRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    firstNameRef.current?.focus({ preventScroll: true });
  }

  return (
    <RoleShell nav={LANDLORD_NAV}>
      <PageHeader
        title="Settings"
        subtitle="Manage your profile, notification preferences, and account security."
      />

      <div className="flex max-w-3xl flex-col gap-6">
        <ToastStack toasts={toasts} onDismiss={dismiss} />
        {error ? <ErrorState message={error} /> : null}

        {/* The shell stays mounted while the profile loads — the form used to
            return before `RoleShell`, taking the sidebar with it (R24). */}
        {profile.isLoading ? (
          <Spinner />
        ) : profile.isError || !profile.data ? (
          <ErrorState
            message="We couldn't load your account details."
            hint="Refresh the page. If this keeps happening, the API may be missing its latest migration."
            action={
              <Button variant="outline" size="sm" onClick={() => void profile.refetch()}>
                Retry
              </Button>
            }
          />
        ) : (
          <>
            <SettingsSection label="Account">
              <Card>
                <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                  <Icon name="user" size={20} /> Profile
                </h3>
                <p className="mt-1 text-sm text-gray-ink">
                  Your personal information used on Haven Space.
                </p>
                <form className="mt-4 flex flex-col gap-4" onSubmit={handleProfileSubmit}>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field label="First name" htmlFor="firstName">
                      <TextInput
                        id="firstName"
                        ref={firstNameRef}
                        value={firstName}
                        onChange={e => setFirstName(e.target.value)}
                      />
                    </Field>
                    <Field label="Last name" htmlFor="lastName">
                      <TextInput
                        id="lastName"
                        value={lastName}
                        onChange={e => setLastName(e.target.value)}
                      />
                    </Field>
                    <Field label="Phone number" htmlFor="phone">
                      <TextInput
                        id="phone"
                        type="tel"
                        placeholder="+63 9XX XXX XXXX"
                        value={phone}
                        onChange={e => setPhone(e.target.value)}
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="City" htmlFor="city">
                      <TextInput
                        id="city"
                        placeholder="e.g., Quezon City"
                        value={city}
                        onChange={e => setCity(e.target.value)}
                      />
                    </Field>
                    <Field label="Province" htmlFor="province">
                      <TextInput
                        id="province"
                        placeholder="e.g., Metro Manila"
                        value={province}
                        onChange={e => setProvince(e.target.value)}
                      />
                    </Field>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Button type="submit" disabled={saveProfile.isPending}>
                      {saveProfile.isPending ? 'Saving…' : 'Save profile'}
                    </Button>
                    <button
                      type="button"
                      onClick={focusProfileForm}
                      className="text-sm font-semibold text-primary hover:text-primary-hover"
                    >
                      Edit profile →
                    </button>
                  </div>
                </form>
              </Card>

              <Card>
                <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                  <Icon name="photo" size={20} /> Profile picture
                </h3>
                <div className="mt-4 flex items-center gap-4">
                  <Avatar user={profile.data.user} size={64} />
                  <div className="flex items-center gap-3">
                    <label className="cursor-pointer rounded-full border border-border-strong px-4 py-2 text-sm font-medium transition-all duration-100 ease-out hover:bg-subtle active:scale-[0.97]">
                      Choose an image
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={avatar.isPending}
                        onChange={e => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) {
                            setError(null);
                            setPendingAvatarFile(file);
                          }
                        }}
                      />
                    </label>
                    {avatar.isPending ? (
                      <span className="text-sm text-gray-ink">Uploading…</span>
                    ) : null}
                  </div>
                </div>
                <AvatarCropModal
                  file={pendingAvatarFile}
                  isUploading={avatar.isPending}
                  onCancel={() => {
                    if (!avatar.isPending) setPendingAvatarFile(null);
                  }}
                  onConfirm={cropped => {
                    setError(null);
                    avatar.mutate(cropped);
                  }}
                />
              </Card>
            </SettingsSection>

            <SettingsSection label="Preferences">
              <NotificationPreferencesCard token={token!} role="landlord" pushToast={push} />
            </SettingsSection>

            <SettingsSection label="Account closure">
              <DeleteAccount
                role="landlord"
                token={token!}
                password={!!profile.data.user.has_password}
                google={!!profile.data.user.google_connected}
              />
            </SettingsSection>
            <SettingsSection label="Security">
              <AccountSecurityCard
                token={token!}
                email={profile.data?.user.email ?? ''}
                hasPassword={profile.data.user.has_password}
                googleConnected={profile.data.user.google_connected}
                passwordUpdatedAt={profile.data.user.password_updated_at ?? null}
                pushToast={push}
              />
            </SettingsSection>
          </>
        )}
      </div>
    </RoleShell>
  );
}
