import { EmptyState } from '../../../shared/ui/EmptyState';
import { Skeleton } from '../../../shared/ui/Skeleton';

/** Skeleton used while the inbox decides which thread to show. */
export function EmptyThreadPane() {
  return (
    <EmptyState
      icon="chat"
      title="Select a conversation"
      description="Pick a conversation on the left, or contact a landlord from a listing."
    />
  );
}

export function ThreadSkeleton() {
  return (
    <div className="space-y-3 rounded-2xl border border-border bg-surface p-4">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
