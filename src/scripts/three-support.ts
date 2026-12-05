// Shared helpers for the optional three.js layers. The static page is the baseline: every layer only
// replaces a static element after its renderer works, and leaves it untouched if anything fails.

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
// Frame-rate independent smoothing: `rate` is the fraction applied per 60 Hz frame.
export const damp = (rate: number, dt: number) => 1 - (1 - rate) ** (dt * 60);
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function prefersReducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function webglAvailable() {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!context) return false;
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

// Runs `load` once, when `element` comes within `margin` of the viewport.
export function whenNear(element: Element, load: () => void, margin = '300px') {
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    load();
  }, { rootMargin: margin });
  observer.observe(element);
}

// Calls `onChange` with true or false as `element` enters or leaves the viewport.
export function watchVisibility(element: Element, onChange: (visible: boolean) => void) {
  const observer = new IntersectionObserver(([entry]) => onChange(entry.isIntersecting));
  observer.observe(element);
  return () => observer.disconnect();
}

export function pixelRatio() {
  return Math.min(window.devicePixelRatio || 1, 2);
}
