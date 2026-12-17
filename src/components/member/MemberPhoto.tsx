/**
 * A member's photo, with the things a photo needs on a slow phone.
 *
 * The card never shows an empty dark box: while the photo downloads, a warm
 * burgundy tint (picked deterministically from the member's name, so it does
 * not change between renders) shimmers in its place, and the photo fades in on
 * top of it. Members without a photo get their initial on the same gradient
 * instead of a grey silhouette.
 *
 * Geometry is fixed by the caller (`aspect-[7/10]` on the card), and the image
 * carries `width`/`height` as well, so nothing shifts when it arrives.
 */

import React, { useEffect, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';

/** Four gradients, all inside the brand family. */
const TINTS = [
  'linear-gradient(155deg, #7a1b33 0%, #4e1224 55%, #2a1219 100%)',
  'linear-gradient(150deg, #8d2a44 0%, #5c1226 52%, #2b141a 100%)',
  'linear-gradient(160deg, #6b1a2f 0%, #43202a 58%, #241a1a 100%)',
  'linear-gradient(145deg, #93405a 0%, #631a30 50%, #331520 100%)',
];

function tintFor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 100000;
  }
  return TINTS[hash % TINTS.length];
}

function initials(name: string): string {
  return (
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'M'
  );
}

interface MemberPhotoProps {
  src: string | null;
  alt: string;
  /** The member's name: seeds the placeholder tint and the initials. */
  name: string;
  className?: string;
  width?: number;
  height?: number;
  /** First visible row only. */
  eager?: boolean;
  /**
   * The photo exists but must not be fetched yet (a page waiting just off
   * screen): the tint and shimmer hold its place until the page is warm.
   */
  deferred?: boolean;
}

export const MemberPhoto: React.FC<MemberPhotoProps> = ({
  src,
  alt,
  name,
  className = '',
  width = 400,
  height = 560,
  eager = false,
  deferred = false,
}) => {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  // One automatic retry, then a clean placeholder. An unavailable photo must
  // never refetch the profile, clear the card or reload the page.
  const [retryToken, setRetryToken] = useState(0);
  const [failed, setFailed] = useState(false);

  // A cached photo may already be complete before React attaches onLoad.
  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    setRetryToken(0);
    const image = imageRef.current;
    if (image && image.complete && image.naturalWidth > 0) setLoaded(true);
  }, [src]);

  const resolvedSrc = (() => {
    if (!src || failed) return null;
    if (!retryToken) return src;
    return `${src}${src.includes('?') ? '&' : '?'}retry=${retryToken}`;
  })();

  const handleError = () => {
    if (!retryToken) {
      setRetryToken(1);
      return;
    }
    setFailed(true);
  };

  const tint = tintFor(name || 'member');

  return (
    <>
      <span
        aria-hidden
        className={`photo-placeholder ${loaded ? 'is-loaded' : ''}`}
        style={{ backgroundImage: tint }}
      />

      {resolvedSrc && !deferred ? (
        <img
          ref={imageRef}
          src={resolvedSrc}
          alt={alt}
          onError={handleError}
          onLoad={() => setLoaded(true)}
          width={width}
          height={height}
          loading={eager ? 'eager' : 'lazy'}
          // @ts-expect-error -- supported in Chromium; React types lag behind.
          fetchpriority={eager ? 'high' : 'auto'}
          decoding="async"
          className={`photo-image ${loaded ? 'is-loaded' : ''} ${className}`}
        />
      ) : resolvedSrc ? null : (
        <span
          className="absolute inset-0 flex items-center justify-center text-white/85"
          aria-label={alt ? `${alt} has no photo` : undefined}
        >
          <span className="font-display text-[1.6rem] font-semibold tracking-[0.06em]">
            {initials(name)}
          </span>
          <UserRound className="sr-only" aria-hidden />
        </span>
      )}
    </>
  );
};
