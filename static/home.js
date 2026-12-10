// The home page's opening (templates/home.html): its photos, the covers of the latest trips, take turns, and the
// caption at the corner follows them to say which trip each is from. Without this script, the first photo stays.
(() => {
  const SHOW_FOR = 7000;  // How long each photo stays before the next fades in, in milliseconds.

  const hero = document.querySelector('.hm-hero');
  if (!hero) return;
  const slides = [...hero.querySelectorAll('.hm-hero-slide')];
  const caption = hero.querySelector('.hm-hero-caption');
  const captionTitle = caption && caption.querySelector('.hm-hero-caption-title');
  const captionLabel = caption && caption.querySelector('.hm-meta');
  if (slides.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // The later photos load once the first is in, so they're ready by their turn.
  addEventListener('load', () => slides.forEach(s => s.querySelector('img').loading = 'eager'), { once: true });

  let shown = 0, timer = null, visible = true;

  function next() {
    slides[shown].classList.remove('is-shown');
    shown = (shown + 1) % slides.length;
    const slide = slides[shown];
    slide.classList.add('is-shown');
    if (!caption) return;

    // The caption fades out and back in with the new trip's name.
    caption.classList.add('is-changing');
    setTimeout(() => {
      caption.href = slide.dataset.url;
      captionTitle.textContent = slide.dataset.title;
      captionLabel.textContent = slide.dataset.label;
      caption.classList.remove('is-changing');
    }, 600);
  }

  // The photos turn only while the opening is on screen and the page is in view.
  function run() {
    const on = visible && !document.hidden;
    if (on && !timer) timer = setInterval(next, SHOW_FOR);
    else if (!on && timer) { clearInterval(timer); timer = null; }
  }

  new IntersectionObserver(es => { visible = es[0].isIntersecting; run(); }).observe(hero);
  document.addEventListener('visibilitychange', run);
})();
