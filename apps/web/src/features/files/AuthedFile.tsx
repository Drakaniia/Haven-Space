import { useQuery } from '@tanstack/react-query';
import type { AnchorHTMLAttributes, ImgHTMLAttributes, MouseEvent } from 'react';

import { useAuth } from '../auth/auth-context';

/** Private R2 files need the session token, which `<img>` and `<a>` cannot send. */
function isPrivateFileUrl(url: string): boolean {
  try {
    return new URL(url).pathname.startsWith('/files/private/');
  } catch {
    return false;
  }
}

async function fetchBlob(url: string, token: string): Promise<Blob> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });

  if (!response.ok) throw new Error(`File request failed (${response.status})`);

  return await response.blob();
}

/** Resolves a stored file URL to something an `<img src>` can load. Legacy and public URLs pass through. */
export function useFileSrc(url: string | null | undefined): string | undefined {
  const { token } = useAuth();
  const isPrivate = Boolean(url && isPrivateFileUrl(url));
  const { data } = useQuery({
    queryKey: ['private-file', url],
    enabled: isPrivate && Boolean(token),
    staleTime: 5 * 60_000,
    queryFn: async () => URL.createObjectURL(await fetchBlob(url!, token!)),
  });

  return isPrivate ? data : url ?? undefined;
}

export function AuthedImage({
  src,
  alt,
  ...props
}: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string; alt: string }) {
  const resolved = useFileSrc(src);

  return <img {...props} alt={alt} src={resolved} />;
}

export function AuthedLink({
  href,
  onClick,
  ...props
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string }) {
  const { token } = useAuth();

  async function open(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);

    if (!isPrivateFileUrl(href) || !token || event.defaultPrevented) return;

    event.preventDefault();
    // Open synchronously so the popup blocker treats it as a user gesture.
    const tab = window.open('', '_blank');

    try {
      const blobUrl = URL.createObjectURL(await fetchBlob(href, token));

      if (tab) tab.location.href = blobUrl;
    } catch {
      tab?.close();
    }
  }

  return <a {...props} href={href} target="_blank" rel="noreferrer" onClick={open} />;
}
