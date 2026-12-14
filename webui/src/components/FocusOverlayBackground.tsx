import { useState } from "react";

export interface FocusOverlayBackgroundProps {
  /** The image URL from the user's configuration, or empty for the gradient. */
  url: string;
}

/**
 * The surface behind the fullscreen focus overlay's clock.
 *
 * Two layers, always both painted:
 *
 * - the **gradient**, the base. A muted two-stop vertical wash built
 *   from the theme tokens, with the darker stop on top and the lighter
 *   one below. It is the whole surface when there is no image, and it
 *   is what the image lands on when there is one, so a slow or failed
 *   load never leaves a seam.
 * - the **image**, over the gradient, `object-cover` across the
 *   surface. It is requested only when the URL is set, and once it
 *   fails it is dropped for good: a broken wallpaper is not a page
 *   error, and the overlay keeps the gradient.
 *
 * The failure state is local, and so is the one decision this
 * component makes: `loaded ? image : gradient`. The overlay does not
 * know that an image failed; it only ever sees the surface.
 *
 * The scrim over the surface is the overlay's own (it tints whatever
 * is painted here), so it is not a layer of this component.
 */
export function FocusOverlayBackground({ url }: FocusOverlayBackgroundProps) {
  const [failed, setFailed] = useState(false);
  const showImage = url !== "" && !failed;

  return (
    <>
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, color-mix(in oklab, var(--ink) 28%, var(--canvas)), color-mix(in oklab, var(--ink) 8%, var(--canvas)))",
        }}
      />
      {showImage ? (
        <img
          src={url}
          alt=""
          className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : null}
    </>
  );
}
