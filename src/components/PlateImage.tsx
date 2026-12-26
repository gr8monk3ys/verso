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
  waiting = "",
  back,
}: {
  src: string;
  alt: string;
  className: string;
  /** Extra classes until the picture arrives, to hold its room on the page. */
  waiting?: string;
  back: ReactNode;
}) {
  const image = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);

  // A picture can arrive or fail before React is listening for it.
  useEffect(() => {
    if (!image.current?.complete) return;
    if (image.current.naturalWidth === 0) setFailed(src);
    else setArrived(src);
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
      onLoad={() => setArrived(src)}
      onError={() => setFailed(src)}
      className={arrived === src ? className : `${className} ${waiting}`}
    />
  );
}
