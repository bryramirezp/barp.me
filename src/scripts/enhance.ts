// Optional three.js layers over the static page. three.js loads only when a layer's element is near the viewport;
// without WebGL, or if a layer fails, the static element stays. Under reduced motion the asterisk and the
// screenshots stay static and the globe renders one still frame.
import { prefersReducedMotion, webglAvailable, whenNear } from './three-support';

function enhance() {
  if (!webglAvailable()) return;
  const reduced = prefersReducedMotion();
  const fail = (error: unknown) => console.warn('three.js layer skipped:', error);

  if (!reduced) {
    const asterisk = document.querySelector<HTMLElement>('[data-three-asterisk]');
    if (asterisk) whenNear(asterisk, () => {
      import('./asterisk-3d').then(({ mountAsterisk }) => mountAsterisk(asterisk)).catch(fail);
    });
    for (const image of document.querySelectorAll<HTMLImageElement>('[data-three-bend]')) {
      whenNear(image, () => {
        import('./curved-screenshot').then(({ mountCurvedScreenshot }) => mountCurvedScreenshot(image)).catch(fail);
      });
    }
  }

  const globe = document.querySelector<HTMLElement>('[data-three-globe]');
  // The globe sits in the About card, hidden until it opens: it loads the first time it comes into view.
  if (globe) whenNear(globe, () => {
    import('./dot-globe').then(({ mountDotGlobe }) => mountDotGlobe(globe, { still: reduced })).catch(fail);
  });
}

enhance();
