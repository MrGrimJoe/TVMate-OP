import { Film, Tv } from 'lucide-react';
import React, { useState } from 'react';

interface MediaArtworkProps {
  src?: string;
  alt: string;
  kind?: 'poster' | 'backdrop' | 'logo';
  className?: string;
}

function getInitials(label: string): string {
  const words = label
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'TV';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export const MediaArtwork: React.FC<MediaArtworkProps> = ({
  src,
  alt,
  kind = 'poster',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`fade-in ${className}`}
      />
    );
  }

  if (kind === 'logo') {
    return (
      <div
        className={`flex items-center justify-center bg-elevated text-[11px] font-semibold tracking-wider text-label-2 ${className}`}
        aria-label={alt}
      >
        {getInitials(alt)}
      </div>
    );
  }

  // Icon only: every place that shows artwork already prints the title beside or under it.
  return (
    <div className={`flex items-center justify-center bg-surface ${className}`} role="img" aria-label={alt}>
      {kind === 'backdrop' ? <Tv className="h-7 w-7 text-label-3" /> : <span className="line-clamp-3 px-2 text-center text-xs font-medium text-label-2">{alt || <Film className="h-6 w-6" />}</span>}
    </div>
  );
};
