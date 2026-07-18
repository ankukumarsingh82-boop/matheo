import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';

/** Load an authenticated admin proxy path into a blob URL for iframe/img. */
export function useAuthBlobUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!path) {
      setUrl(null);
      setError(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setUrl(null);
    setError(null);

    (async () => {
      try {
        const resp = await api.get(path, { responseType: 'blob' });
        const contentType =
          typeof resp.headers?.['content-type'] === 'string'
            ? resp.headers['content-type']
            : 'application/octet-stream';
        const blob =
          resp.data instanceof Blob
            ? resp.data.type
              ? resp.data
              : new Blob([resp.data], { type: contentType })
            : new Blob([resp.data], { type: contentType });
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setUrl(objectUrl);
      } catch (e: unknown) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Failed to load file');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);

  return { url, error };
}
