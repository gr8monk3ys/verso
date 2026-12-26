"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A museum's picture, or the back of the canvas when the museum doesn't send it.
 * The pictures live on other people's servers, which move, refuse and go down.
 */
export function PlateImage({
  src,
  alt,
  className,
  back,
}: {
  src: string;
  alt: string;
  className: string;
  back: ReactNode;
}) {
  const image = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState<string | null>(null);

  // A picture can fail before React is listening for it.
  useEffect(() => {
    if (image.current?.complete && image.current.naturalWidth === 0) setFailed(src);
  }, [src]);

  if (failed === src) return back;
  return (
    <img
      ref={image}
      src={src}
      alt={alt}
      loading="lazy"
      // Which page somebody is on is not the museum's to know, and Chicago refuses some that say.
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
      className={className}
    />
  );
}
