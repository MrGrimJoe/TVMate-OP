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
        className={className}
      />
    );
  }

  if (kind === 'logo') {
    return (
      <div
        className={`flex items-center justify-center bg-[#181c24] text-[11px] font-semibold tracking-wider text-[#9aa3b2] ${className}`}
        aria-label={alt}
      >
        {getInitials(alt)}
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#161a22] via-[#12151b] to-[#0b0d10] p-3 text-center ${className}`}
      aria-label={alt}
    >
      {kind === 'backdrop' ? (
        <Tv className="h-7 w-7 text-[#657083]" />
      ) : (
        <Film className="h-6 w-6 text-[#657083]" />
      )}
      <span className="line-clamp-2 text-xs font-medium text-[#9aa3b2]">{alt}</span>
    </div>
  );
};
