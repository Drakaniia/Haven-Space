import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { buttonClasses } from '../../../shared/ui/Button';
import { useAuth } from '../../auth/auth-context';
import { syncAuthUserAvatar, uploadAvatar } from '../../settings/account.api';
import { AvatarCropModal } from '../../settings/components/AvatarCropModal';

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
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const upload = useMutation({
    mutationFn: (file: File) => uploadAvatar(token!, file),
    onSuccess: data => {
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
      const updatedUser = syncAuthUserAvatar(token!, data);
      setPendingFile(null);
      onUploaded(data.avatar_url ?? updatedUser?.avatar_url ?? null);
    },
    onError,
  });

  return (
    <>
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
            if (file) setPendingFile(file);
          }}
        />
      </label>

      <AvatarCropModal
        file={pendingFile}
        isUploading={upload.isPending}
        onCancel={() => {
          if (!upload.isPending) setPendingFile(null);
        }}
        onConfirm={cropped => upload.mutate(cropped)}
      />
    </>
  );
}
