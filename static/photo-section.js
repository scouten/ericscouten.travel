// The photo-forward section layout (templates/section.html): the section's title opens on a window-filling photo,
// and each story after it gets a window of its own, its photo filling the canvas and its few lines of text laid
// over it, with a chevron to the next. A country's or state's page (templates/taxonomy_single.html) takes the same
// layout for its stories, and the countries page (templates/page.html) for its countries.
//
// The script's tag can say where the cards are (`data-list`, a selector; the section's list of stories by default),
// what they are (`data-noun`), the page's own photo to open on (`data-cover`, the CDN's path to the photo, or
// `data-cover-crop`, its cover's crop), and a line to run above the title (`data-dates`).
//
// Only on a wide screen (a laptop, or an iPad held sideways), as with the split layout of a story's own page:
// elsewhere the page keeps the theme's simpler list of cards. The parts move only within the section, and the
// `es-photo-section` class (which the stylesheet waits on) follows the screen, so a turn of an iPad switches the
// layout either way.
//
// This script runs as the section's list of stories finishes loading (its tag follows the list), so it reshapes
// the page before it is first drawn. The corner map's own script runs later (deferred) and finds the stories'
// cards where it expects them.
(function () {
  const me = document.currentScript;
  const root = document.documentElement;
  const list = document.querySelector(me.dataset.list || '.section > ul.pages');
  const cards = list ? [...list.querySelectorAll(':scope > .card')] : [];
  if (!cards.length) return;

  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  const WIDE = matchMedia('(min-width: 1000px) and (min-aspect-ratio: 5/4)');

  // A cover's crop, or (on the states' index) a photo from inside a story, in the size the page names.
  const CDN_COVER = /^(https:\/\/img\.ericscouten\.com\/.+)\/((?:cover-)?.+)-1000w\.jpg$/;
  const noun = me.dataset.noun || 'story';
  const plural = n => n + ' ' + (n === 1 ? noun : noun.endsWith('y') ? noun.slice(0, -1) + 'ies' : noun + 's');
  const COVERS = 8;  // The most photos the opening shows in turn.
  const RAIL = 30;  // The most cards that get a dot each; past that, the dots would run off the window.

  // The story whose window crosses this line, as a fraction of the window's height, is current. The corner maps
  // (the theme's section-track-map.js, and the site's corner-map.js) follow the card that crosses the same line, so
  // the map and the photo change together.
  const FOCUS_LINE = 0.4;

  // A card's name and link, for the rail and the chevrons: as the section's cards carry them, or from its title.
  const titleOf = card => card.dataset.title || card.dataset.name ||
    (card.querySelector('.card-header .title a, .card-header .title') || { textContent: '' }).textContent.trim();
  const linkOf = card => {
    const a = card.querySelector('.card-header .title a');
    return card.dataset.permalink || card.dataset.href || (a ? a.href : '#');
  };

  // A CDN cover is a 1000-pixel crop; the photo it was cut from usually waits beside it in sizes up to 2400
  // pixels. When it doesn't (a cover cut from a photo the story doesn't show), the image goes back to the crop.
  function fullSize(img, base, fallback) {
    img.srcset = base + '-1000w.jpg 1000w, ' + base + '-1500w.jpg 1500w, ' + base + '-2400w.jpg 2400w';
    img.sizes = '100vw';

    img.addEventListener('error', () => {
      if (!img.srcset) return;
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img.src = fallback;
    }, { once: true });
  }

  function coverOfUrl(url) {
    const m = CDN_COVER.exec(url || '');
    return m ? { base: m[1] + '/' + m[2], fallback: m[0] } : null;
  }

  const coverOf = img => img && coverOfUrl(img.getAttribute('src'));

  function chevron(label, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ps-next';
    b.setAttribute('aria-label', label);
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6"/></svg>';
    b.addEventListener('click', onClick);
    return b;
  }

  const go = el => el.scrollIntoView({ behavior: RM.matches ? 'auto' : 'smooth', block: 'start' });

  // ------------------------------------------------------------ the stories
  // Each card keeps the theme's parts (its header, cover, and summary) so the corner map's script still finds them;
  // the header and summary move together into a panel over the photo.
  const section = list.parentElement;
  list.classList.add('ps-stories');

  // Every story's photo sits on the screen (behind the page, until its turn), so the browser's own lazy loading
  // would fetch them all at once. Past the first two, each waits for its story to come near (see `update`).
  const wakes = new Map();
  const wake = card => {
    const fn = wakes.get(card);
    if (!fn) return;
    wakes.delete(card);
    fn();
  };

  cards.forEach((card, i) => {
    card.classList.add('ps-story');
    const header = card.querySelector('.card-header');
    const content = card.querySelector('.card-content');
    const img = card.querySelector('.card-image img');
    if (img) {
      const cover = coverOf(img);
      const src = img.getAttribute('src');
      img.decoding = 'async';
      const load = () => {
        if (cover) fullSize(img, cover.base, cover.fallback);
        if (src && !img.getAttribute('src')) img.src = src;
      };

      if (i > 1) {
        img.loading = 'lazy';
        img.removeAttribute('src');
        wakes.set(card, load);
      } else {
        load();
      }
    } else {
      card.classList.add('ps-no-photo');
    }

    const panel = document.createElement('div');
    panel.className = 'ps-panel';

    // The date runs above the title, in the map's amber.
    const meta = document.createElement('p');
    meta.className = 'ps-meta';
    const date = header && header.querySelector('.date');
    meta.textContent = date ? date.textContent.trim() : '';

    // A trip's link says how many stories it holds.
    const more = content && content.querySelector('.read-more a');
    const stories = Number(card.dataset.days);

    if (more && stories) {
      more.textContent = 'Read ' + stories + ' travel ' + (stories === 1 ? 'story' : 'stories') + ' \u2192';
    }

    if (header) panel.append(meta, header);
    if (content) panel.append(content);
    card.append(panel);

    const next = cards[i + 1];
    if (next) card.append(chevron('Next: ' + (titleOf(next) || 'the next ' + noun), () => go(next)));

    // The story's photo, text, and chevron fill the screen behind the page (see `.ps-frame`).
    const frame = document.createElement('div');
    frame.className = 'ps-frame';
    frame.append(...card.childNodes);
    card.append(frame);
  });

  // ------------------------------------------------------------ the opening
  // The section's title, breadcrumbs, and introduction open the page over its own cover, if it has one, and then
  // the stories' covers in turn. The opening fills the first window, running on up under the site's header.
  const hero = document.createElement('div');
  hero.className = 'ps-hero';
  const stage = document.createElement('div');
  stage.className = 'ps-hero-photos';
  stage.setAttribute('aria-hidden', 'true');

  const covers = cards.map(c => coverOf(c.querySelector('.card-image img'))).filter(Boolean);
  const own = me.dataset.cover ?
    { base: me.dataset.cover, fallback: me.dataset.cover.replace(/[^/]+$/, id => 'cover-' + id + '-1000w.jpg') } :
    coverOfUrl(me.dataset.coverCrop);

  if (own) covers.splice(0, covers.length, own, ...covers.filter(c => c.base !== own.base));
  covers.splice(COVERS);
  covers.forEach((c, i) => {
    const img = document.createElement('img');
    img.alt = '';
    fullSize(img, c.base, c.fallback);
    img.src = c.base + '-1500w.jpg';
    if (i > 0) img.loading = 'lazy';
    stage.append(img);
  });

  // The first photo, too, fades in and settles once it has loaded, as the rest do in turn.
  const first = stage.firstElementChild;

  if (first) {
    const show = () => requestAnimationFrame(() => requestAnimationFrame(() => first.classList.add('is-shown')));

    if (first.complete && first.naturalWidth) {
      show();
    } else {
      first.addEventListener('load', show, { once: true });
    }
  }
  if (!covers.length) hero.classList.add('ps-no-photo');

  const intro = document.createElement('div');
  intro.className = 'ps-hero-text';
  // A page's title sits beside its text rather than in it.
  const title = section.querySelector(':scope > .title-assembly') ||
    section.parentElement.querySelector(':scope > .title-assembly');
  if (title) intro.append(title);

  // The section's own words, if it has any (everything between its title and its lists).
  [...section.children].forEach(el => {
    if (el === list || el.matches('script, link, style, #es-track-widget, .es-track-modal, #es-section-track-config')) return;
    intro.append(el);
  });

  // A trip's dates run just above the title, below the breadcrumbs.
  const heading = title && [...title.children].find(el => el.matches('h1') || el.querySelector('h1'));

  if (me.dataset.dates) {
    const dates = document.createElement('p');
    dates.className = 'ps-meta';
    dates.textContent = me.dataset.dates;

    if (heading) {
      heading.before(dates);
    } else {
      intro.prepend(dates);
    }
  }

  // The way on to the stories: a pill that counts them ("3 travel stories", "6 trips"), with a chevron.
  const onward = document.createElement('button');
  onward.type = 'button';
  onward.className = 'ps-hero-more';
  onward.innerHTML = '<span></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6"/></svg>';
  onward.firstChild.textContent = plural(cards.length);
  onward.addEventListener('click', () => go(cards[0]));

  hero.append(stage, intro, onward);
  list.before(hero);

  // The opening fills the window below wherever it starts.
  function fitHero() {
    const top = hero.getBoundingClientRect().top + scrollY;
    hero.style.setProperty('--ps-hero-height', Math.max(innerHeight - top, innerHeight * 0.6) + 'px');
    hero.classList.toggle('ps-long', intro.getBoundingClientRect().height > innerHeight - top - 96);
  }
  addEventListener('resize', () => { if (WIDE.matches) fitHero(); });

  // The opening shows its covers in turn.
  if (covers.length > 1 && !RM.matches) {
    const shots = [...stage.children];
    let at = 0;
    setInterval(() => {
      if (document.hidden || !WIDE.matches || hero.getBoundingClientRect().bottom < 0) return;
      const next = (at + 1) % shots.length;
      shots[next].loading = 'eager';
      shots[at].classList.remove('is-shown');
      shots[next].classList.add('is-shown');
      at = next;
    }, 6000);
  }

  // ------------------------------------------------------------ the rail
  // A dot per story down the window's left edge, the current one lit: where the reader is, and a way to any story.
  // A long list (the countries) goes without.
  const rail = document.createElement('nav');
  rail.className = 'ps-rail';
  rail.setAttribute('aria-label', 'Stories on this page');
  const dots = cards.length > RAIL ? [] : cards.map(card => {
    const a = document.createElement('a');
    a.href = linkOf(card);
    a.title = titleOf(card);
    a.setAttribute('aria-label', titleOf(card) || 'Story');
    a.addEventListener('click', e => { e.preventDefault(); go(card); });
    rail.append(a);
    return a;
  });
  if (dots.length) document.body.append(rail);

  // ------------------------------------------------------------ while scrolling
  // The story that holds the focus line is current: its text rises into place and its dot lights. Its photo is on
  // show from then until the next story takes the line; before the first story, the first photo
  // waits under the opening, and past the last, the last photo stays under the page's foot (whose arrival puts the
  // last story's text away). Each photo drifts a little as its story passes, for depth.
  let foot = null;  // Not yet parsed when this script runs.
  let ticking = false;
  function update() {
    ticking = false;
    if (!WIDE.matches) return;
    const h = innerHeight;
    const line = h * FOCUS_LINE;
    let current = -1;
    let pictured = 0;
    cards.forEach((card, i) => {
      const r = card.getBoundingClientRect();
      if (r.top <= line) pictured = i;
      if (r.top <= line && r.bottom > line) current = i;
      if (r.top < 2 * h && r.bottom > -h) wake(card);
      if (r.bottom < -h || r.top > 2 * h) return;

      // From -1 (the story's foot entering below) to 1 (its head leaving above).
      const p = Math.max(-1, Math.min(1, (h / 2 - (r.top + r.height / 2)) / ((h + r.height) / 2)));
      card.style.setProperty('--ps-drift', RM.matches ? '0' : p.toFixed(4));
    });
    foot = foot || document.querySelector('cta, footer');
    if (foot && foot.getBoundingClientRect().top < h) current = -1;

    cards.forEach((card, i) => {
      card.classList.toggle('is-pictured', i === pictured);
      card.classList.toggle('is-current', i === current);
      if (dots[i]) dots[i].classList.toggle('is-current', i === current);
    });
    wake(cards[pictured]);
    rail.classList.toggle('is-shown', current >= 0);
  }
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }

  function apply() {
    root.classList.toggle('es-photo-section', WIDE.matches);
    if (WIDE.matches) {
      fitHero();
      update();
    } else {
      cards.forEach(wake);
    }
  }
  // A big title's first letter sits visibly in from the smaller lines beside it, by the space Expo Sans builds in
  // before it. Each title moves left by that space, in ems so it holds at any size, to line up with them. The
  // spaces were measured from the font once, since browsers don't agree on measuring a letter's ink (Safari's canvas
  // reports none).
  const LEAD = {
    A: .009, B: .103, C: .055, D: .103, E: .103, F: .103, G: .055, H: .103, I: .103, J: .003, K: .103, L: .103,
    M: .059, N: .103, O: .055, P: .103, Q: .055, R: .103, S: .031, T: .009, U: .103, V: .024, W: .023, X: .017,
    Y: .005, Z: .036, 0: .037, 1: .057, 2: .043, 3: .037, 4: .02, 5: .039, 6: .043, 7: .027, 8: .041, 9: .038,
  };

  document.querySelectorAll('.ps-hero h1.title, .ps-story .card-header .title').forEach(el => {
    const lead = LEAD[el.textContent.trim().charAt(0)];
    if (lead) el.style.setProperty('--ps-lead', lead);
  });

  apply();
  WIDE.addEventListener('change', apply);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
})();
