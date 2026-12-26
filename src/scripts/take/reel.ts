/** Where a page of tall chapters is scrolled to, as "chapter index + how far through that chapter". */
export function makeReel(sections: HTMLElement[]) {
  let tops: { top: number; height: number }[] = [];
  const measure = () => {
    tops = sections.map((s) => ({ top: s.offsetTop, height: s.offsetHeight }));
  };
  measure();
  return {
    measure,
    place() {
      const y = window.scrollY;
      let i = 0;
      while (i < tops.length - 1 && y >= tops[i + 1].top - 0.5) i++;
      const { top, height } = tops[i];
      const last = i === tops.length - 1;
      return i + Math.min(last ? 1 : 0.99999, Math.max(0, (y - top) / height));
    },
    /** Goes straight to a moment. */
    seek(scene: number, p = 0) {
      const { top, height } = tops[scene];
      window.scrollTo({ top: p || scene ? top + height * p + 1 : 0, behavior: 'instant' });
    },
  };
}
