// The split layout (templates/page.html): on a wide screen, the story's photos and videos hold still on a
// stage at the left of the window while its text scrolls past on the right.
//
// The top of the page reads as the regular page: the title, then the summary above `<!-- more -->` across the full
// width. The split view starts below the summary, so it scrolls up into place and takes over the window as the
// reader moves into the story. The corner map arrives with it.
//
// The rest of the story is read as a run of scenes. A scene is one photo or video together with the text that leads
// up to it, since a page's text usually introduces the photo that follows ("First up, lions!"). The stage shows a
// scene's photo from the moment the first line of its text reaches the reading line, 45% of the way down the window
// (where the track map takes the reader's place, too). Text after the last photo stays with that photo.
//
// In the text column, each photo shrinks to a small chip (its thumbnail and caption) that marks its place in the
// story, lights up while its photo is on the stage, and brings the photo back when clicked. The chips are the
// page's own photo elements, which the track map follows, so the map and the stage keep the same place in the story.
//
// The text stays in the page's own `#es-content`, which the track map reads, and is laid out in the story's grid
// row by row. This runs as soon as the content is parsed, so the page never draws in its narrow layout first.
// Videos move to the stage only once the deferred scripts have run: the track map finds each photo by its id when
// it loads, and must find a video's in the text column, where its chip is.

