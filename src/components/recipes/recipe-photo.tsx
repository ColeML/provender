"use client";

import { type ComponentProps, useState } from "react";

interface SourceImageProps extends Omit<ComponentProps<"img">, "src"> {
  src: string | null;
  alt: string;
}

/** "Plate Utensils" by pepe nero on StockSnap, CC0. */
const DEFAULT_PHOTO = "/default-recipe.jpg";

/**
 * An image loaded from the site the recipe came from, or a default when it is missing or broken.
 *
 * A plain `<img>`: allowing every host in `next/image` would open this app's optimizer to any image
 * on the web. No referrer is sent, as a shared page's address holds its token.
 */
function SourceImage({ src, alt, ...props }: SourceImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  // A photo that fails before hydration fires its error event with nobody listening.
  function checkFailed(image: HTMLImageElement | null) {
    if (image?.complete && image.naturalWidth === 0) {
      setFailedSrc(src);
    }
  }

  const missing = src === null || src === failedSrc;

  return (
    <img
      {...props}
      ref={checkFailed}
      src={missing ? DEFAULT_PHOTO : src}
      alt={missing ? "" : alt}
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
    />
  );
}

export function RecipePhoto({ src, title }: { src: string | null; title: string }) {
  return (
    <SourceImage
      src={src}
      alt={title}
      fetchPriority="high"
      className="bg-muted mt-4 aspect-3/2 w-full rounded-lg object-cover"
    />
  );
}

/** Decorative beside the recipe's title. */
export function RecipeThumbnail({ src }: { src: string | null }) {
  return (
    <span className="bg-muted size-12 shrink-0 overflow-hidden rounded-lg">
      <SourceImage src={src} alt="" loading="lazy" className="size-full object-cover" />
    </span>
  );
}
