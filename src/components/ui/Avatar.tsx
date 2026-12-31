import { useEffect, useState } from 'react';
import { cn } from './cn';

const sizes = {
  sm: 'h-8 w-8 text-[11.5px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
  xl: 'h-20 w-20 text-2xl',
};

interface AvatarProps {
  src?: string | null;
  name?: string | null;
  size?: keyof typeof sizes;
  className?: string;
  ring?: boolean;
}

function initials(value?: string | null): string {
  const clean = (value ?? '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
}

export function Avatar({ src, name, size = 'md', className, ring }: AvatarProps) {
  const imageSrc = src ?? '';
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    setFailedSrc(null);
  }, [imageSrc]);

  const showImage = Boolean(imageSrc) && failedSrc !== imageSrc;

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-surface-raised font-medium text-ink-secondary',
        ring && 'ring-2 ring-signal/25 ring-offset-2 ring-offset-canvas',
        sizes[size],
        className
      )}
      aria-hidden={showImage ? undefined : true}
    >
      {showImage ? (
        <img
          src={imageSrc}
          alt={name ?? ''}
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(imageSrc)}
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}
