import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useAuth } from '../auth/auth-context';
import { clearStoredAuth } from '../auth/auth-store';
import { googleAuthorizeUrl } from '../auth/oauth';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Modal } from '../../shared/ui/Modal';
import { setPendingToast } from '../../shared/ui/pending-toast';
import { deleteAccount, deletionStatus } from './deposits.api';

export function DeleteAccount({
  token,
  role,
  google,
  password,
}: {
  token: string;
  role: 'boarder' | 'landlord';
  google: boolean;
  password: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [proof, setProof] = useState('');
  const cache = useQueryClient();
  const { user } = useAuth();
  const status = useQuery({
    queryKey: ['clearance', user?.id],
    queryFn: () => deletionStatus(token),
  });
  useEffect(() => {
    const value = new URLSearchParams(location.hash.slice(1)).get('deletion');
    if (value) {
      setProof(value);
      setOpen(true);
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  }, []);
  const remove = useMutation({
    mutationFn: (value: string) => deleteAccount(token, value, proof),
    onSuccess: () => {
      cache.clear();
      clearStoredAuth();
      setPendingToast('success', 'Your account has been deleted.');
      location.replace('/auth/login');
    },
    onError: () => void status.refetch(),
  });
  return (
    <Card className="space-y-3 text-sm">
      <h3 className="font-semibold text-lg">Delete account</h3>
      <Link
        className="text-primary underline"
        to={role === 'boarder' ? '/boarder/deposits' : '/landlord/deposits'}
      >
        Review deposits and advance payments
      </Link>
      {status.error && <p role="alert">{status.error.message}</p>}
      {status.data && (
        <>
          <p>Financial clearance · {status.data.clearance_status.replaceAll('_', ' ')}</p>
          <ul className="divide-y divide-border">
            {status.data.checks.map(c => (
              <li key={c.key} className="py-2">
                {c.passed ? 'Passed' : 'Blocked'} · {c.label}
                {c.reason && <p className="text-error-ink">{c.reason}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void status.refetch()}>
          Recheck eligibility
        </Button>
        <Button
          variant="dangerGhost"
          disabled={!status.data?.eligible}
          onClick={() => setOpen(true)}
        >
          Delete account
        </Button>
      </div>
      <Modal
        open={open}
        title="Delete Your Account?"
        onClose={() => {
          setOpen(false);
          setProof('');
        }}
      >
        <form
          className="space-y-4"
          onSubmit={e => {
            e.preventDefault();
            remove.mutate(String(new FormData(e.currentTarget).get('password') ?? ''));
          }}
        >
          <p>
            Are you sure you want to permanently delete your Haven-Space account? You will lose
            access to your account and its associated services. Necessary historical records,
            including financial transactions and audit records, may be retained for legitimate
            recordkeeping and legal requirements. This action cannot be undone.
          </p>
          {password && !proof && (
            <label className="block">
              Confirm password
              <input
                className="block w-full rounded-xl border p-3"
                type="password"
                name="password"
                autoComplete="current-password"
                required
              />
            </label>
          )}
          {google && (
            <a
              className="block underline"
              href={googleAuthorizeUrl('login', role, '/auth/verify-deletion')}
            >
              {proof ? 'Verify again with Google' : 'Verify with Google'}
            </a>
          )}
          <label className="block">
            <input type="checkbox" required /> I understand that deletion is permanent.
          </label>
          {remove.error && <p role="alert">{remove.error.message}</p>}
          <Button
            variant="danger"
            type="submit"
            disabled={!status.data?.eligible || remove.isPending || (!password && !proof)}
          >
            Delete Account
          </Button>
        </form>
      </Modal>
    </Card>
  );
}
