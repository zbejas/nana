import type { ImgHTMLAttributes, ReactNode } from 'react';
import { useAttachmentImage } from '../../lib/useAttachmentImage';

interface AttachmentImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError'> {
  src?: string | null;
  fallback?: ReactNode;
}

/**
 * Image primitive for protected and external sources. It resolves a valid
 * attachment token, retries once on error, and renders `fallback` instead of a
 * broken image element when the source is unavailable.
 */
export function AttachmentImage({ src, fallback = null, ...props }: AttachmentImageProps) {
  const image = useAttachmentImage(src);
  if (!image.src) return <>{fallback}</>;
  return <img {...props} src={image.src} onError={image.onError} />;
}
