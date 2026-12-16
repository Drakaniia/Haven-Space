import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { setListingPublication } from '../../landlord/properties.api';
import { ApiRequestError } from '../../../shared/api/http';
import type { ToastTone } from '../../../shared/ui/pending-toast';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';

const UNPUBLISH_MESSAGE =
  'Are you sure you want to unpublish this boarding house? It will no longer appear in public searches, and prospective boarders will not be able to submit new applications. Your existing boarders, tenancy records, payments, bills, and property information will remain unaffected. You can publish this property again at any time.';

const PUBLISH_MESSAGE =
  'This boarding house will become publicly visible in Find a Room again, and its available rooms can receive new applications. Your existing boarders, tenancy records, payments, and bills will stay as they are.';

/**
 * Publish / Unpublish button with its confirmation dialog (issue #99).
 *
 * Only toggles Published (`available`) ↔ Unpublished (`hidden`); a Draft is
 * finished in the edit form, so no button is drawn for it. The parent owns the
 * toast stack and receives the outcome through `onResult`.
 */
export function PublicationToggle({
  token,
  propertyId,
  status,
  onResult,
  size,
}: {
  token: string;
  propertyId: number;
  status: string;
  onResult: (tone: ToastTone, message: string) => void;
  size?: 'sm';
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const isPublished = status === 'available' || status === 'active';
  const isUnpublished = status === 'hidden' || status === 'inactive';
  const next = isPublished ? 'hidden' : 'available';

  const mutation = useMutation({
    mutationFn: () => setListingPublication(token, propertyId, next),
    onSuccess: () => {
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['landlord-properties'] });
      void queryClient.invalidateQueries({ queryKey: ['landlord-property', propertyId] });
      onResult('success', next === 'hidden' ? 'Property unpublished.' : 'Property published.');
    },
    onError: error => {
      setOpen(false);
      onResult(
        'error',
        error instanceof ApiRequestError
          ? error.message
          : `Failed to ${next === 'hidden' ? 'unpublish' : 'publish'} the property.`
      );
    },
  });

  if (!isPublished && !isUnpublished) return null;

  return (
    <>
      <Button variant="outline" size={size} onClick={() => setOpen(true)}>
        {isPublished ? 'Unpublish' : 'Publish'}
      </Button>
      <ConfirmDialog
        open={open}
        title={isPublished ? 'Unpublish Property?' : 'Publish Property?'}
        message={isPublished ? UNPUBLISH_MESSAGE : PUBLISH_MESSAGE}
        confirmLabel={isPublished ? 'Unpublish Property' : 'Publish Property'}
        destructive={isPublished}
        busy={mutation.isPending}
        onConfirm={() => mutation.mutate()}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
