// Selected work: one project card shows at a time, 01 first, picked on the three.js sphere by pointer or arrow keys.
// Without WebGL, or if the sphere fails, the sphere is dropped and every card is shown as a plain list.
import type { ProjectSphere } from './project-sphere';
import { prefersReducedMotion, webglAvailable, whenNear } from './three-support';

const root = document.querySelector<HTMLElement>('[data-sphere]');
if (root) init(root);

function init(root: HTMLElement) {
  const cards = [...root.querySelectorAll<HTMLElement>('[data-card]')];
  const host = root.querySelector<HTMLElement>('[data-sphere-host]');
  let sphere: ProjectSphere | null = null;
  let current = 0;

  function show(slot: number) {
    current = slot;
    cards.forEach((card, i) => { card.hidden = i !== slot; });
  }

  function flatten() {
    root.classList.add('is-flat');
    root.querySelector('.sphere-panel')?.removeAttribute('aria-live');
    cards.forEach((card) => { card.hidden = false; });
  }

  if (!host || !webglAvailable()) { flatten(); return; }
  const slots = cards.map((card) => ({
    number: card.dataset.number ?? '',
    name: card.dataset.name ?? '',
    soon: card.dataset.soon === 'true',
  }));

  host.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step || !sphere) return;
    event.preventDefault();
    const next = (current + step + cards.length) % cards.length;
    show(next);
    sphere.select(next);
  });

  whenNear(host, async () => {
    try {
      await document.fonts.ready;
      const { mountProjectSphere } = await import('./project-sphere');
      sphere = mountProjectSphere(host, slots, { still: prefersReducedMotion(), initial: 0, onSelect: show });
      host.tabIndex = 0;
    } catch (error) {
      console.warn('three.js sphere skipped:', error);
      flatten();
    }
  });
}
