import { useAuthBlobUrl } from '../hooks/useAuthBlobUrl';
import { isDirectImageUrl, toAuthFileApiPath } from '../lib/auth-file-url';

type AuthBlobImageProps = {
  src: string;
  alt: string;
  className?: string;
};

/**
 * Renders a stored `/uploads/...` (or files proxy) image via authenticated
 * blob fetch. Direct http(s)/blob/data URLs pass through unchanged.
 */
export default function AuthBlobImage({ src, alt, className }: AuthBlobImageProps) {
  const direct = isDirectImageUrl(src);
  const apiPath = direct ? null : toAuthFileApiPath(src);
  const { url, error } = useAuthBlobUrl(apiPath);

  if (direct) {
    return <img alt={alt} className={className} src={src} />;
  }

  if (error || (!apiPath && !direct)) {
    return (
      <img
        alt={alt}
        className={className}
        src=""
        style={{ background: '#f3f4f6', minHeight: 48 }}
      />
    );
  }

  if (!url) {
    return (
      <img
        alt={alt}
        className={className}
        src=""
        style={{ background: '#f3f4f6', minHeight: 48, opacity: 0.5 }}
      />
    );
  }

  return <img alt={alt} className={className} src={url} />;
}
