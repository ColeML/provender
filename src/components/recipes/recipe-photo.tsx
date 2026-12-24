"use client";

import { useCallback, useState } from "react";

/**
 * The recipe's photo, loaded from the site the recipe came from, or nothing without one.
 *
 * A plain `<img>` rather than `next/image`: recipes come from any site, so `next/image` would need
 * a remote pattern matching every host, which lets anyone run any image on the web through this
 * app's optimizer. No referrer is sent, because the address of a shared page is its token.
 */
export function RecipePhoto({ src, title }: { src: string | null; title: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  // A photo that fails before hydration fires its error event with nobody listening.
  const checkFailed = useCallback(
    (image: HTMLImageElement | null) => {
      if (image?.complete && image.naturalWidth === 0) {
        setFailedSrc(src);
      }
    },
    [src],
  );

  if (src === null || src === failedSrc) {
    return null;
  }

  return (
    <img
      ref={checkFailed}
      src={src}
      alt={title}
      referrerPolicy="no-referrer"
      fetchPriority="high"
      onError={() => setFailedSrc(src)}
      className="bg-muted mt-4 aspect-3/2 w-full rounded-lg object-cover"
    />
  );
}
