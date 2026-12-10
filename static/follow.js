// The "follow along" prompt (templates/follow.html, sass/_follow.scss): shown once a reader has spent a while
// with the site, then kept away for a while after they close it, subscribe, or follow one of its links.
//
// What it remembers lives in this browser's localStorage, under `es-follow`: how many pages the reader has opened,
// and until when the prompt stays away. Without storage (a private window, blocked site data), it still works for
// the one page, and simply forgets.
//
// For trying it out, a page's address takes `?follow=`:
// - `card`, `pill`, or `bar` picks that look for the rest of the visit;
// - `now` shows it at once, whatever the reader has done;
// - `reset` forgets everything stored, so the next pages behave as for a new reader.
(() => {
  const el = document.getElementById('es-follow');
  if (!el) return;

  // A lost address's page (templates/404.html) is no place to ask.
  if (document.querySelector('.hm-lost')) return;

  const KEY = 'es-follow';
  const DAY = 24 * 60 * 60 * 1000;

  // How long the prompt stays away after each way of putting it aside.
  const SNOOZE = {
    close: 7 * DAY,
    follow: 60 * DAY,
    subscribe: 365 * DAY,
  };

  // When a reader counts as engaged: a while on this page and a good way down it, or a few pages into the site.
  const ENGAGED_SECONDS = 25;
  const ENGAGED_DEPTH = 0.4;
  const RETURNING_VIEWS = 3;
  const RETURNING_SECONDS = 8;

  // The space kept between the prompt and anything else fixed at the foot of the window.
  const GAP = 12;

  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || {};
    } catch (e) {
      return {};
    }
  };

  const save = (state) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      // Without storage, the prompt only goes away for this page.
    }
  };

  const track = (name) => {
    if (window.fathom && typeof window.fathom.trackEvent === 'function') {
      window.fathom.trackEvent(`follow: ${name} (${el.dataset.variant})`);
    }
  };

  // The preview switches from the page's address.
  const asked = new URLSearchParams(location.search).get('follow');
  if (asked === 'reset') {
    try {
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(KEY);
    } catch (e) {
      // Nothing stored to forget.
    }
  }

  if (['card', 'pill', 'bar'].includes(asked)) {
    try {
      sessionStorage.setItem(KEY, asked);
    } catch (e) {
      // The look then holds for this page only.
    }
  }

  let variant = ['card', 'pill', 'bar'].includes(asked) ? asked : null;
  try {
    variant = variant || sessionStorage.getItem(KEY);
  } catch (e) {
    // Keep the site's own choice.
  }

  if (variant) el.dataset.variant = variant;

  const state = load();
  state.views = (state.views || 0) + 1;
  save(state);

  const force = asked === 'now';
  if (!force && state.until && Date.now() < state.until) return;

  // ---------------------------------------------------------------------------------------------- staying clear
  // The corner map, and the split view's link to the next story, sit at the foot of the window too; the prompt
  // rises above whichever of them it would otherwise cover.
  const obstacles = () => [
    document.querySelector('.es-track-widget.is-corner'),
    document.getElementById('split-next'),
  ].filter(Boolean);

  const lift = () => {
    el.style.removeProperty('--es-follow-lift');
    const mine = el.getBoundingClientRect();
    let bottom = 0;
    for (const o of obstacles()) {
      const r = o.getBoundingClientRect();
      const shown = r.width > 0 && r.height > 0 && getComputedStyle(o).visibility !== 'hidden';
      const across = r.left < mine.right && r.right > mine.left;
      if (shown && across && r.top < innerHeight) {
        bottom = Math.max(bottom, innerHeight - r.top);
      }
    }

    if (bottom > 0) el.style.setProperty('--es-follow-lift', `${bottom + GAP}px`);
  };

  let lifting = false;
  const liftSoon = () => {
    if (lifting) return;
    lifting = true;
    requestAnimationFrame(() => {
      lifting = false;
      lift();
    });
  };

  // ------------------------------------------------------------------------------------------ showing and hiding
  const show = () => {
    if (!el.hidden) return;
    el.hidden = false;
    lift();
    requestAnimationFrame(() => el.classList.add('is-shown'));
    addEventListener('scroll', liftSoon, { passive: true });
    addEventListener('resize', liftSoon);
    if ('ResizeObserver' in window) {
      const watch = new ResizeObserver(liftSoon);
      obstacles().forEach((o) => watch.observe(o));
    }

    track('shown');
  };

  const putAside = (how) => {
    const now = load();
    now.until = Date.now() + SNOOZE[how];
    now.why = how;
    save(now);
    track(how);
  };

  const hide = () => {
    el.classList.remove('is-shown');
    setTimeout(() => {
      el.hidden = true;
    }, 400);
  };

  const setOpen = (open) => {
    el.classList.toggle('is-open', open);
    el.querySelector('.es-follow-open').setAttribute('aria-expanded', String(open));
    if (open) {
      lift();
      el.querySelector('.es-follow-form input[type=email]').focus({ preventScroll: true });
    }
  };

  el.querySelector('.es-follow-open').addEventListener('click', () => {
    setOpen(!el.classList.contains('is-open'));
    track('opened');
  });

  el.querySelectorAll('.es-follow-close').forEach((b) => b.addEventListener('click', () => {
    putAside('close');
    hide();
  }));

  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (el.dataset.variant === 'pill' && el.classList.contains('is-open')) {
      setOpen(false);
      el.querySelector('.es-follow-open').focus();
    } else {
      putAside('close');
      hide();
    }
  });

  el.querySelector('.es-follow-form').addEventListener('submit', () => {
    // Buttondown's own window asks the reader to confirm, as the form at the foot of the page does.
    window.open('https://buttondown.email/scouten', 'popupwindow');
    putAside('subscribe');
    el.classList.add('is-thanked');
    el.querySelector('.es-follow-form').hidden = true;
    el.querySelector('.es-follow-thanks').hidden = false;
    setTimeout(hide, 6000);
  });

  el.querySelectorAll('[data-follow]').forEach((a) => a.addEventListener('click', () => {
    putAside(a.dataset.follow === 'more' ? 'close' : 'follow');
    hide();
  }));

  // The form at the foot of the page asks the same thing; while it's in view, the prompt steps out of the way.
  const footer = document.getElementById('subscribe');
  if (footer && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      el.classList.toggle('is-tucked', entry.isIntersecting);
    }).observe(footer);
  }

  if (force) {
    show();
    return;
  }

  // ------------------------------------------------------------------------------------------------- engagement
  // Time counts only while the page is in front of the reader.
  let seconds = 0;
  let depth = 0;

  const measure = () => {
    const doc = document.documentElement;
    const reach = (scrollY + innerHeight) / Math.max(doc.scrollHeight, 1);
    depth = Math.max(depth, Math.min(reach, 1));
  };

  addEventListener('scroll', measure, { passive: true });
  measure();

  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    seconds += 1;
    const readHere = seconds >= ENGAGED_SECONDS && depth >= ENGAGED_DEPTH;
    const returning = state.views >= RETURNING_VIEWS && seconds >= RETURNING_SECONDS;
    if (readHere || returning) {
      clearInterval(timer);
      removeEventListener('scroll', measure);
      show();
    }
  }, 1000);
})();
