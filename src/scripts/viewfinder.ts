import { webUrl } from '../lib/urls';

type PhotoData = {
  title: string;
  place: string | null;
  date: string | null;
  alt: string;
  src: string;
  srcset: string;
  w: number;
  h: number;
  tone: string;
  camera: string | null;
  lens: string | null;
  focal: string | null;
  aperture: string | null;
  shutter: string | null;
  iso: string | null;
};

const raw = document.getElementById('photo-data')?.textContent;
const pad = (n: number) => String(n).padStart(2, '0');

/* ---- the viewfinder ---- */
const dialog = document.querySelector<HTMLDialogElement>('[data-viewfinder]');
const stage = dialog?.querySelector<HTMLElement>('[data-vf-stage]');
const frameBox = dialog?.querySelector<HTMLElement>('[data-vf-frame]');
const img = dialog?.querySelector<HTMLImageElement>('[data-vf-img]');
const count = dialog?.querySelector<HTMLElement>('[data-vf-count]');
const lcd = dialog?.querySelector<HTMLElement>('[data-vf-lcd]');
const title = dialog?.querySelector<HTMLElement>('[data-vf-title]');
const meta = dialog?.querySelector<HTMLElement>('[data-vf-meta]');
const gear = dialog?.querySelector<HTMLElement>('[data-vf-gear]');

if (raw && dialog && stage && frameBox && img && count && lcd && title && meta && gear) {
  const photos = JSON.parse(raw) as PhotoData[];
  let index = 0;
  const sizes = '(min-width: 64rem) 80vw, 100vw';

  const preload = (i: number) => {
    const photo = photos[(i + photos.length) % photos.length];
    const probe = new Image();
    probe.sizes = sizes;
    probe.srcset = photo.srcset;
    probe.src = webUrl(photo.src);
  };

  const show = (i: number) => {
    index = (i + photos.length) % photos.length;
    const photo = photos[index];
    img.classList.add('is-loading');
    img.onload = () => img.classList.remove('is-loading');
    img.width = photo.w;
    img.height = photo.h;
    img.sizes = sizes;
    img.srcset = photo.srcset;
    img.src = webUrl(photo.src);
    img.alt = photo.alt;
    if (img.complete) img.classList.remove('is-loading');
    dialog.style.setProperty('--vf-tone', photo.tone);

    count.textContent = `${pad(index + 1)} / ${pad(photos.length)}`;
    const readout = [photo.shutter?.replace(/s$/, ''), photo.aperture?.replace('ƒ/', 'F'), photo.iso, photo.focal];
    lcd.replaceChildren(
      ...readout.map((value) => {
        const span = document.createElement('span');
        span.textContent = value ?? '--';
        return span;
      }),
    );
    title.textContent = photo.title;
    meta.textContent = [photo.place, photo.date].filter(Boolean).join(' · ');
    gear.textContent = [photo.camera, photo.lens].filter(Boolean).join(' · ');

    preload(index + 1);
    preload(index - 1);
  };

  const open = (i: number) => {
    show(i);
    dialog.showModal();
  };

  document.addEventListener('click', (event) => {
    const trigger = (event.target as Element).closest<HTMLElement>('[data-open]');
    if (trigger) open(Number(trigger.dataset.open));
  });

  dialog.querySelector('[data-vf-close]')?.addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-vf-prev]')?.addEventListener('click', () => show(index - 1));
  dialog.querySelector('[data-vf-next]')?.addEventListener('click', () => show(index + 1));
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') show(index - 1);
    if (event.key === 'ArrowRight') show(index + 1);
  });

  // swipe sideways to change frames, pull down to put the camera away
  let startX = 0;
  let startY = 0;
  let dx = 0;
  let dy = 0;
  let tracking = false;

  stage.addEventListener('pointerdown', (event) => {
    if ((event.target as Element).closest('button')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    tracking = true;
    startX = event.clientX;
    startY = event.clientY;
    dx = 0;
    dy = 0;
    frameBox.classList.add('is-dragging');
    stage.setPointerCapture(event.pointerId);
  });

  stage.addEventListener('pointermove', (event) => {
    if (!tracking) return;
    dx = event.clientX - startX;
    dy = event.clientY - startY;
    const sideways = Math.abs(dx) > Math.abs(dy);
    frameBox.style.transform = sideways
      ? `translateX(${dx}px)`
      : dy > 0
        ? `translateY(${dy}px) scale(${Math.max(0.85, 1 - dy / 1600)})`
        : '';
    frameBox.style.opacity = !sideways && dy > 0 ? String(Math.max(0.4, 1 - dy / 500)) : '';
  });

  const settle = () => {
    if (!tracking) return;
    tracking = false;
    frameBox.classList.remove('is-dragging');
    frameBox.style.transform = '';
    frameBox.style.opacity = '';
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) show(index + (dx < 0 ? 1 : -1));
    else if (dy > 110 && dy > Math.abs(dx)) dialog.close();
  };
  stage.addEventListener('pointerup', settle);
  stage.addEventListener('pointercancel', settle);
}
