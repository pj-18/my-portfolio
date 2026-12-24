const section = document.querySelector<HTMLElement>('#darkroom');
const roll = section?.querySelector<HTMLElement>('[data-roll]');

if (section && roll) {
  const frames = [...roll.querySelectorAll<HTMLElement>('.frame')];
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- strip / contact sheet ----
     The contact sheet is always what a visitor lands on (it's compact, so phones don't scroll
     past every frame); switching to the strip only lasts until the page is reloaded. */
  const buttons = [...section.querySelectorAll<HTMLButtonElement>('[data-layout-btn]')];
  const setLayout = (layout: string) => {
    roll.dataset.layout = layout;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.layoutBtn === layout));
  };
  for (const button of buttons) button.addEventListener('click', () => setLayout(button.dataset.layoutBtn ?? 'sheet'));
  try {
    localStorage.removeItem('pj:darkroom'); // drop the choice older versions of the page saved
  } catch {
    /* ignore */
  }

  /* ---- desktop arrows for the sideways strip ---- */
  const track = roll.querySelector<HTMLElement>('.roll__frames');
  for (const button of section.querySelectorAll<HTMLButtonElement>('[data-roll-step]')) {
    button.addEventListener('click', () => {
      if (!track) return;
      track.scrollBy({ left: Number(button.dataset.rollStep) * track.clientWidth * 0.75, behavior: 'smooth' });
    });
  }

  /* ---- develop each frame the first time it comes into view ---- */
  if (calm || !('IntersectionObserver' in window)) {
    frames.forEach((frame) => frame.classList.add('is-developed'));
  } else {
    const developer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const frame = entry.target as HTMLElement;
          const img = frame.querySelector('img');
          const develop = () => window.setTimeout(() => frame.classList.add('is-developed'), 250);
          if (!img || img.complete) develop();
          else img.addEventListener('load', develop, { once: true });
          developer.unobserve(frame);
        }
      },
      { threshold: 0.35 },
    );
    frames.forEach((frame) => developer.observe(frame));
  }
}
