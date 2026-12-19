// The split layout (templates/page.html): on a wide screen, the story's photos and videos hold still on a
// stage at the left of the window while its text scrolls past on the right.
//
// A page with an opening (see below) goes full bleed: the stage fills the whole window from the top of the page,
// the opening's photos first, and the text runs down its right side over the photos. A photo arrives as soon as its
// text comes up into view from behind the map, low in the window (`BLEED_READING_LINE`), so its text is read over it
// all the way up.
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
  const BLEED_READING_LINE = 0.85;

  // In full bleed, the opening gives way to the first photo once its foot is this far up the window.
  const BLEED_OPENING_LINE = 0.6;

  // In full bleed, a photo's dot or chip brings its text up to here, clear of the map even where it stands open.
  const BLEED_GO_TO_LINE = 0.35;

  // Each scene keeps its photo on the stage for at least this much of the window's height of scrolling, measured
  // from the top of the scene's text to the top of the next scene's, so a short scene's photo isn't gone before
  // the reader has taken it in.
  const MIN_SCENE = 0.7;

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
  // In full bleed, the last photo holds the whole window for this much of the window's height of scrolling before it
  // makes room for the link to the next story.
  const LAST_LINGER = 0.6;

  const bleed = () => root.classList.contains('es-split-opening');
  const readingLine = () => bleed() ? BLEED_READING_LINE : READING_LINE;
  const goToLine = () => bleed() ? BLEED_GO_TO_LINE : READING_LINE;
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

  // In full bleed, the story's text ends with a line that leads on down the page: to the day's map and to the
  // comments (see `whenLoaded`, which drops either one the page doesn't have).
  const closing = document.createElement('p');
  closing.className = 'split-onward';
  closing.innerHTML = '<a href="#map">Map of the day&nbsp;↓</a><span aria-hidden="true"> · </span>' +
    '<a href="#comments">Comments&nbsp;↓</a>';
  content.appendChild(closing);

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

  let row = 2;  // The first row is the opening's (see below), when the page has one.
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

  // The links to the next and previous stories are fixed to the foot of the window, beside the map, from the last
  // photo on to the end of the page (see split.scss), so they take no row of their own.
  const bar = document.getElementById('split-next');
  const next = bar && bar.querySelector('.is-next');
  if (bar) story.appendChild(bar);
  track.style.gridRow = firstRow + ' / ' + row;

  scenes.forEach((s, i) => {
    s.frame.dataset.scene = i;
    stage.appendChild(s.frame);
  });

  // The caption of the photo on the stage (its place, usually), at the foot of the screen.
  const caption = document.createElement('p');
  caption.className = 'split-caption';
  caption.setAttribute('aria-hidden', 'true');
  stage.appendChild(caption);

  // A caption is the photo's title (when it has one), then its place, then its photographer's credit ("by …") when
  // the photo is someone else's, each after a middle dot. The title is set bold and the credit lighter.
  const CREDIT = /(?:^|\s*·\s*)(by\s+[^·]+)$/;
  const clean = t => t.trim().replace(/\s+/g, ' ');
  function setCaption(el) {
    caption.textContent = '';
    const titleEl = el && el.querySelector('.caption-title');
    const title = titleEl ? clean(titleEl.textContent) : '';
    let rest = el ? clean(el.textContent) : '';
    if (title && rest.startsWith(title)) rest = rest.slice(title.length).replace(/^\s*·\s*/, '');

    const m = CREDIT.exec(rest);
    const place = m ? rest.slice(0, m.index) : rest;
    const parts = [];
    if (title) parts.push(['split-caption-title', title]);
    if (place) parts.push([null, place]);
    if (m) parts.push(['split-caption-credit', m[1]]);

    parts.forEach(([cls, text], i) => {
      if (i) caption.append(' · ');
      if (!cls) return caption.append(text);
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = text;
      caption.append(span);
    });
    caption.classList.toggle('is-shown', parts.length > 0);
  }

  // ------------------------------------------------------------ the scene in view
  // Scene -1 is the opening's photos, which hold the stage until the opening has scrolled up past the reading line.
  let current = null;

  function show(k) {
    if (k === current) return;
    const prev = scenes[current];
    current = k;
    if (openingFrame) openingFrame.classList.toggle('is-current', k < 0);
    root.classList.toggle('es-split-at-opening', k < 0);

    const text = k >= 0 && scenes[k].media.querySelector(':scope > .caption');
    setCaption(text || null);

    scenes.forEach((s, i) => {
      s.frame.classList.toggle('is-current', i === k);
      s.media.classList.toggle('is-current', i === k);
      if (s.shade) s.shade.classList.toggle('is-current', i === k);
      dots[i].classList.toggle('is-current', i === k);

      // The text of the scenes already behind the reader fades back, as their chips do.
      s.els.forEach(el => el.classList.toggle('is-past', i < k));
    });

    // A video stops when the reader moves on from it, and starts when the reader arrives at it.
    if (prev && prev.videoId) pauseVideo(prev);
    if (AUTOPLAY && k >= 0 && scenes[k].videoId) playVideo(scenes[k]);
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
  function watchStage(box) {
    const inView = box.bottom > 0 && box.top < innerHeight;
    if (inView === stageWasInView) return;
    stageWasInView = inView;
    const s = scenes[current];
    if (!s || !s.videoId) return;
    if (!inView) pauseVideo(s);
    else if (AUTOPLAY) playVideo(s);
  }

  // Runs once per frame while the reader scrolls, so it reads what it needs from the layout before it writes
  // anything to it (a read after a write makes the browser lay the page out again), and takes what doesn't move
  // with the scroll from `geo` (see `measure`).
  function update() {
    if (!root.classList.contains('es-split')) return;
    if (!measured) measure();

    const box = stage.getBoundingClientRect();
    const headerHeight = readHeader();
    const barHeight = readMapBar();
    const clipEdge = readClipEdge();

    const storyTop = (hero ? geo.heroBottom : geo.storyTop) - scrollY;
    root.classList.toggle('es-split-engaged', storyTop < innerHeight * ENGAGED_LINE);

    // While the stage reaches up to the header, its edge runs on up behind the header to the top of the window.
    root.classList.toggle('es-split-pinned', box.top <= geo.stageTop + 1 && box.bottom > geo.stageTop);

    show(sceneAtReadingLine());
    showNext(box);
    watchStage(box);
    const mapChanged = watchMap(barHeight);
    watchHeader(headerHeight);
    clipText(clipEdge);
    followCaption();

    // The map's size, which the text's clip follows, was read before it changed; take it again next frame.
    if (mapChanged) onScroll();
  }

  // In full bleed, the caption lies in the photo's lower left corner, wherever its letter-boxing puts it. Over a
  // video, it rises just above the player's controls while they show, which it would otherwise cover, and settles
  // back as they fade away (`--split-caption-lift`, eased in split.scss).
  function placeCaption() {
    let left = '', bottom = '', lift = 0;
    const scene = bleed() && scenes[current];
    const photo = scene && scene.frame.querySelector('.split-photo, .video-wrapper');
    if (photo) {
      const p = shownBox(photo);
      const st = stage.getBoundingClientRect();
      left = (p.left - st.left) + 'px';
      bottom = (st.bottom - p.bottom) + 'px';
      lift = controlsHeight(photo);
    }
    caption.style.left = left;
    caption.style.bottom = bottom;
    caption.style.setProperty('--split-caption-lift', lift + 'px');
  }

  // The caption moves only when the photo does, not with the scroll: when the stage takes another photo, or the
  // photo's frame changes shape (making room for the next story's link, a video's map, the header), or the window
  // does. A frame eases into its new shape (`$settle` in split.scss), so the caption follows it there.
  const CAPTION_FOLLOW = 500;  // In ms; a little longer than `$settle`.
  let captionKey = '';
  let captionUntil = 0;
  let captionFollowing = false;

  function followCaption() {
    const s = scenes[current];

    const key = [current, root.classList.contains('es-split-last'), mapBar, headerSolid, !!(s && s.logged),
      innerWidth, innerHeight].join();

    if (key === captionKey) return;
    captionKey = key;
    placeCaption();
    captionUntil = performance.now() + CAPTION_FOLLOW;
    if (captionFollowing) return;
    captionFollowing = true;

    requestAnimationFrame(function step(now) {
      placeCaption();
      if (now < captionUntil) requestAnimationFrame(step);
      else captionFollowing = false;
    });
  }

  // The height of a video's controls while they show, else 0. Video.js shows them once the video has started,
  // and fades them out while it plays and the reader's pointer is away.
  function controlsHeight(wrapper) {
    const player = wrapper.querySelector('.video-js');
    const controls = player && player.querySelector('.vjs-control-bar');
    if (!controls) return 0;
    const cl = player.classList;
    const shown = cl.contains('vjs-has-started') && !cl.contains('vjs-controls-disabled') &&
      !(cl.contains('vjs-user-inactive') && cl.contains('vjs-playing'));
    return shown ? parseFloat(getComputedStyle(controls).height) || 0 : 0;
  }

  // A photo's letter-boxing is known only once it has loaded.
  stage.addEventListener('load', () => placeCaption(), true);

  // The caption follows the video player's controls as they show and fade.
  new MutationObserver(records => {
    if (records.some(r => r.target.classList.contains('video-js'))) placeCaption();
  }).observe(stage, { subtree: true, attributes: true, attributeFilter: ['class'] });

  // In full bleed, the text the reader is on (the paragraphs that go with the photo on the stage) sits on a soft,
  // dark ground of its own, as the caption does, which keeps it legible over any photo. Each scene's ground spans
  // its text and scrolls with it; only the current scene's shows.
  const SHADE_PAD_X = 20;  // As `$text-shade-pad` in split.scss, which leaves this much room beside the text.
  const SHADE_PAD_Y = 14;
  scenes.forEach(sc => {
    sc.text = sc.els.filter(el => !isMedia(el) && isText(el));
    if (!sc.text.length) return;
    sc.shade = document.createElement('div');
    sc.shade.className = 'split-text-shade';
    sc.shade.setAttribute('aria-hidden', 'true');
    story.insertBefore(sc.shade, content);
  });

  // In full bleed, the text keeps above the map's info line: each line fades out as it nears the info line's top
  // edge, rather than running on behind it.
  const CLIP_GAP = 24;   // Room between the text and the map.
  const CLIP_FADE = 48;  // How far the text takes to fade out above that.
  const textEls = rest.filter(el => !isMedia(el));

  // ------------------------------------------------------------ the layout, measured
  // Where things sit on the page (not in the window). The text doesn't move against the page as the reader scrolls,
  // so this is measured only when the layout changes (`remeasure`), and a frame of scrolling takes each one's place in
  // the window as its place on the page less `scrollY`. The shades are placed here too, since they only follow the
  // text.
  const geo = { stageTop: 0, storyTop: 0, heroBottom: 0, starts: [], clip: [] };
  let measured = false;

  function remeasure() {
    measured = false;
    onScroll();
  }

  function measure() {
    measured = true;
    const y = scrollY;
    const base = story.getBoundingClientRect();
    geo.stageTop = parseFloat(getComputedStyle(stage).top) || 0;
    geo.storyTop = base.top + y;
    geo.heroBottom = hero ? hero.getBoundingClientRect().bottom + y : 0;
    geo.starts = scenes.map(s => s.start.getBoundingClientRect().top + y);
    geo.clip = [];
    if (!bleed()) return;

    textEls.forEach(el => {
      const r = el.getBoundingClientRect();
      geo.clip.push({ el, top: r.top + y, bottom: r.bottom + y });
    });

    // Each scene's shade spans its text, measured for all of them before any is moved.
    const boxes = scenes.map(sc => {
      if (!sc.shade) return null;
      let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
      sc.text.forEach(el => {
        const r = el.getBoundingClientRect();
        if (!r.height) return;
        top = Math.min(top, r.top);
        bottom = Math.max(bottom, r.bottom);
        left = Math.min(left, r.left);
        right = Math.max(right, r.right);
      });

      if (top === Infinity) return null;

      return {
        top: top - base.top - SHADE_PAD_Y,
        left: left - base.left - SHADE_PAD_X,
        width: right - left + 2 * SHADE_PAD_X,
        height: bottom - top + 2 * SHADE_PAD_Y,
      };
    });

    scenes.forEach((sc, i) => {
      const b = boxes[i];
      if (!b) return;
      const st = sc.shade.style;
      st.top = b.top + 'px';
      st.left = b.left + 'px';
      st.width = b.width + 'px';
      st.height = b.height + 'px';
      geo.clip.push({ el: sc.shade, top: geo.storyTop + b.top, bottom: geo.storyTop + b.top + b.height });
    });
  }

  // Where the text's clip ends in the window (see `clipText`): above the map's info line, or above the whole map
  // where it stands open beside a video. Null for no clip.
  function readClipEdge() {
    if (!bleed() || !map) return null;
    const bar = root.classList.contains('es-split-tracked') ? map : map.querySelector('.es-track-bar');
    const m = bar && bar.getBoundingClientRect();
    if (!m || !m.height || m.top >= innerHeight) return null;
    return m.top - CLIP_GAP;
  }

  // Each element's mask is written only when it changes, and rounded to the pixel, so a frame of scrolling touches
  // only the few lines fading out above the map.
  let masks = new Map();

  function setMask(el, mask) {
    el.style.maskImage = el.style.webkitMaskImage = mask;
  }

  function clipText(edge) {
    const wanted = new Map();
    if (edge !== null && bleed()) {
      const y = scrollY;

      geo.clip.forEach(({ el, top, bottom }) => {
        top -= y;
        bottom -= y;
        if (bottom <= edge - CLIP_FADE || top >= innerHeight) return;
        const end = Math.round(edge - top);
        wanted.set(el, 'linear-gradient(to bottom, #000 ' + (end - CLIP_FADE) + 'px, transparent ' + end + 'px)');
      });
    }

    masks.forEach((_, el) => { if (!wanted.has(el)) setMask(el, ''); });
    wanted.forEach((mask, el) => { if (masks.get(el) !== mask) setMask(el, mask); });
    masks = wanted;
  }

  // The part of an element the reader sees: for a letter-boxed photo, the picture within its box.
  function shownBox(el) {
    const r = el.getBoundingClientRect();
    if (!el.matches('img') || !el.naturalWidth || !el.naturalHeight) return r;
    const scale = Math.min(r.width / el.naturalWidth, r.height / el.naturalHeight);
    const w = el.naturalWidth * scale;
    const h = el.naturalHeight * scale;
    const left = r.left + (r.width - w) / 2;
    const top = r.top + (r.height - h) / 2;
    return { left, top, right: left + w, bottom: top + h };
  }

  // In full bleed, the map shows only its info line (its progress along the track, and how the day was traveled)
  // until the reader points at it, and then opens above it (see split.scss). Its own collapse button gives way to
  // that, so the map stays open underneath, following along; if the reader has collapsed it elsewhere on the site,
  // it opens again here without forgetting that choice, which the theme remembers.
  const COLLAPSED_KEY = 'es-track-collapsed';
  let mapReadied = false;
  function readyMap() {
    if (mapReadied || !map || map.hidden || !root.classList.contains('es-split-opening')) return false;
    mapReadied = true;
    const button = map.querySelector('.es-track-collapse');
    if (!button || !map.classList.contains('is-collapsed')) return false;
    let chosen = null;
    try { chosen = localStorage.getItem(COLLAPSED_KEY); } catch (e) { /* Private mode. */ }
    button.click();
    try {
      if (chosen === null) localStorage.removeItem(COLLAPSED_KEY);
      else localStorage.setItem(COLLAPSED_KEY, chosen);
    } catch (e) { /* Private mode. */ }
    return true;
  }

  // In full bleed, two things tell the reader that there is a map to open: a button on the info line, and the map
  // opening by itself for a moment as the first story of a visit begins.
  //
  // A click on the button, as anywhere on the corner map, opens the theme's large map.
  let mapButton = null;
  function addMapButton() {
    const caption = !mapButton && map && map.querySelector('.es-track-caption');
    if (!caption) return;
    mapButton = document.createElement('button');
    mapButton.type = 'button';
    mapButton.className = 'split-map-hint';
    mapButton.setAttribute('aria-label', 'Open the map');
    mapButton.innerHTML = 'Map<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
    caption.append(mapButton);
  }

  const PEEKED_KEY = 'split-map-peeked';
  const PEEK_TIME = 3000;  // In ms.
  let peeked = false;
  try { peeked = !!sessionStorage.getItem(PEEKED_KEY); } catch (e) { /* Private mode. */ }

  function peekMap() {
    if (peeked || reduceMotion.matches || !bleed() || current < 0) return;
    if (!map || map.hidden || !map.matches('.is-corner') || !map.querySelector('canvas')) return;
    peeked = true;
    try { sessionStorage.setItem(PEEKED_KEY, '1'); } catch (e) { /* Private mode. */ }
    root.classList.add('es-split-map-peek');
    setTimeout(() => root.classList.remove('es-split-map-peek'), PEEK_TIME);
  }

  let map = null;  // The theme's map widget, once it has been set up.
  // In full bleed, a photo or video tucks under only the site header's fading foot, not its solid top: the
  // stylesheet keeps it below `--split-header-solid`, the header's height but for that foot.
  const HEADER_FADE = 0.3;  // The share of the header's height its background takes to fade out.
  let headerSolid = -1;
  function readHeader() {
    const header = document.getElementById('header');
    return header ? Math.round(header.getBoundingClientRect().height * (1 - HEADER_FADE)) : 0;
  }

  function watchHeader(height) {
    if (height === headerSolid) return;
    headerSolid = height;
    root.style.setProperty('--split-header-solid', height + 'px');
  }

  // A video stops short of the map's info line, which would otherwise cover the right end of its controls; the
  // stylesheet reads the line's height from `--split-map-bar`.
  // In full bleed, a video with a log of its own (a flight's, say: one sample per second of the video) has the map
  // open beside it, following along as it plays. The theme's map reads the log from the day's track file; the
  // script reads the same file (which the browser has kept) for which videos have one, and gives those videos the
  // window's left side, beside the map and the text (see split.scss).
  function findLoggedVideos() {
    const cfgEl = document.getElementById('es-track-config');
    let cfg = null;
    try { cfg = cfgEl && JSON.parse(cfgEl.textContent); } catch (e) { return; }
    if (!cfg || !cfg.trackUrl || !scenes.some(sc => sc.videoId)) return;

    const load = url => fetch(url, { credentials: 'omit' }).then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });

    load(cfg.trackUrl)
      .catch(err => {
        if (!cfg.trackFallback || !(err instanceof TypeError)) throw err;
        return load(cfg.trackFallback);
      })
      .then(track => {
        const ids = new Set((track.clips || []).map(c => c.id));
        scenes.forEach(sc => {
          sc.logged = !!sc.videoId && ids.has(sc.videoId);
          sc.frame.classList.toggle('is-logged', sc.logged);
        });
        onScroll();
      })
      .catch(() => { /* The map has its own word for a track that won't load. */ });
  }

  let mapBar = -1;
  function readMapBar() {
    map = map || document.querySelector('.es-track-widget.is-corner');
    const bar = map && !map.hidden && map.querySelector('.es-track-bar');
    return bar ? Math.round(bar.getBoundingClientRect().height) : 0;
  }

  // Whether the map has changed its size or shape since it was read this frame.
  function watchMap(barHeight) {
    const opened = readyMap();
    addMapButton();
    peekMap();
    const tracked = bleed() && current >= 0 && !!scenes[current].logged;
    const changed = opened || tracked !== root.classList.contains('es-split-tracked');
    root.classList.toggle('es-split-tracked', tracked);
    const height = current >= 0 ? barHeight : 0;
    if (height !== mapBar) {
      mapBar = height;
      root.style.setProperty('--split-map-bar', height + 'px');
    }

    return changed;
  }

  // The scene whose text has reached the reading line: the last one to start above it. Until the opening has
  // scrolled up past it, the opening holds the stage.
  function sceneAtReadingLine() {
    if (!measured) measure();
    const y = scrollY + innerHeight * readingLine();
    if (hero && geo.heroBottom - scrollY > innerHeight * BLEED_OPENING_LINE) return -1;
    let k = 0;
    for (let i = 1; i < scenes.length; i++) {
      if (geo.starts[i] > y) break;
      k = i;
    }
    return k;
  }

  // The link to the next story comes up as the last photo arrives; in full bleed, once that photo has had the whole
  // window for a while. The link to the previous story joins it once that photo starts to scroll away.
  function showNext(box) {
    const last = scenes.length - 1;
    let on = !!next && current === last;
    if (on && root.classList.contains('es-split-opening')) {
      const y = innerHeight * (readingLine() - LAST_LINGER);
      on = geo.starts[last] - scrollY <= y;
    }
    root.classList.toggle('es-split-last', on);
    root.classList.toggle('es-split-past', current === last && box.bottom < innerHeight - 4);
  }

  // The track map follows the stage's photo rather than its own guess from the column, which moves on a little
  // sooner, halfway between one chip and the next.
  // At the opening there is none, and the map shows the whole day.
  window.esTrackMapCurrentPhoto = () => {
    if (!root.classList.contains('es-split')) return null;
    const k = sceneAtReadingLine();
    return k < 0 ? 'start' : scenes[k].media;  // At the opening, the whole day.
  };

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
  // A page with a photo opens on its photos, in turn, filling the first window under the site's header: its
  // cover first, then the photos in the story's order (videos stay in the story). The title, its breadcrumbs, and
  // its date move over them; a labelled chevron leads on into the story. This mirrors the sections' opening
  // (static/photo-section.js).
  //
  // The opening's photos are the stage's first scene, and its text the story's first row, so the stage holds the
  // whole window from the top of the page. As the opening's text scrolls up past the reading line, its photos
  // cross-fade into the story's first.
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
  const hero = shots.length && parts.length ? document.createElement('div') : null;
  let heroText = null;
  let openingFrame = null;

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
      const top = hero.getBoundingClientRect().bottom + scrollY;
      scrollTo({ top, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });

    hero.append(heroText, onward);
    hero.style.gridRow = 1;
    story.prepend(hero);
    track.style.gridRow = '1 / ' + row;

    openingFrame = makeFrame('opening');
    openingFrame.appendChild(photos);
    stage.insertBefore(openingFrame, stage.firstChild);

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
  // a photo of its own. The page's other notes (when it was added to the site) move after the story, where the
  // split view leaves them out (see split.scss). Outside the split layout, all of it goes back where the regular
  // page has it.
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
      remeasure();
    }, 150);
  }

  function apply() {
    const on = wide.matches;
    root.classList.toggle('es-split', on);
    if (!on) root.classList.remove('es-split-pinned');
    if (!on) {
      root.classList.remove('es-split-engaged', 'es-split-last', 'es-split-past', 'es-split-at-opening', 'es-split-tracked', 'es-split-leaving',
        'es-split-map-peek');
      root.style.removeProperty('--split-map-bar');
      root.style.removeProperty('--split-header-solid');
      mapBar = headerSolid = -1;
    }
    root.classList.toggle('es-split-opening', on && !!hero);
    placeTitle(on);
    placeVideos(on);
    pace();
    measured = false;
    clipText(null);
    if (on) {
      current = null;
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

  // In full bleed, a dot for each photo or video down the window's left edge, as on the sections' pages, the
  // current one lit: where the reader is, and a way to any photo. Each names its photo's place on hover.
  const rail = document.createElement('nav');
  rail.className = 'split-rail';
  rail.setAttribute('aria-label', 'Photos on this page');
  const dots = scenes.map((sc, i) => {
    const caption = sc.media.querySelector(':scope > .caption');
    const place = caption ? caption.textContent.trim().replace(/\s+/g, ' ').replace(CREDIT, '') : '';
    const label = place || (sc.videoId ? 'Video ' : 'Photo ') + (i + 1);
    const a = document.createElement('a');
    a.href = '#';
    a.title = label;
    a.setAttribute('aria-label', label);
    a.addEventListener('click', e => {
      e.preventDefault();
      const top = sc.start.getBoundingClientRect().top + scrollY - innerHeight * goToLine() + 2;
      scrollTo({ top, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });
    rail.append(a);
    return a;
  });
  if (scenes.length > 1) document.body.append(rail);  // A lone dot would say nothing.

  // A chip brings its photo back to the stage, its text well up in the window.
  scenes.forEach(s => {
    s.media.addEventListener('click', e => {
      if (!root.classList.contains('es-split')) return;
      if (e.target.closest('a, button, video, .video-js')) return;
      const top = s.media.getBoundingClientRect().top + scrollY - innerHeight * goToLine() + 2;
      scrollTo({ top, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });
  });

  apply();

  // The story is over once the page's own map (below the story) comes into view, and the corner map moves into
  // it; the photos' dots go with it. The theme watches for that as this does.
  function watchStoryEnd() {
    const slot = document.getElementById('map');
    if (!slot) return;
    new IntersectionObserver(es => {
      root.classList.toggle('es-split-leaving', es[0].isIntersecting && root.classList.contains('es-split'));
    }, { threshold: 0 }).observe(slot);
  }

  // The map's settings, and its place on the page, come later in the page than this script.
  function whenLoaded() {
    findLoggedVideos();
    watchStoryEnd();
    linkOnward();
  }

  // The closing line's links, to the day's map and to the comments, if the page has them.
  function linkOnward() {
    const comments = document.querySelector('.comments');
    if (comments && !comments.id) comments.id = 'comments';
    closing.querySelectorAll('a').forEach(a => {
      if (!document.getElementById(a.hash.slice(1))) a.remove();
    });
    const kept = closing.querySelectorAll('a').length;
    if (kept < 2) closing.querySelector('span').remove();
    if (!kept) closing.remove();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', whenLoaded, { once: true });
  else whenLoaded();

  wide.addEventListener('change', apply);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => {
    remeasure();
    repace();
    if (root.classList.contains('es-split')) placeTitle(true);
  });

  // The text moves against the page only when the layout changes: as its photos, fonts, and videos load, as the
  // script makes room for a short scene, or as the window changes size.
  if ('ResizeObserver' in window) {
    const watch = new ResizeObserver(remeasure);
    watch.observe(page);
    watch.observe(content);
  }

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
