(() => {
  'use strict';

  const svgNamespace = 'http://www.w3.org/2000/svg';

  function node(tag, className, content) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content !== undefined) element.textContent = content;
    return element;
  }

  function icon(name) {
    const svg = document.createElementNS(svgNamespace, 'svg');
    const use = document.createElementNS(svgNamespace, 'use');
    svg.classList.add('icon');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  }

  function button(text, className, action, iconName) {
    const control = node('button', className);
    control.type = 'button';
    if (action) control.dataset.action = action;
    if (iconName) control.append(icon(iconName));
    if (text) control.append(document.createTextNode(text));
    return control;
  }

  function label(control, name) {
    control.setAttribute('aria-label', name);
    control.title = name;
  }

  const mediaCache = new Map();
  const audioPositions = new Map();
  const thumbnailRecords = new WeakMap();
  const previewUrls = new WeakMap();
  let observedMedia = new Set();
  let currentAudio;
  let playRequest;
  // Limit simultaneous decoder starts when opening a large folder or scrolling quickly.
  const pendingFrames = new Set();
  const loadingFrames = new Map();
  const maxFrameLoads = 4;

  function loadThumbnail(target, item) {
    const source = mediaSource(item);
    source.thumbnail = target;
    target.src = sourceUrl(source);
  }

  function frameReady(event) {
    if (event.target.readyState >= 2) {
      cancelFrame(event.target);
      pumpFrames();
    }
  }

  function cancelFrame(video) {
    pendingFrames.delete(video);
    if (!loadingFrames.has(video)) return;
    clearTimeout(loadingFrames.get(video));
    loadingFrames.delete(video);
    video.removeEventListener('loadeddata', frameReady);
  }

  function pumpFrames() {
    for (const video of pendingFrames) {
      if (loadingFrames.size >= maxFrameLoads) break;
      pendingFrames.delete(video);
      if (!video.isConnected || video.closest('[hidden]')) continue;
      // Some codecs only deliver metadata. Do not let those files hold up the queue.
      loadingFrames.set(video, setTimeout(() => {
        cancelFrame(video);
        pumpFrames();
      }, 2400));
      video.addEventListener('loadeddata', frameReady);
      loadThumbnail(video, thumbnailRecords.get(video));
    }
  }

  const observer = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!target.isConnected) continue;
      const thumbnail = thumbnailRecords.get(target);
      if (thumbnail) {
        if (!isIntersecting) unloadThumbnail(target, thumbnail);
        else if (!target.hasAttribute('src')) {
          if (thumbnail.kind === 'video') pendingFrames.add(target);
          else loadThumbnail(target, thumbnail);
        }
      } else {
        const source = mediaCache.get(target.dataset.id);
        if (source?.row !== target) continue;
        source.nearViewport = isIntersecting;
        if (!isIntersecting && source !== currentAudio) unloadAudio(source);
        else if (isIntersecting && source.duration === undefined) loadAudio(source);
      }
    }
    pumpFrames();
  }, { rootMargin: '160px' });

  function mediaSource(item) {
    let source = mediaCache.get(item.id);
    if (!source) {
      source = { id: item.id, key: item.fileKey, blob: item.blob };
      mediaCache.set(item.id, source);
    }
    return source;
  }

  function sourceUrl(source) {
    return source.url ??= URL.createObjectURL(source.blob);
  }

  function revokeSourceUrl(source) {
    if (!source.url) return;
    URL.revokeObjectURL(source.url);
    source.url = undefined;
  }

  function pruneMedia(records) {
    for (const [id, source] of mediaCache) {
      const item = records.get(id);
      if (item?.deletedAt === null && item.fileKey === source.key) continue;
      releaseSource(source);
    }
    for (const [id, playback] of audioPositions) {
      const item = records.get(id);
      if (item?.fileKey !== playback.key || item?.deletedAt !== null) audioPositions.delete(id);
    }
  }

  function releaseSource(source) {
    if (source === currentAudio) stopPlayback();
    unloadAudio(source);
    if (source.thumbnail) releaseMediaElement(source.thumbnail);
    revokeSourceUrl(source);
    mediaCache.delete(source.id);
  }

  function releaseMediaElement(element) {
    if (!element.hasAttribute('src')) return;
    if (element instanceof HTMLImageElement) {
      element.removeAttribute('src');
      return;
    }
    element.pause();
    element.removeAttribute('src');
    element.load();
  }

  function unloadThumbnail(element, item) {
    if (item.kind === 'video') cancelFrame(element);
    const source = mediaCache.get(item.id);
    if (source?.thumbnail === element) releaseSource(source);
    else releaseMediaElement(element);
  }

  function previewSource(element, item) {
    const url = URL.createObjectURL(item.blob);
    previewUrls.set(element, url);
    return url;
  }

  function releasePreview(container) {
    const content = container.firstElementChild;
    const url = previewUrls.get(content);
    if (!url) return;
    const video = content.querySelector('video');
    if (video) releaseMediaElement(video);
    URL.revokeObjectURL(url);
    previewUrls.delete(content);
  }

  function imagePreview(item, className, thumbnail = false) {
    const image = node('img', className);
    image.alt = item.name;
    image.draggable = false;
    image.decoding = 'async';
    if (thumbnail) thumbnailRecords.set(image, item);
    else image.src = previewSource(image, item);
    return image;
  }

  function videoElement(className) {
    const video = node('video', className);
    video.preload = 'metadata';
    video.playsInline = true;
    video.draggable = false;
    return video;
  }

  function videoPreview(item) {
    const content = node('div', 'video-preview');
    const url = previewSource(content, item);
    const video = videoElement('preview-video');
    video.controls = true;
    video.setAttribute('aria-label', `Video ${item.name}`);
    const originalView = button('Xem nguyên khung', 'button secondary');
    originalView.hidden = true;
    originalView.addEventListener('click', () => {
      const showOriginal = content.classList.toggle('is-original');
      originalView.textContent = showOriginal ? 'Về khung 9:16' : 'Xem nguyên khung';
    });
    video.addEventListener('loadedmetadata', () => {
      const { videoWidth, videoHeight } = video;
      if (!videoWidth || !videoHeight) return;
      const ratio = videoWidth / videoHeight;
      content.style.setProperty('--original-ratio', String(ratio));
      content.style.setProperty('--original-width', `${videoWidth}px`);
      const matchesPortrait = Math.abs(ratio - 9 / 16) < 0.001;
      if (matchesPortrait) content.style.setProperty('--portrait-width', `${videoWidth}px`);
      originalView.hidden = matchesPortrait;
    });
    video.addEventListener('error', () => {
      if (!video.hasAttribute('src')) return;
      originalView.hidden = true;
      content.classList.remove('is-original');
      video.replaceWith(emptyState('Trình duyệt không phát được video này.', 'Bạn có thể tải tệp gốc để mở bằng trình phát khác.', 'warning'));
    });
    const footer = node('div', 'video-preview-actions');
    const download = node('a', 'button secondary');
    download.href = url;
    download.download = item.originalName;
    download.append(icon('download'), document.createTextNode('Tải video gốc'));
    footer.append(originalView, download);
    content.append(video, footer);
    video.src = url;
    return content;
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds)) return '—';
    const whole = Math.floor(seconds);
    const minutes = Math.floor(whole / 60);
    return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
  }

  const sizeNumber = new Intl.NumberFormat('vi', { maximumFractionDigits: 1 });
  function formatSize(bytes) {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let unit = 0;
    while (bytes >= 1024 && unit < units.length - 1) {
      bytes /= 1024;
      unit++;
    }
    return `${sizeNumber.format(bytes)} ${units[unit]}`;
  }

  function updateAudio(source) {
    const { row, audio, failed } = source;
    if (!row?.isConnected) return;
    const isPlaying = source === currentAudio && !!audio && !audio.paused && !audio.ended && !failed;
    const play = row.querySelector('.play-button');
    row.classList.toggle('is-playing', isPlaying);
    const playLabel = `${isPlaying ? 'Tạm dừng' : 'Phát'} ${source.name}`;
    if (play.getAttribute('aria-label') !== playLabel) {
      play.replaceChildren(icon(isPlaying ? 'pause' : 'play'));
      label(play, playLabel);
    }
    play.disabled = !!failed;
    const error = row.querySelector('.sound-error');
    error.hidden = !failed;
    const duration = row.querySelector('.duration');
    const time = formatDuration(source.duration ?? audio?.duration);
    if (duration.textContent !== time) duration.textContent = time;
  }

  function loadAudio(source) {
    if (source.audio || source.failed) return;
    const audio = new Audio();
    audio.preload = 'metadata';
    source.audio = audio;
    for (const event of ['loadedmetadata', 'durationchange', 'play', 'pause', 'ended', 'error']) {
      audio.addEventListener(event, () => {
        if (source.audio !== audio) return;
        if (Number.isFinite(audio.duration)) source.duration = audio.duration;
        if (event === 'error') source.failed = true;
        if ((event === 'ended' || event === 'error') && source === currentAudio) {
          currentAudio = undefined;
          playRequest = undefined;
        }
        if ((event === 'ended' || event === 'error') && !source.nearViewport) unloadAudio(source);
        updateAudio(source);
      });
    }
    audio.src = sourceUrl(source);
    const saved = audioPositions.get(source.id);
    if (saved?.key === source.key) audio.currentTime = saved.position;
  }

  function unloadAudio(source) {
    const audio = source.audio;
    if (!audio) return;
    if (!audio.ended && !source.failed && audio.currentTime > 0) {
      audioPositions.set(source.id, { key: source.key, position: audio.currentTime });
    } else {
      audioPositions.delete(source.id);
    }
    source.audio = undefined;
    releaseMediaElement(audio);
    revokeSourceUrl(source);
  }

  function stopPlayback() {
    const previous = currentAudio;
    currentAudio = undefined;
    playRequest = undefined;
    previous?.audio?.pause();
    if (previous) {
      if (!previous.nearViewport) unloadAudio(previous);
      updateAudio(previous);
    }
  }

  async function toggleAudio(id) {
    const source = mediaCache.get(id);
    if (!source || source.failed) return;
    if (source === currentAudio && !source.audio.paused) {
      stopPlayback();
      return;
    }
    stopPlayback();
    loadAudio(source);
    currentAudio = source;
    const audio = source.audio;
    const attempt = {};
    playRequest = attempt;
    try {
      await audio.play();
    } catch (error) {
      if (playRequest !== attempt) return;
      currentAudio = undefined;
      if (error.name === 'NotAllowedError') throw new Error('Trình duyệt đã chặn phát. Hãy bấm Phát để thử lại.');
      if (error.name !== 'AbortError') source.failed = true;
    } finally {
      if (playRequest === attempt) playRequest = undefined;
      updateAudio(source);
    }
  }

  function emptyState(title, detail, symbol = 'folder') {
    const display = node('div', 'empty');
    const text = node('div');
    text.append(node('strong', '', title));
    if (detail) text.append(node('p', '', detail));
    display.append(icon(symbol), text);
    return display;
  }

  function itemActions(item) {
    const star = button('', 'icon-button star-button', 'star', 'star');
    label(star, `${item.starred ? 'Bỏ sao' : 'Gắn sao'} ${item.name}`);
    star.setAttribute('aria-pressed', String(item.starred));
    const menu = button('', 'icon-button menu-trigger', 'menu', 'more');
    label(menu, `Thao tác với ${item.name}`);
    menu.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-controls', 'action-menu');
    return [star, menu];
  }

  function imageThumbnail(item) {
    const preview = button('', 'thumbnail', 'preview');
    label(preview, `Xem ảnh ${item.name}`);
    const image = imagePreview(item, '', true);
    image.addEventListener('error', () => {
      if (!image.hasAttribute('src')) return;
      detachThumbnail(image);
      preview.replaceChildren(icon('image'));
    });
    preview.append(image);
    return preview;
  }

  function detachThumbnail(element) {
    observer.unobserve(element);
    observedMedia.delete(element);
    unloadThumbnail(element, thumbnailRecords.get(element));
    pumpFrames();
  }

  function videoThumbnail(item) {
    const preview = button('', 'thumbnail video-thumbnail', 'video-preview');
    label(preview, `Xem video ${item.name}`);
    const video = videoElement('video-frame');
    video.muted = true;
    thumbnailRecords.set(video, item);
    video.setAttribute('aria-hidden', 'true');
    const play = node('span', 'video-play');
    play.append(icon('play'));
    const duration = node('span', 'video-duration');
    duration.hidden = true;
    video.addEventListener('loadedmetadata', () => {
      if (!Number.isFinite(video.duration)) return;
      duration.textContent = formatDuration(video.duration);
      duration.hidden = false;
    });
    video.addEventListener('error', () => {
      if (!video.hasAttribute('src')) return;
      detachThumbnail(video);
      video.remove();
      duration.textContent = 'Không phát được';
      duration.hidden = false;
    });
    preview.append(video, play, duration);
    return preview;
  }

  function visualCard(item, row) {
    const preview = item.kind === 'image' ? imageThumbnail(item) : videoThumbnail(item);
    const name = node('div', 'media-name card-name', item.name);
    name.title = item.name;
    const actions = node('div', 'card-actions');
    actions.append(...itemActions(item));
    row.append(preview, name, node('span', 'file-size', formatSize(item.blob.size)), actions);
  }

  function soundRow(item, row) {
    const play = button('', 'icon-button play-button', 'play', 'play');
    label(play, `Phát ${item.name}`);
    const name = node('div', 'media-name', item.name);
    name.title = item.name;
    const nameCell = node('div', 'sound-name');
    const error = node('span', 'sound-error', 'Trình duyệt không phát được tệp này.');
    error.hidden = true;
    nameCell.append(name, error);
    const duration = node('span', 'duration', '—');
    duration.title = 'Thời lượng';
    row.append(play, nameCell, duration, node('span', 'file-size', formatSize(item.blob.size)), ...itemActions(item));
    const source = mediaSource(item);
    source.row = row;
    source.name = item.name;
  }

  const gridClasses = { image: 'image-grid', audio: 'audio-list', video: 'video-grid' };
  const cardClasses = { image: 'image-card', audio: 'sound-row', video: 'video-card' };
  const cardRecords = new WeakMap();
  const renderedGroups = new WeakMap();

  function renameCard(row, card, item) {
    card.name = item.name;
    card.key = undefined;
    const name = row.querySelector('.media-name');
    name.textContent = name.title = item.name;
    label(row.querySelector('.star-button'), `${item.starred ? 'Bỏ sao' : 'Gắn sao'} ${item.name}`);
    label(row.querySelector('.menu-trigger'), `Thao tác với ${item.name}`);
    if (item.kind === 'audio') {
      const source = mediaCache.get(item.id);
      source.name = item.name;
      updateAudio(source);
    } else {
      const preview = row.querySelector('.thumbnail');
      label(preview, `Xem ${item.kind === 'image' ? 'ảnh' : 'video'} ${item.name}`);
      const image = preview.querySelector('img');
      if (image) image.alt = item.name;
    }
  }

  function renderMediaGroup(container, items, kind) {
    const rendered = renderedGroups.get(container);
    renderedGroups.set(container, { kind, items });
    const current = container.firstElementChild;
    // Renaming or syncing an unchanged sequence doesn't require reobserving the grid.
    if (rendered?.kind === kind && rendered.items.length === items.length && items.every((item, index) => {
      const old = rendered.items[index];
      return item === old || (item.id === old.id && item.fileKey === old.fileKey);
    })) {
      items.forEach((item, index) => {
        if (item.name === rendered.items[index].name) return;
        const row = current.children[index];
        renameCard(row, cardRecords.get(row), item);
      });
      return false;
    }
    if (!items.length) {
      container.replaceChildren();
      return true;
    }

    const gridClass = gridClasses[kind];
    const list = current?.classList.contains(gridClass) ? current : node('ol', gridClass);
    const previous = new Map(Array.from(list.children, (row) => [row.dataset.id, row]));
    const rows = items.map((item) => {
      let row = previous.get(item.id);
      const old = cardRecords.get(row);
      if (old && old.fileKey === item.fileKey && old.starred === item.starred) {
        if (old.name !== item.name) renameCard(row, old, item);
        previous.delete(item.id);
      } else {
        row = node('li', cardClasses[kind]);
        row.dataset.id = item.id;
        cardRecords.set(row, { fileKey: item.fileKey, name: item.name, starred: item.starred });
        if (kind === 'audio') soundRow(item, row);
        else visualCard(item, row);
      }
      const draggable = items.length > 1;
      if (row.draggable !== draggable) {
        row.draggable = draggable;
        if (draggable) row.dataset.draggable = 'true';
        else delete row.dataset.draggable;
      }
      return row;
    });

    // Keep existing players and thumbnails attached when other items change.
    for (const obsolete of previous.values()) obsolete.remove();
    let cursor = list.firstElementChild;
    for (const row of rows) {
      if (row === cursor) cursor = cursor.nextElementSibling;
      else list.insertBefore(row, cursor);
    }
    if (list !== current) container.replaceChildren(list);
    return true;
  }

  // Keep player elements and the original order intact while narrowing the current folder.
  function searchKey(text) {
    return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
  }

  function filterMediaGroup(container, query) {
    let visible = 0;
    for (const row of container.firstElementChild?.children ?? []) {
      const card = cardRecords.get(row);
      if (query) card.key ??= searchKey(card.name);
      const hidden = !!query && !card.key.includes(query);
      if (hidden && row === currentAudio?.row) stopPlayback();
      if (row.hidden !== hidden) row.hidden = hidden;
      if (!hidden) visible++;
    }
    return visible;
  }

  function observeMedia() {
    if (currentAudio && !currentAudio.row?.isConnected) stopPlayback();
    const visibleIds = new Set();
    const next = new Set();
    for (const row of document.querySelectorAll('#library-content [data-id]')) {
      visibleIds.add(row.dataset.id);
      if (row.classList.contains('sound-row')) {
        next.add(row);
        const source = mediaCache.get(row.dataset.id);
        if (!observedMedia.has(row)) updateAudio(source);
      } else {
        const thumbnail = row.querySelector('.video-frame, .thumbnail img');
        if (thumbnail) next.add(thumbnail);
      }
    }
    for (const element of observedMedia) {
      if (next.has(element)) continue;
      observer.unobserve(element);
      const item = thumbnailRecords.get(element);
      if (item) unloadThumbnail(element, item);
    }
    for (const element of next) {
      if (!observedMedia.has(element)) observer.observe(element);
    }
    observedMedia = next;
    pumpFrames();
    for (const source of mediaCache.values()) {
      if (!visibleIds.has(source.id)) releaseSource(source);
    }
  }

  globalThis.KhoMedia.view = {
    node, icon, button, pruneMedia, imagePreview, videoPreview, releasePreview,
    stopPlayback, toggleAudio, emptyState, renderMediaGroup, observeMedia, formatSize, searchKey, filterMediaGroup,
  };
})();
