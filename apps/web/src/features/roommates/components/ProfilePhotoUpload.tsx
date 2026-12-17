import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buttonClasses } from '../../../shared/ui/Button';
import { useAuth } from '../../auth/auth-context';
import { setStoredAuth } from '../../auth/auth-store';
import { uploadAvatar } from '../../settings/account.api';

/**
 * Upload button for the roommate profile photo. The roommate profile has no photo of
 * its own: this replaces the account avatar, the same one Settings manages.
 */
export function ProfilePhotoUpload({
  hasPhoto,
  onUploaded,
  onError,
}: {
  hasPhoto: boolean;
  onUploaded: (url: string | null) => void;
  onError: (error: Error) => void;
}) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const upload = useMutation({
    mutationFn: (file: File) => uploadAvatar(token!, file),
    onSuccess: data => {
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
      // Keeps the navbar avatar in sync, as the Settings upload does.
      if (data.user) setStoredAuth(token!, undefined, data.user);
      onUploaded(data.avatar_url ?? data.user?.avatar_url ?? null);
    },
    onError,
  });

  return (
    <label
      className={buttonClasses({
        variant: 'outline',
        size: 'sm',
        className: `cursor-pointer focus-within:ring-2 focus-within:ring-primary/40 ${
          upload.isPending ? 'pointer-events-none opacity-55' : ''
        }`,
      })}
    >
      {upload.isPending ? 'Uploading…' : hasPhoto ? 'Change photo' : 'Upload photo'}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={upload.isPending}
        onChange={event => {
          const file = event.target.files?.[0];
          // Clear so picking the same file again still fires a change.
          event.target.value = '';
          if (file) upload.mutate(file);
        }}
      />
    </label>
  );
}
