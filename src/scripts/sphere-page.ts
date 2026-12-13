// Selected work: one card shows at a time, 01 first, picked on the three.js sphere by pointer or arrow keys.
// The orange brand tile (and the barp.me wordmark) opens the About card: intro, experience and contact.
// Without WebGL, or if the sphere fails, the sphere is dropped and every card is shown as a plain list.
import type { ProjectSphere } from './project-sphere';
import { prefersReducedMotion, webglAvailable, whenNear } from './three-support';

const root = document.querySelector<HTMLElement>('[data-sphere]');
if (root) init(root);

type Card = number | 'about';

function init(root: HTMLElement) {
  const cards = [...root.querySelectorAll<HTMLElement>('[data-card]')];
  const about = root.querySelector<HTMLElement>('[data-about]');
  const panel = root.querySelector<HTMLElement>('.sphere-panel');
  const host = root.querySelector<HTMLElement>('[data-sphere-host]');
  const order: Card[] = [...cards.keys(), ...(about ? ['about' as const] : [])];
  let sphere: ProjectSphere | null = null;
  let current: Card = 0;

  function show(card: Card) {
    current = card;
    cards.forEach((element, i) => { element.hidden = i !== card; });
    if (about) about.hidden = card !== 'about';
    if (panel) panel.scrollTop = 0;
  }

  function open(card: Card) {
    show(card);
    if (!sphere) return;
    if (card === 'about') sphere.selectBrand();
    else sphere.select(card);
  }

  function flatten() {
    root.classList.add('is-flat');
    panel?.removeAttribute('aria-live');
    cards.forEach((card) => { card.hidden = false; });
    if (about) about.hidden = false;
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
    open(order[(order.indexOf(current) + step + order.length) % order.length]);
  });

  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-about-link]')) {
    link.addEventListener('click', (event) => {
      if (!sphere) return;
      event.preventDefault();
      open('about');
    });
  }

  whenNear(host, async () => {
    try {
      await document.fonts.ready;
      const { mountProjectSphere } = await import('./project-sphere');
      sphere = mountProjectSphere(host, slots, {
        still: prefersReducedMotion(),
        initial: 0,
        onSelect: show,
        onBrand: () => show('about'),
      });
      host.tabIndex = 0;
    } catch (error) {
      console.warn('three.js sphere skipped:', error);
      flatten();
    }
  });
}
