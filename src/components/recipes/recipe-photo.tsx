"use client";

import { Utensils } from "lucide-react";
import { type ComponentProps, useState } from "react";

import { cn } from "@/lib/utils";

interface SourceImageProps extends Omit<ComponentProps<"img">, "src"> {
  src: string | null;
  alt: string;
}

/**
 * The recipe's photo, or a fork and knife when it is missing or broken.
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

  if (src === null || src === failedSrc) {
    return (
      <span
        className={cn("text-muted-foreground flex items-center justify-center", props.className)}
      >
        <Utensils aria-hidden strokeWidth={1.5} className="size-1/2 max-h-16" />
      </span>
    );
  }

  return (
    <img
      {...props}
      ref={checkFailed}
      src={src}
      alt={alt}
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

export function RecipeThumbnail({ src }: { src: string | null }) {
  return (
    <span className="bg-muted size-12 shrink-0 overflow-hidden rounded-lg">
      <SourceImage src={src} alt="" loading="lazy" className="size-full object-cover" />
    </span>
  );
}
