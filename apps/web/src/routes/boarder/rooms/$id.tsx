import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { RequireTenancy } from '../../../features/boarder/components/FeatureGate';
import { Protected } from '../../../features/auth/components/Protected';
import { RoleShell } from '../../../shared/layout/RoleShell';
import { RoomDetailSkeleton } from '../../../features/rooms/components/BookingFlow';
import { RoomDetailView } from '../../../features/rooms/components/RoomDetailView';
import { Button } from '../../../shared/ui/Button';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { getRoomDetail } from '../../../features/rooms/public.api';
import { useBoarderNav } from '../../../features/boarder/use-boarder-nav';

export const Route = createFileRoute('/boarder/rooms/$id')({
  component: () => (
    <Protected role="boarder">
      <RoomDetailPage />
    </Protected>
  ),
});

function RoomDetailPage() {
  const { id } = Route.useParams();
  const nav = useBoarderNav();
  const detail = useQuery({
    queryKey: ['listing', Number(id)],
    queryFn: () => getRoomDetail(Number(id)),
  });

  return (
    <RoleShell nav={nav}>
      <RequireTenancy>
        {detail.isLoading ? (
          <RoomDetailSkeleton />
        ) : detail.error ? (
          <ErrorState
            message="We couldn't load this listing."
            hint={detail.error.message}
            action={
              <Button variant="outline" size="sm" onClick={() => void detail.refetch()}>
                Try again
              </Button>
            }
          />
        ) : detail.data ? (
          <RoomDetailView listing={detail.data.data} />
        ) : null}
      </RequireTenancy>
    </RoleShell>
  );
}