(function () {
  'use strict';

  const WIDE = '(min-width: 1000px) and (min-aspect-ratio: 5/4)';
  const READING_LINE = 0.45;

  // Each scene keeps its photo on the stage for at least this much of the window's height of scrolling, measured
  // from the top of the scene's text to the top of the next scene's, so a short scene's photo isn't gone before
  // the reader has taken it in.
  const MIN_SCENE = 0.4;

  // A video plays as its scene comes onto the stage, and pauses when the reader moves on. It plays with sound when
  // the browser allows that, which is once the reader has clicked or tapped on the page, and muted otherwise.
  const AUTOPLAY = true;

  // The split view has taken over once the story's top is this far up the window, and the map comes in.
  const ENGAGED_LINE = 0.25;

  const root = document.documentElement;
  const content = document.getElementById('es-content');
  const stage = document.getElementById('split-stage');
  const page = content && content.closest('.page');
  if (!content || !stage || !page || content.parentNode !== page) return;

  const wide = matchMedia(WIDE);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // The 400 px rendition of a CDN photo, for the blurred backdrop behind it.
  function smallSrc(img) {
    const first = (img.getAttribute('srcset') || '').split(',')[0].trim().split(/\s+/)[0];
    return first || img.currentSrc || img.src;
  }

  function makeFrame(kind) {
    const frame = document.createElement('figure');
    frame.className = 'split-frame is-' + kind;
    return frame;
  }

  function addBackdrop(frame, src) {
    if (!src) return;
    const back = document.createElement('img');
    back.className = 'split-backdrop';
    back.alt = '';
    back.decoding = 'async';
    back.src = src;
    frame.appendChild(back);
  }

  // A photo's frame shows a copy of the page's own image, with the same sources and sizes, so the browser draws it
  // from the file it already fetched for the page. The copy is decoration: the original, in the text column, keeps
  // its alt text for screen readers.
  function photoFrame(img) {
    const frame = makeFrame('photo');
    frame.setAttribute('aria-hidden', 'true');
    addBackdrop(frame, smallSrc(img));

    const photo = img.cloneNode(false);
    photo.removeAttribute('id');
    photo.className = 'split-photo';
    photo.alt = '';
    photo.decoding = 'async';
    frame.appendChild(photo);

    return frame;
  }

  // ------------------------------------------------------------ the summary, and the scenes after it
  const isMedia = el => el.matches('.es_image, .es_video');
  const isDrawn = el => !el.matches('script, style, link, template');
  const isText = el => isDrawn(el) && el.textContent.trim() !== '';

  const children = Array.from(content.children);
  const more = content.querySelector('#continue-reading');
  const summaryEnd = more ? more.closest('#es-content > *') : null;
  const introCount = summaryEnd ? children.indexOf(summaryEnd) + 1 : 0;
  const intro = children.slice(0, introCount).filter(isDrawn);
  const rest = children.slice(introCount).filter(isDrawn);

  const scenes = [];
  let lead = null;
  let pending = [];  // The text since the last photo: the next scene's, or the last scene's if no photo follows.
  for (const el of rest) {
    if (isMedia(el)) {
      let frame, videoId = null, videoEl = null;
      if (el.matches('.es_video')) {
        frame = makeFrame('video');
        const video = el.querySelector('video');
        const poster = video && video.getAttribute('poster');
        videoId = video && video.id;
        videoEl = video;
        addBackdrop(frame, poster);

        // The chip shows the video's poster, with a play mark over it, once the player has moved to the stage.
        if (poster) {
          const thumb = document.createElement('span');
          thumb.className = 'split-chip-poster';
          const img = document.createElement('img');
          img.alt = '';
          img.decoding = 'async';
          img.src = poster;
          thumb.appendChild(img);
          el.insertBefore(thumb, el.querySelector('.caption'));
        }
      } else {
        const img = el.querySelector('img');
        if (!img) continue;
        frame = photoFrame(img);
      }
      el.classList.add('split-chip');
      scenes.push({ start: lead || el, media: el, els: pending.concat(el), frame, videoId, videoEl, wrapper: el.querySelector('.video-wrapper') });
      lead = null;
      pending = [];
    } else {
      if (!lead && isText(el)) lead = el;
      pending.push(el);
    }
  }
  if (!scenes.length) return;
  scenes[scenes.length - 1].els.push(...pending);

  // ------------------------------------------------------------ the story's grid
  // The story (the text and the stage) gets a box of its own, and the stage a track within it, so the stage holds
  // still only until the column's foot and then scrolls away. Outside the split layout, both boxes are transparent
  // to the page's layout, and the rows numbered here mean nothing to the text's own (flex) layout.
  const story = document.createElement('div');
  story.className = 'split-story';
  page.insertBefore(story, content);
  const track = document.createElement('div');
  track.className = 'split-stage-track';
  track.appendChild(stage);
  story.append(track, content);

  const rule = document.createElement('div');
  rule.className = 'split-rule';
  const tail = document.createElement('div');
  tail.className = 'split-tail';
  story.append(rule, tail);

  let row = 1;
  intro.forEach(el => {
    el.classList.add('split-intro');
    el.style.gridRow = row++;
  });
  if (intro.length) intro[intro.length - 1].classList.add('split-intro-end');

  rule.style.gridRow = row++;

  const firstRow = row;
  rest.forEach(el => { el.style.gridRow = row++; });
  if (rest.length) rest[0].classList.add('split-first');
  tail.style.gridRow = row++;

  // The link to the next story (when there is one) closes the split view, beside the map, over the foot of the
  // stage's track: the stage ends with it, so the photo, which makes room for it, always meets it. It holds at the
  // foot of the window from the last photo on (see split.scss).
  const next = document.getElementById('split-next');
  if (next) {
    story.appendChild(next);
    next.style.gridRow = row++;
  }
  track.style.gridRow = firstRow + ' / ' + row;

  scenes.forEach((s, i) => {
    s.frame.dataset.scene = i;
    stage.appendChild(s.frame);
  });

  // ------------------------------------------------------------ the scene in view
  let current = -1;

  function show(k) {
    if (k === current) return;
    const prev = scenes[current];
    current = k;
    scenes.forEach((s, i) => {
      s.frame.classList.toggle('is-current', i === k);
      s.media.classList.toggle('is-current', i === k);

      // The text of the scenes already behind the reader fades back, as their chips do.
      s.els.forEach(el => el.classList.toggle('is-past', i < k));
    });

    // The link to the next story comes up as the last photo arrives.
    root.classList.toggle('es-split-last', !!next && k === scenes.length - 1);

    // A video stops when the reader moves on from it, and starts when the reader arrives at it.
    if (prev && prev.videoId) pauseVideo(prev);
    if (AUTOPLAY && scenes[k].videoId) playVideo(scenes[k]);
  }

  // ------------------------------------------------------------ videos
  // The Video.js player for a scene's video, once the page has set it up.
  const playerOf = s => (window.videojs && window.videojs.getPlayer(s.videoId)) || null;

  // Whether the stage is in the window at all: it scrolls away above the story's end and below its start.
  const stageInView = () => {
    const r = stage.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight;
  };

  // Whether a scene's video may play in the split layout: only while it's on the stage and the stage is in view.
  const mayPlay = s => scenes[current] === s && stageInView();

  // Pauses whether or not the player says it's playing: a play that is still waiting for the video to load reads as
  // paused, and would start anyway once it had.
  function pauseVideo(s) {
    const player = playerOf(s);
    if (player) player.pause();
    if (s.videoEl) s.videoEl.pause();
  }

  // Plays the scene's video if it is still the scene on the stage, with sound if the browser allows it. A player
  // that isn't set up yet starts when it is (see the `setup` hook below).
  function playVideo(s) {
    if (!root.classList.contains('es-split') || !mayPlay(s)) return;
    const player = playerOf(s);
    if (!player) return;
    player.ready(() => {
      if (!mayPlay(s) || !player.paused()) return;
      const tried = player.play();
      if (!tried || !tried.catch) return;
      tried.catch(err => {
        if (!err || err.name !== 'NotAllowedError' || !mayPlay(s)) return;
        player.muted(true);
        const again = player.play();
        if (again && again.catch) again.catch(() => {});
      });
    });
  }

  // A video stops when the stage scrolls out of the window, and starts again when it comes back.
  let stageWasInView = null;
  function watchStage() {
    const inView = stageInView();
    if (inView === stageWasInView) return;
    stageWasInView = inView;
    const s = scenes[current];
    if (!s || !s.videoId) return;
    if (!inView) pauseVideo(s);
    else if (AUTOPLAY) playVideo(s);
  }

  function update() {
    if (!root.classList.contains('es-split')) return;
    root.classList.toggle('es-split-engaged', story.getBoundingClientRect().top < innerHeight * ENGAGED_LINE);

    // While the stage reaches up to the header, its edge runs on up behind the header to the top of the window.
    const box = stage.getBoundingClientRect();
    const pinTop = parseFloat(getComputedStyle(stage).top) || 0;
    root.classList.toggle('es-split-pinned', box.top <= pinTop + 1 && box.bottom > pinTop);

    show(sceneAtReadingLine());
    watchStage();
  }

  // The scene whose text has reached the reading line: the last one to start above it.
  function sceneAtReadingLine() {
    const y = innerHeight * READING_LINE;
    let k = 0;
    for (let i = 1; i < scenes.length; i++) {
      if (scenes[i].start.getBoundingClientRect().top > y) break;
      k = i;
    }
    return k;
  }

  // The track map follows the stage's photo rather than its own guess from the column, which moves on a little
  // sooner, halfway between one chip and the next.
  window.esTrackMapCurrentPhoto = () => root.classList.contains('es-split') ? scenes[sceneAtReadingLine()].media : null;

  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      update();
    });
  }

  // ------------------------------------------------------------ the opening
  // A page with more than one photo opens on them, in turn, filling what the site's introduction leaves of the
  // first window: its cover first, then the photos in the story's order (videos stay in the story). The title, its
  // breadcrumbs, and its date move over them; a labelled chevron leads on into the story. This mirrors the sections'
  // opening (static/photo-section.js).
  const me = document.currentScript;
  const titleBox = page.querySelector(':scope > .title-assembly');
  const CDN_PHOTO = /^https:\/\/img\.ericscouten\.com\/.+\/([^/]+)\/\1-\d+w\.jpg$/;

  const shots = [];
  const cover = me && me.dataset.cover;
  const coverId = cover ? cover.split('/').pop() : null;
  if (cover) {
    shots.push({
      srcset: [1000, 1500, 2400].map(w => cover + '-' + w + 'w.jpg ' + w + 'w').join(', '),
      src: cover + '-1500w.jpg',
      fallback: cover.replace(/[^/]+$/, id => 'cover-' + id + '-1000w.jpg'),
    });
  }

  scenes.forEach(s => {
    if (s.videoId) return;
    const img = s.media.querySelector('img');
    const m = img && CDN_PHOTO.exec(img.getAttribute('src') || '');
    if (m && m[1] === coverId) return;
    shots.push({ srcset: img.getAttribute('srcset') || '', src: img.getAttribute('src') });
  });

  const parts = titleBox ? [...titleBox.querySelectorAll(':scope > .breadcrumb, :scope > h1.title, :scope > .page-date')] : [];
  const hero = shots.length > 1 && parts.length ? document.createElement('div') : null;
  let heroText = null;

  if (hero) {
    hero.className = 'split-hero';
    const photos = document.createElement('div');
    photos.className = 'split-hero-photos';
    photos.setAttribute('aria-hidden', 'true');

    shots.forEach((shot, i) => {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      if (shot.srcset) img.srcset = shot.srcset;
      img.sizes = '100vw';

      // A cover cut from a photo that has no full-size versions falls back to its own crop.
      if (shot.fallback) {
        img.addEventListener('error', () => {
          if (!img.srcset) return;
          img.removeAttribute('srcset');
          img.removeAttribute('sizes');
          img.src = shot.fallback;
        }, { once: true });
      }

      img.src = shot.src;
      if (i > 0) img.loading = 'lazy';
      photos.appendChild(img);
    });

    heroText = document.createElement('div');
    heroText.className = 'split-hero-text';

    const onward = document.createElement('button');
    onward.type = 'button';
    onward.className = 'split-hero-more';
    onward.innerHTML = '<span>Read more</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6"/></svg>';
    onward.addEventListener('click', () => {
      story.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
    });

    hero.append(photos, heroText, onward);
    page.insertBefore(hero, titleBox);

    // The first photo fades in and settles once it has loaded, as the rest do in turn.
    const first = photos.firstElementChild;
    const showFirst = () => requestAnimationFrame(() => requestAnimationFrame(() => first.classList.add('is-shown')));

    if (first.complete && first.naturalWidth) {
      showFirst();
    } else {
      first.addEventListener('load', showFirst, { once: true });
    }

    if (!reduceMotion.matches) {
      const imgs = [...photos.children];
      let at = 0;
      setInterval(() => {
        if (document.hidden || !root.classList.contains('es-split') || hero.getBoundingClientRect().bottom < 0) return;
        const next = (at + 1) % imgs.length;
        imgs[next].loading = 'eager';
        imgs[at].classList.remove('is-shown');
        imgs[next].classList.add('is-shown');
        at = next;
      }, 6000);
    }

    // A big title's first letter sits visibly in from the smaller lines beside it, by the space Expo Sans builds in
    // before it; the title moves left by that space (the table is photo-section.js's, measured from the font).
    const LEAD = {
      A: .009, B: .103, C: .055, D: .103, E: .103, F: .103, G: .055, H: .103, I: .103, J: .003, K: .103, L: .103,
      M: .059, N: .103, O: .055, P: .103, Q: .055, R: .103, S: .031, T: .009, U: .103, V: .024, W: .023, X: .017,
      Y: .005, Z: .036, 0: .037, 1: .057, 2: .043, 3: .037, 4: .02, 5: .039, 6: .043, 7: .027, 8: .041, 9: .038,
    };
    const h1 = parts.find(el => el.matches('h1'));
    const lead = h1 && LEAD[h1.textContent.trim().charAt(0)];
    if (lead) h1.style.setProperty('--split-lead', lead);
  }

  // In the split layout, the opening carries the top of the page: the breadcrumbs, the date (above the title, as in
  // the sections' stories), the title, the places the page is tagged with, and the summary, unless the summary has
  // a photo of its own. The page's other notes (when it was added to the site) follow the story. Outside
  // the split layout, all of it goes back where the regular page has it.
  const notes = titleBox && titleBox.querySelector(':scope > ul.page_meta');
  const places = notes && notes.querySelector(':scope > li.countries_and_states');
  const summary = intro.length && intro.every(el => !isMedia(el) && !el.querySelector('img, video')) ? intro : [];

  let placesList = null, summaryBox = null, notesBox = null;

  if (hero) {
    placesList = document.createElement('ul');
    placesList.className = 'split-hero-places';
    summaryBox = document.createElement('div');
    summaryBox.className = 'split-hero-summary';
    notesBox = document.createElement('div');
    notesBox.className = 'split-notes';
  }

  function placeTitle(onHero) {
    if (!hero) return;

    if (onHero) {
      ['.breadcrumb', '.page-date', 'h1.title'].forEach(sel => {
        const el = parts.find(p => p.matches(sel));
        if (el) heroText.appendChild(el);
      });

      if (places) {
        placesList.appendChild(places);
        heroText.appendChild(placesList);
      }

      if (summary.length) {
        summaryBox.append(...summary);
        heroText.appendChild(summaryBox);
      }

      if (notes) {
        notesBox.appendChild(notes);
        story.after(notesBox);
      }

      const top = hero.getBoundingClientRect().top + scrollY;
      hero.style.setProperty('--split-hero-height', Math.max(innerHeight - top, innerHeight * 0.6) + 'px');
    } else {
      titleBox.prepend(...parts);

      if (notes) {
        if (places) notes.appendChild(places);
        titleBox.appendChild(notes);
      }

      if (summary.length) content.prepend(...summary);
      placesList.remove();
      summaryBox.remove();
      notesBox.remove();
    }
  }

  // ------------------------------------------------------------ switching the layout on and off
  let videosReady = document.readyState !== 'loading';

  function placeVideos(onStage) {
    if (!videosReady) return;
    scenes.forEach(s => {
      if (!s.wrapper) return;
      if (onStage && s.wrapper.parentNode !== s.frame) {
        s.frame.appendChild(s.wrapper);
      } else if (!onStage && s.wrapper.parentNode !== s.media) {
        s.media.insertBefore(s.wrapper, s.media.firstChild);
      }
    });
  }

  // Room after a short scene's chip, so the next scene starts no sooner than `MIN_SCENE` below this one's start.
  function pace() {
    scenes.forEach(s => { s.media.style.marginBottom = ''; });
    if (!root.classList.contains('es-split')) return;

    const min = innerHeight * MIN_SCENE;
    const tops = scenes.map(s => s.start.getBoundingClientRect().top);
    const extra = scenes.map((s, i) => i + 1 < scenes.length ? Math.max(0, min - (tops[i + 1] - tops[i])) : 0);
    scenes.forEach((s, i) => {
      if (!extra[i]) return;
      s.media.style.marginBottom = (parseFloat(getComputedStyle(s.media).marginBottom) + extra[i]) + 'px';
    });
  }

  let paceTimer = 0;
  function repace() {
    clearTimeout(paceTimer);
    paceTimer = setTimeout(() => {
      pace();
      onScroll();
    }, 150);
  }

  function apply() {
    const on = wide.matches;
    root.classList.toggle('es-split', on);
    if (!on) root.classList.remove('es-split-pinned');
    if (!on) root.classList.remove('es-split-engaged', 'es-split-last');
    root.classList.toggle('es-split-opening', on && !!hero);
    placeTitle(on);
    placeVideos(on);
    pace();
    if (on) {
      current = -1;
      update();
    }
  }

  // Whatever starts a video (a play still waiting on the video to load, the reader, the browser), it doesn't play off
  // the stage in the split layout.
  scenes.forEach(s => {
    if (!s.videoEl) return;
    s.videoEl.addEventListener('play', () => {
      if (root.classList.contains('es-split') && !mayPlay(s)) pauseVideo(s);
    });
  });

  // A chip brings its photo back to the stage, at the reading line.
  scenes.forEach(s => {
    s.media.addEventListener('click', e => {
      if (!root.classList.contains('es-split')) return;
      if (e.target.closest('a, button, video, .video-js')) return;
      const top = s.media.getBoundingClientRect().top + scrollY - innerHeight * READING_LINE + 2;
      scrollTo({ top, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });
  });

  apply();
  wide.addEventListener('change', apply);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => {
    onScroll();
    repace();
    if (root.classList.contains('es-split')) placeTitle(true);
  });

  // The text's height settles once its web fonts have loaded.
  if (document.fonts) document.fonts.ready.then(repace);
  addEventListener('load', repace);
  if (!videosReady) {
    document.addEventListener('DOMContentLoaded', () => {
      videosReady = true;
      placeVideos(root.classList.contains('es-split'));
      repace();

      // The page sets up each player shortly after this; one whose scene is already on the stage starts then.
      if (AUTOPLAY && window.videojs && window.videojs.hook) {
        window.videojs.hook('setup', player => {
          const s = scenes[current];
          if (s && s.videoId && player.id() === s.videoId) playVideo(s);
        });
      }
    });
  }
})();
