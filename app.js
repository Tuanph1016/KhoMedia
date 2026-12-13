(() => {
  'use strict';

  const {
    addFiles, availableExtensions, createFolder, fileType, folderOf, libraryChannel, moveItem,
    moveRelative, moveToFolder, openLibrary, purgeTrash, removeFolder, renameFolder, renameItem, requireFolder,
    restoreBatch, restoreItem, restoreTrash, toggleStar, transact, trashScope, trashItem,
  } = globalThis.KhoMedia.library;
  const { createBackup, readBackup } = globalThis.KhoMedia.backup;
  const {
    button, emptyState, filterMediaGroup, formatSize, icon, imagePreview, node, observeMedia, pruneMedia,
    releasePreview, renderMediaGroup, searchKey, stopPlayback, toggleAudio, videoPreview,
  } = globalThis.KhoMedia.view;

  const descriptions = {
    image: {
      title: 'Meme Img', icon: 'image', unit: 'ảnh', regular: 'Ảnh thường', formats: 'JPG, PNG, WEBP, GIF',
    },
    audio: {
      title: 'Sound Effect', icon: 'sound', unit: 'âm thanh', regular: 'Âm thanh thường', formats: 'MP3, WAV, OGG, M4A',
    },
    video: {
      title: 'Video mẫu', icon: 'video', unit: 'video', regular: 'Video thường', formats: 'MP4, WEBM, MOV, M4V, MKV',
    },
  };

  const $ = (id) => document.getElementById(id);
  const workspace = $('workspace');
  const search = $('search');
  const clearSearch = $('clear-search');
  const layoutButtons = document.querySelectorAll('[data-layout]');
  const mediaControl = $('open-media-picker');
  const desktop = location.origin === 'https://kho-media.invalid';
  if (desktop) {
    document.querySelector('.storage-label').textContent = 'Lưu trên máy này';
    $('import-backup').title = 'Nhập bản sao lưu ZIP từ Chrome hoặc Kho Media';
  }
  const mediaInput = $('media-input');
  const folderControl = $('open-folder-picker');
  const folderInput = $('media-folder-input');
  const folderList = $('folder-list');
  const createFolderControl = $('create-folder');
  const backupInput = $('backup-input');
  const dropzone = $('dropzone');
  const menu = $('action-menu');
  const taskDialog = $('task-dialog');
  const taskBody = $('task-body');
  const trashDialog = $('trash-dialog');
  const trashAllControl = $('trash-all');
  const restoreTrashControl = $('restore-trash-all');
  const purgeTrashControl = $('purge-trash-all');
  const trashFeedback = $('trash-feedback');
  const trashList = $('trash-list');
  const trashFilters = Array.from(trashDialog.querySelectorAll('[data-filter]'));
  const navButtons = Array.from(document.querySelectorAll('.nav-button[data-kind]'));
  const globalControls = [$('open-trash'), $('export-backup'), $('import-backup'), mediaControl, folderControl, createFolderControl];
  const folderCollator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
  const rootLabel = 'Ngoài thư mục';
  const kinds = Object.keys(descriptions);
  const selectedFolder = Object.fromEntries(kinds.map((type) => [type, null]));
  const layouts = Object.fromEntries(kinds.map((type) => [type, 'grid']));
  const emptyScope = { total: 0, starred: [], regular: [], sorted: true };
  const dismissNotices = new WeakMap();
  const dateFormat = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short' });

  let db;
  let channel;
  let state = { records: new Map(), folders: new Map(), revision: null };
  let viewIndex = indexRecords(state.records);
  let kind = 'image';
  let renderedKind;
  let renderedFolders;
  let pickerTarget;
  let trashKind = 'all';
  let ready = false;
  let busy = false;
  let refreshPending = false;
  let refreshing = false;
  let saveStatus;
  let menuAnchor;
  let menuAction;
  let menuFrame = 0;
  let drag;
  let query = '';

  function setStatus(text, state = 'idle') {
    saveStatus = { text, state };
    $('save-status').dataset.state = state;
    $('save-status').textContent = text;
  }

  function updateControls() {
    globalControls.forEach((control) => { control.disabled = !ready || busy; });
    const scope = currentScope();
    search.disabled = !ready;
    trashAllControl.disabled = !ready || busy || !!query || !scopeView(scope.kind, scope.folderId).total;
    trashAllControl.title = query ? 'Xóa từ khóa tìm kiếm trước khi xóa tất cả'
      : `Xóa tất cả ${descriptions[scope.kind].unit} ở “${folderLabel(scope.folderId)}”`;
    if (trashDialog.open) updateTrashControls();
    workspace.setAttribute('aria-busy', String(!ready || busy));
  }

  function notify(message, { error = false, undo } = {}) {
    const notice = $('notice-template').content.firstElementChild.cloneNode(true);
    const output = notice.querySelector('.notice-text');
    const actions = notice.querySelector('.notice-actions');
    if (error) {
      notice.classList.add('is-error');
      output.setAttribute('role', 'alert');
    }
    let timer;
    let dismissed = false;
    const dismiss = () => {
      dismissed = true;
      clearTimeout(timer);
      notice.remove();
    };
    dismissNotices.set(notice, dismiss);
    if (undo) {
      const control = button('Hoàn tác', 'button');
      control.addEventListener('click', async () => {
        if (!busy && await undo()) dismiss();
      });
      actions.append(control);
    }
    const close = button('', 'icon-button', '', 'close');
    close.setAttribute('aria-label', 'Đóng thông báo');
    close.addEventListener('click', dismiss);
    actions.append(close);
    const notices = $('notices');
    for (const previous of notices.querySelectorAll('.notice.is-brief')) dismissNotices.get(previous)?.();
    if (!error && !undo) notice.classList.add('is-brief');
    if (notices.childElementCount >= 2) dismissNotices.get(notices.firstElementChild)?.();
    notices.append(notice);
    output.textContent = message;
    timer = setTimeout(dismiss, error ? 11000 : undo ? 8500 : 3200);
    notice.addEventListener('focusin', () => clearTimeout(timer));
    notice.addEventListener('focusout', (event) => {
      if (!dismissed && !notice.contains(event.relatedTarget)) timer = setTimeout(dismiss, 7500);
    });
  }

  function errorMessage(error, fallback) {
    if (error?.name === 'QuotaExceededError') return desktop
      ? 'Kho Media đã hết dung lượng. Dữ liệu đã lưu trước đó vẫn còn.'
      : 'Trình duyệt đã hết dung lượng. Dữ liệu đã lưu trước đó vẫn còn.';
    if (error instanceof DOMException) return fallback;
    return error?.message || fallback;
  }

  function reportOperation(message) {
    if (trashDialog.open) {
      showTrashFeedback(message, true);
    } else {
      notify(message, { error: true });
    }
  }

  async function operate(status, task, { write = false, fallback } = {}) {
    if (!ready || busy) return undefined;
    busy = true;
    const previous = saveStatus;
    setStatus(status);
    updateControls();
    try {
      const result = await task();
      if (write) setStatus('Đã lưu', 'saved');
      else setStatus(previous.text, previous.state);
      return result;
    } catch (error) {
      if (write) setStatus('Chưa lưu được', 'error');
      else setStatus(previous.text, previous.state);
      reportOperation(errorMessage(error, fallback));
      return undefined;
    } finally {
      busy = false;
      updateControls();
      if (refreshPending) void refresh();
    }
  }

  function count(id, number, unit = 'mục') {
    const element = $(id);
    const label = `${number} ${unit}`;
    if (element.getAttribute('aria-label') === label) return;
    element.textContent = String(number);
    element.setAttribute('aria-label', label);
  }

  function indexRecords(records) {
    let bytes = 0;
    const scopes = Object.fromEntries(kinds.map((type) => [type, new Map()]));
    const totals = Object.fromEntries(kinds.map((type) => [type, 0]));
    const trash = Object.fromEntries(['all', ...kinds].map((type) => [type, []]));
    for (const item of records.values()) {
      bytes += item.blob.size;
      if (item.deletedAt !== null) {
        trash.all.push(item);
        trash[item.kind].push(item);
        continue;
      }
      const folders = scopes[item.kind];
      const id = folderOf(item);
      if (!folders.has(id)) folders.set(id, { total: 0, starred: [], regular: [], sorted: false });
      const scope = folders.get(id);
      scope[item.starred ? 'starred' : 'regular'].push(item);
      scope.total += 1;
      totals[item.kind] += 1;
    }
    return { scopes, totals, trash, bytes };
  }

  function scopeView(type, folderId) {
    return viewIndex.scopes[type].get(folderId) ?? emptyScope;
  }

  function scopeGroups(type, folderId) {
    const scope = scopeView(type, folderId);
    if (!scope.sorted) {
      const byPosition = (a, b) => a.position - b.position;
      scope.starred.sort(byPosition);
      scope.regular.sort(byPosition);
      scope.sorted = true;
    }
    return scope;
  }

  function foldersFor(type) {
    return Array.from(state.folders.values()).filter((folder) => folder.kind === type)
      .sort((a, b) => folderCollator.compare(a.name, b.name));
  }

  function folderLabel(id) {
    return state.folders.get(id)?.name ?? rootLabel;
  }

  function renderFolders() {
    const folders = [{ id: null, name: rootLabel }, ...foldersFor(kind)].map(({ id, name }) => ({ id, name, total: scopeView(kind, id).total }));
    const signature = JSON.stringify([kind, selectedFolder[kind], folders]);
    if (signature === renderedFolders) return;
    renderedFolders = signature;
    const rows = folders.map(({ id, name, total }) => {
      const active = id === selectedFolder[kind];
      const row = node('div', 'folder-card');
      row.dataset.folderId = id ?? '';
      row.classList.toggle('is-active', active);
      const open = button('', 'folder-open', '', id ? 'folder' : 'grid');
      open.dataset.folderAction = 'open';
      open.setAttribute('aria-pressed', String(active));
      open.setAttribute('aria-label', name);
      open.title = name;
      const label = node('span', 'folder-name', name);
      const badge = node('span', 'section-count', String(total));
      badge.setAttribute('aria-hidden', 'true');
      open.append(label, badge);
      row.append(open);
      if (id) {
        const options = button('', 'icon-button folder-menu', '', 'more');
        options.dataset.folderAction = 'menu';
        options.setAttribute('aria-label', `Thao tác thư mục ${name}`);
        options.setAttribute('aria-controls', 'action-menu');
        options.setAttribute('aria-expanded', 'false');
        options.title = 'Đổi tên hoặc xóa thư mục';
        row.append(options);
      }
      return row;
    });
    folderList.replaceChildren(...rows);
    const selected = folderList.querySelector('.is-active');
    if (selected.offsetTop < folderList.scrollTop ||
        selected.offsetTop + selected.offsetHeight > folderList.scrollTop + folderList.clientHeight) {
      folderList.scrollTop = selected.offsetTop;
    }
  }

  function showLayout(layout) {
    layouts[kind] = layout;
    workspace.dataset.view = layout;
    for (const control of layoutButtons) {
      control.setAttribute('aria-pressed', String(control.dataset.layout === layout));
    }
  }

  function resetSearch() {
    if (query) {
      filterMediaGroup($('star-content'), '');
      filterMediaGroup($('regular-content'), '');
    }
    query = '';
    search.value = '';
    clearSearch.hidden = true;
  }

  function showResults(scope, reset = false) {
    let matches = 0;
    for (const [prefix, group] of [['star', scope.starred], ['regular', scope.regular]]) {
      const content = $(`${prefix}-content`);
      const size = query || reset ? filterMediaGroup(content, query) : group.length;
      count(`${prefix}-count`, size, descriptions[kind].unit);
      content.parentElement.hidden = !size;
      matches += size;
    }
    const allLabel = query ? 'Kết quả' : 'Tất cả tệp';
    $('regular-title').textContent = $('star-content').parentElement.hidden ? allLabel : 'Tệp khác';
    dropzone.classList.toggle('compact', !!scope.total || !!query);
    $('library-content').hidden = !matches;
    $('no-results').hidden = !query || !!matches;
    $('search-summary').textContent = query ? `Tìm thấy ${matches} tệp trong thư mục này.` : '';
  }

  function searchCurrentFolder() {
    clearSearch.hidden = !search.value;
    const next = searchKey(search.value.trim());
    if (query === next) return;
    query = next;
    closeMenu();
    clearDrag();
    showResults(scopeView(kind, selectedFolder[kind]), true);
    updateControls();
    window.scrollTo(0, 0);
  }

  function render() {
    const view = descriptions[kind];
    const focus = document.activeElement?.closest('#library-content [data-action]');
    const focusedId = focus?.closest('[data-id]')?.dataset.id;
    closeMenu();
    if (renderedKind !== kind) {
      renderedKind = kind;
      workspace.dataset.kind = kind;
      $('page-title').textContent = view.title;
      showLayout(layouts[kind]);
      $('drop-title').textContent = `Kéo thả ${view.unit} vào đây`;
      $('pick-label').textContent = `Chọn ${view.unit}`;
      mediaControl.setAttribute('aria-label', `Bấm để chọn ${view.unit} hoặc kéo thả vào đây`);
      $('drop-formats').textContent = view.formats;
      mediaInput.accept = availableExtensions(kind);
      navButtons.forEach((control) => control.setAttribute('aria-pressed', String(control.dataset.kind === kind)));
    }
    const scope = scopeGroups(kind, selectedFolder[kind]);
    const description = $('page-description');
    const label = folderLabel(selectedFolder[kind]);
    if (description.textContent !== label) description.textContent = description.title = label;
    $('scope-size').textContent = `${scope.total} ${view.unit}`;
    $('stored-size').textContent = formatSize(viewIndex.bytes);
    renderFolders();

    for (const [key, labels] of Object.entries(descriptions)) {
      count(`${key}-count`, viewIndex.totals[key], labels.unit);
    }
    count('trash-count', viewIndex.trash.all.length);
    $('trash-count').hidden = !viewIndex.trash.all.length;

    let mediaChanged = false;
    for (const [prefix, group] of [['star', scope.starred], ['regular', scope.regular]]) {
      if (renderMediaGroup($(`${prefix}-content`), group, kind)) mediaChanged = true;
    }
    showResults(scope);
    if (mediaChanged) observeMedia();
    if (trashDialog.open) renderTrash();
    if (focusedId) focusItem(focusedId, focus.dataset.action);
    updateControls();
  }

  function focusItem(id, action) {
    workspace.querySelector(`[data-id="${id}"] [data-action="${action}"]`)?.focus({ preventScroll: true });
  }

  function acceptSnapshot({ records, folders, revision }) {
    state = { records, folders, revision };
    viewIndex = indexRecords(records);
    for (const type of kinds) {
      if (selectedFolder[type] && !state.folders.has(selectedFolder[type])) {
        selectedFolder[type] = null;
        if (type === kind) resetSearch();
      }
    }
    pruneMedia(state.records);
    render();
  }

  async function refresh() {
    if (!ready) return;
    if (busy || refreshing) {
      refreshPending = true;
      return;
    }
    refreshing = true;
    refreshPending = false;
    try {
      const snapshot = await transact(db, undefined, undefined, state);
      if (busy) refreshPending = true;
      else if (snapshot.revision !== state.revision) {
        acceptSnapshot(snapshot);
        setStatus('Đã đồng bộ', 'saved');
      }
    } catch (error) {
      reportOperation(errorMessage(error, 'Không đọc được thư viện.'));
    } finally {
      refreshing = false;
      if (refreshPending && !busy) void refresh();
    }
  }

  function commit(change, options = {}) {
    return operate(options.label ?? 'Đang lưu…', async () => {
      const snapshot = await transact(db, change, options.revision, state);
      if (snapshot.revision !== state.revision) acceptSnapshot(snapshot);
      if (snapshot.changed) channel?.postMessage('updated');
      return snapshot;
    }, { write: true, fallback: 'Không lưu được thay đổi. Dữ liệu đã lưu trước đó vẫn còn.' });
  }

  function currentScope() {
    return { kind, folderId: selectedFolder[kind] };
  }

  async function addMedia(files, type, target) {
    if (!ready || busy || !files.length) return;
    const groups = (type ? [type] : Object.keys(descriptions))
      .map((key) => [key, files.filter((file) => fileType(key, file.name))])
      .filter(([, matches]) => matches.length);
    const skipped = files.length - groups.reduce((total, [, matches]) => total + matches.length, 0);
    if (skipped) {
      const message = type ? `Có ${skipped} tệp sai định dạng. Hãy dùng ${descriptions[type].formats}.`
        : `Đã bỏ qua ${skipped} tệp không được hỗ trợ.`;
      notify(message, { error: true });
    }
    if (!groups.length) return;
    const saved = await commit((records, folders) => {
      for (const [key, matches] of groups) {
        const id = key === target.kind ? target.folderId : null;
        if (id) requireFolder(folders, id, key);
        addFiles(records, matches, key, id);
      }
    });
    if (saved) {
      if (query && kind === target.kind && selectedFolder[kind] === target.folderId) {
        search.value = '';
        searchCurrentFolder();
      }
      const summary = groups.map(([key, matches]) => `${matches.length} ${descriptions[key].unit}`).join(' và ');
      notify(`Đã thêm ${summary}.`);
    }
  }

  function closeMenu() {
    if (menu.matches(':popover-open')) menu.hidePopover();
    menuAnchor?.setAttribute('aria-expanded', 'false');
    menuAnchor = undefined;
    menuAction = undefined;
  }

  function positionMenu() {
    if (!menuAnchor?.isConnected || !menu.matches(':popover-open')) return;
    const bounds = menuAnchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, bounds.right - menu.offsetWidth));
    const below = bounds.bottom + 5;
    const top = below + menu.offsetHeight < innerHeight - 8 ? below : Math.max(8, bounds.top - menu.offsetHeight - 5);
    menu.style.inset = `${top}px auto auto ${left}px`;
  }

  function scheduleMenuPosition() {
    if (!menuAnchor || menuFrame) return;
    menuFrame = requestAnimationFrame(() => {
      menuFrame = 0;
      positionMenu();
    });
  }

  function openMenu(anchor, entries, onAction) {
    if (anchor === menuAnchor && menu.matches(':popover-open')) {
      closeMenu();
      return;
    }
    closeMenu();
    menu.replaceChildren(...entries.map(([text, action, disabled]) => {
      const control = button(text, action === 'delete' ? 'menu-button danger' : 'menu-button', action,
        action === 'delete' ? 'trash' : action);
      control.disabled = disabled;
      return control;
    }));
    menuAnchor = anchor;
    menuAction = onAction;
    menu.showPopover();
    positionMenu();
    anchor.setAttribute('aria-expanded', 'true');
    menu.querySelector('button:enabled')?.focus({ preventScroll: true });
  }

  function openItemMenu(anchor, item) {
    const { starred, regular } = scopeView(item.kind, folderOf(item));
    const length = (item.starred ? starred : regular).length;
    const entries = [
      ['Đổi tên', 'rename', false], ['Đưa lên đầu', 'first', item.position === 1],
      ['Đưa xuống cuối', 'last', item.position === length], ['Chuyển đến vị trí…', 'position', length < 2],
    ];
    if (foldersFor(item.kind).length) entries.push(['Chuyển thư mục…', 'folder', false]);
    entries.push(['Xóa', 'delete', false]);
    openMenu(anchor, entries, async (action) => {
      if (action === 'rename' || action === 'position') editItem(item, action);
      else if (action === 'folder') chooseDestination(item);
      else if (action === 'delete') await removeItem(item);
      else {
        const saved = await commit((records) => moveItem(records, item.id, action === 'first' ? 1 : 'last'));
        if (saved) focusItem(item.id, 'menu');
      }
    });
  }

  function openFolderMenu(anchor, folder) {
    openMenu(anchor, [['Đổi tên thư mục', 'rename', false], ['Xóa thư mục', 'delete', false]], (action) => {
      if (action === 'rename') editFolder(folder);
      else confirmRemoveFolder(folder);
    });
  }

  function openTask(title, content, { preview } = {}) {
    $('task-title').textContent = $('task-title').title = title;
    taskDialog.classList.toggle('preview-dialog', preview === 'image');
    taskDialog.classList.toggle('video-dialog', preview === 'video');
    releasePreview(taskBody);
    taskBody.replaceChildren(content);
    taskDialog.showModal();
  }

  function formFor(confirmText, onSubmit) {
    const form = node('form');
    const controls = node('div', 'dialog-actions');
    const cancel = button('Hủy', 'button secondary');
    cancel.addEventListener('click', () => taskDialog.close());
    const confirm = button(confirmText, 'button primary');
    confirm.type = 'submit';
    controls.append(cancel, confirm);
    form.append(controls);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (busy) return;
      taskDialog.close();
      void onSubmit();
    });
    return { form, controls, cancel, confirm };
  }

  function editItem(item, action) {
    const rename = action === 'rename';
    const { starred, regular } = scopeView(item.kind, folderOf(item));
    const length = (item.starred ? starred : regular).length;
    const { form, controls } = formFor(rename ? 'Lưu tên' : 'Di chuyển', async () => {
      const result = await commit((records) => rename
        ? renameItem(records, item.id, input.value.trim())
        : moveItem(records, item.id, input.valueAsNumber));
      if (result) focusItem(item.id, 'menu');
    });
    const field = node('label', 'dialog-field', rename ? 'Tên hiển thị' : `Vị trí từ 1 đến ${length}`);
    const input = node('input');
    input.type = rename ? 'text' : 'number';
    input.value = rename ? item.name : String(item.position);
    input.required = true;
    if (rename) input.pattern = '.*\\S.*';
    else Object.assign(input, { min: '1', max: String(length), step: '1' });
    field.append(input);
    form.insertBefore(field, controls);
    openTask(rename ? 'Đổi tên' : 'Chuyển đến vị trí', form);
    input.focus();
    if (rename) input.select();
  }

  function focusFolder(id) {
    folderList.querySelector(`[data-folder-id="${id ?? ''}"] .folder-open`)?.focus({ preventScroll: true });
  }

  function switchFolder(id) {
    if (id !== selectedFolder[kind]) {
      clearDrag();
      stopPlayback();
      selectedFolder[kind] = id;
      resetSearch();
      render();
      window.scrollTo(0, 0);
    }
    focusFolder(id);
  }

  function editFolder(folder) {
    const type = kind;
    const field = node('label', 'dialog-field', 'Tên thư mục');
    const input = node('input');
    input.type = 'text';
    input.value = folder?.name ?? '';
    input.required = true;
    input.pattern = '.*\\S.*';
    field.append(input);
    const { form, controls } = formFor(folder ? 'Lưu tên' : 'Tạo thư mục', async () => {
      const saved = await commit((_records, folders) => folder
        ? renameFolder(folders, folder.id, input.value)
        : createFolder(folders, type, input.value));
      if (!saved || kind !== type) return;
      if (folder) focusFolder(folder.id);
      else switchFolder(saved.value);
    });
    form.insertBefore(field, controls);
    openTask(folder ? 'Đổi tên thư mục' : 'Tạo thư mục', form);
    input.focus();
    if (folder) input.select();
  }

  function confirmRemoveFolder(folder) {
    const revision = state.revision;
    const { form, controls, cancel, confirm } = formFor('Xóa thư mục', async () => {
      const saved = await commit((records, folders) => removeFolder(records, folders, folder.id), { revision });
      if (saved) {
        focusFolder(selectedFolder[kind]);
        notify(`Đã xóa thư mục “${folder.name}”.`);
      }
    });
    confirm.classList.add('danger');
    form.insertBefore(node('p', 'dialog-copy', `Các mục trong “${folder.name}” sẽ được chuyển sang “${rootLabel}”.`), controls);
    openTask('Xóa thư mục?', form);
    cancel.focus();
  }

  function chooseDestination(item) {
    const field = node('label', 'dialog-field', 'Thư mục đích');
    const select = node('select');
    for (const folder of [{ id: null, name: rootLabel }, ...foldersFor(item.kind)]) {
      if (folder.id === folderOf(item)) continue;
      const option = node('option', '', folder.name);
      option.value = folder.id ?? '';
      select.append(option);
    }
    field.append(select);
    const { form, controls } = formFor('Di chuyển', async () => {
      const destination = select.value || null;
      const saved = await commit((records, folders) => moveToFolder(records, folders, item.id, destination));
      if (saved) notify(`Đã chuyển “${item.name}” đến “${folderLabel(destination)}”.`);
    });
    form.insertBefore(field, controls);
    openTask('Chuyển thư mục', form);
    select.focus();
  }

  async function removeItem(item) {
    const saved = await commit((records) => trashItem(records, item.id));
    if (!saved) return;
    const { id, name, deletionId } = saved.value;
    notify(`Đã chuyển “${name}” vào Thùng rác.`, { undo: async () => {
      const restored = await commit((records) => restoreItem(records, id, deletionId));
      if (restored) focusItem(id, 'menu');
      return !!restored;
    } });
  }

  function confirmTrashAll() {
    if (query) return;
    const scope = currentScope();
    const total = scopeView(scope.kind, scope.folderId).total;
    if (!total) return;
    const section = descriptions[scope.kind];
    const folder = folderLabel(scope.folderId);
    const revision = state.revision;

    const { form, controls, cancel, confirm } = formFor('Chuyển vào Thùng rác', async () => {
      const saved = await commit((records) => trashScope(records, scope.kind, scope.folderId), { revision });
      if (!saved) return;
      const { deletionId, count } = saved.value;
      $('open-trash').focus({ preventScroll: true });
      notify(`Đã chuyển ${count} mục vào Thùng rác.`, { undo: async () => {
        const restored = await commit((records) => restoreBatch(records, deletionId));
        if (restored) notify(`Đã khôi phục ${restored.value} mục.`);
        return !!restored;
      } });
    });
    confirm.classList.add('danger');
    form.insertBefore(node('p', 'dialog-copy', `Chuyển ${total} ${section.unit} ở “${folder}” trong ${section.title} vào Thùng rác. Bạn có thể hoàn tác ngay sau khi xóa.`), controls);
    openTask(`Xóa tất cả ${section.unit}?`, form);
    cancel.focus();
  }

  function showTrashFeedback(message = '', error = false) {
    trashFeedback.setAttribute('role', error ? 'alert' : 'status');
    trashFeedback.classList.toggle('is-error', error);
    trashFeedback.hidden = !message;
    trashFeedback.textContent = message;
  }

  function updateTrashControls(total = viewIndex.trash[trashKind].length) {
    restoreTrashControl.disabled = purgeTrashControl.disabled = busy || total === 0;
    trashFilters.forEach((control) => { control.disabled = busy; });
  }

  function focusTrashFilter() {
    trashFilters.find((control) => control.dataset.filter === trashKind)?.focus({ preventScroll: true });
  }

  async function restoreVisibleTrash() {
    const filter = trashKind;
    showTrashFeedback();
    const result = await commit((records) => restoreTrash(records, filter));
    if (result) {
      showTrashFeedback(`Đã khôi phục ${result.value} mục về vị trí lưu.`);
      focusTrashFilter();
    }
  }

  function confirmPurgeTrash() {
    const filter = trashKind;
    const total = viewIndex.trash[filter].length;
    if (!total) return;
    const revision = state.revision;
    const unit = descriptions[filter]?.unit ?? 'mục';
    const { form, controls, cancel, confirm } = formFor('Xóa vĩnh viễn', async () => {
      showTrashFeedback();
      const result = await commit((records) => purgeTrash(records, filter), { revision });
      if (result) {
        showTrashFeedback(`Đã xóa vĩnh viễn ${result.value} ${unit}.`);
        focusTrashFilter();
      }
    });
    confirm.classList.add('danger');
    form.insertBefore(node('p', 'dialog-copy', `Bạn sắp xóa vĩnh viễn ${total} ${unit} trong Thùng rác. Hãy kiểm tra số lượng trước khi xác nhận.`), controls);
    openTask('Xóa tất cả trong Thùng rác?', form);
    cancel.focus();
  }

  function renderTrash() {
    const previousFocus = document.activeElement?.closest('[data-trash-id]')?.dataset.trashId;
    trashFilters.forEach((control) => control.setAttribute('aria-pressed', String(control.dataset.filter === trashKind)));
    const removed = viewIndex.trash[trashKind]
      .sort((a, b) => b.deletedAt - a.deletedAt || Number(b.starred) - Number(a.starred) || a.position - b.position || a.id.localeCompare(b.id));
    updateTrashControls(removed.length);
    if (!removed.length) {
      const title = trashKind === 'all' ? 'Thùng rác trống' : `Chưa có ${descriptions[trashKind].unit} trong Thùng rác`;
      trashList.replaceChildren(emptyState(title, '', 'trash'));
    } else {
      const rows = removed.map((item) => {
        const row = node('div', 'trash-row');
        const mark = node('span', 'trash-mark');
        mark.append(icon(descriptions[item.kind].icon));
        mark.dataset.kind = item.kind;
        const text = node('div');
        const name = node('div', 'media-name', item.name);
        name.title = item.name;
        const group = item.starred ? 'Đã gắn sao' : descriptions[item.kind].regular;
        const location = folderOf(item) === null ? '' : `${folderLabel(folderOf(item))} · `;
        text.append(name, node('div', 'trash-meta', `${location}${group} · Vị trí ${item.position}`));
        const restore = button('Khôi phục', 'button secondary', '', 'restore');
        restore.dataset.trashId = item.id;
        restore.setAttribute('aria-label', `Khôi phục ${item.name}`);
        row.append(mark, text, restore);
        return row;
      });
      trashList.replaceChildren(...rows);
    }
    if (previousFocus) {
      const active = trashList.querySelector(`[data-trash-id="${previousFocus}"]`)
        ?? trashList.querySelector('button') ?? trashFilters.find((control) => control.dataset.filter === trashKind);
      active.focus({ preventScroll: true });
    }
  }

  function downloadBackup(blob) {
    const url = URL.createObjectURL(blob);
    const link = node('a');
    link.href = url;
    const date = dateFormat.format(new Date());
    link.download = `kho-media-${date}.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function replaceLibrary(incoming, revision) {
    return commit((records, folders) => {
      for (const [target, source] of [[records, incoming.records], [folders, incoming.folders]]) {
        target.clear();
        for (const [id, item] of source) target.set(id, item);
      }
    }, { label: 'Đang nhập…', revision }).then((result) => {
      const directories = incoming.folders.size ? ` và ${incoming.folders.size} thư mục` : '';
      if (result) {
        search.value = '';
        searchCurrentFolder();
        notify(`Đã nhập ${incoming.records.size} mục${directories} từ bản sao lưu.`);
      }
    });
  }

  async function importBackup(file) {
    const validated = await operate('Đang kiểm tra ZIP…', async () => {
      const incoming = await readBackup(file);
      const current = await transact(db, undefined, undefined, state);
      if (current.revision !== state.revision) acceptSnapshot(current);
      return { incoming, current };
    }, { fallback: 'Không đọc được bản sao lưu. Dữ liệu trước đó vẫn còn.' });
    if (!validated) return;
    const { incoming, current } = validated;
    if (!current.records.size && !current.folders.size) {
      await replaceLibrary(incoming, current.revision);
      return;
    }
    const removed = Array.from(incoming.records.values()).filter((item) => item.deletedAt !== null).length;
    const newFolders = incoming.folders.size ? ` và ${incoming.folders.size} thư mục` : '';
    const currentFolders = current.folders.size ? ` và ${current.folders.size} thư mục` : '';
    const { form, controls, cancel } = formFor('Thay thế thư viện', () => replaceLibrary(incoming, current.revision));
    form.insertBefore(node('p', 'dialog-copy', `Bản sao lưu có ${incoming.records.size} mục${newFolders}, gồm ${removed} mục trong Thùng rác. Nếu tiếp tục, ${current.records.size} mục${currentFolders} đang lưu sẽ được thay thế.`), controls);
    openTask('Nhập bản sao lưu', form);
    cancel.focus();
  }

  function switchKind(next) {
    if (kind === next || !ready) return;
    clearDrag();
    stopPlayback();
    kind = next;
    resetSearch();
    render();
    window.scrollTo(0, 0);
  }

  search.addEventListener('input', searchCurrentFolder);
  for (const control of [clearSearch, $('reset-search')]) {
    control.addEventListener('click', () => {
      search.value = '';
      searchCurrentFolder();
      search.focus();
    });
  }
  document.addEventListener('keydown', (event) => {
    if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 'k'
        || event.altKey || event.shiftKey || !ready || taskDialog.open || trashDialog.open) return;
    event.preventDefault();
    closeMenu();
    search.focus();
    search.select();
  });
  for (const control of layoutButtons) {
    control.addEventListener('click', () => showLayout(control.dataset.layout));
  }
  navButtons.forEach((control) => control.addEventListener('click', () => switchKind(control.dataset.kind)));
  createFolderControl.addEventListener('click', () => editFolder());
  folderList.addEventListener('click', (event) => {
    const control = event.target.closest('[data-folder-action]');
    if (!control || !ready || busy) return;
    const id = control.closest('[data-folder-id]').dataset.folderId || null;
    if (control.dataset.folderAction === 'open') switchFolder(id);
    else {
      const folder = state.folders.get(id);
      if (folder) openFolderMenu(control, folder);
    }
  });
  mediaControl.addEventListener('click', () => {
    pickerTarget = currentScope();
    mediaInput.click();
  });
  mediaInput.addEventListener('change', () => {
    const files = Array.from(mediaInput.files);
    mediaInput.value = '';
    const target = pickerTarget ?? currentScope();
    pickerTarget = undefined;
    void addMedia(files, target.kind, target);
  });
  folderControl.hidden = !('webkitdirectory' in folderInput);
  folderControl.addEventListener('click', () => {
    pickerTarget = currentScope();
    folderInput.click();
  });
  folderInput.addEventListener('change', () => {
    const files = Array.from(folderInput.files);
    folderInput.value = '';
    const target = pickerTarget ?? currentScope();
    pickerTarget = undefined;
    void addMedia(files, undefined, target);
  });
  for (const input of [mediaInput, folderInput]) {
    input.addEventListener('cancel', () => { pickerTarget = undefined; });
  }
  $('import-backup').addEventListener('click', () => backupInput.click());
  backupInput.addEventListener('change', () => {
    const [file] = backupInput.files;
    backupInput.value = '';
    if (file) void importBackup(file);
  });
  $('export-backup').addEventListener('click', async () => {
    const backup = await operate('Đang tạo ZIP…', async () => createBackup(await transact(db, undefined, undefined, state)), {
      fallback: 'Không tạo được bản sao lưu ZIP.',
    });
    if (backup) {
      downloadBackup(backup);
      notify('Đã tạo bản sao lưu ZIP.');
    }
  });

  $('open-trash').addEventListener('click', () => {
    trashKind = 'all';
    showTrashFeedback();
    renderTrash();
    trashDialog.showModal();
  });
  trashAllControl.addEventListener('click', confirmTrashAll);
  $('close-trash').addEventListener('click', () => trashDialog.close());
  trashFilters.forEach((control) => control.addEventListener('click', () => {
    trashKind = control.dataset.filter;
    showTrashFeedback();
    renderTrash();
  }));
  restoreTrashControl.addEventListener('click', () => void restoreVisibleTrash());
  purgeTrashControl.addEventListener('click', confirmPurgeTrash);
  trashList.addEventListener('click', (event) => {
    const id = event.target.closest('[data-trash-id]')?.dataset.trashId;
    if (id && !busy) void commit((records) => restoreItem(records, id));
  });
  $('close-task').addEventListener('click', () => taskDialog.close());
  taskDialog.addEventListener('close', () => {
    if (taskDialog.open) return;
    releasePreview(taskBody);
    taskBody.replaceChildren();
  });

  workspace.addEventListener('click', async (event) => {
    const control = event.target.closest('#library-content [data-action]');
    if (!control || !ready || busy) return;
    const item = state.records.get(control.closest('[data-id]').dataset.id);
    if (!item || item.deletedAt !== null) return;
    switch (control.dataset.action) {
      case 'star':
        await commit((records) => toggleStar(records, item.id));
        focusItem(item.id, 'star');
        break;
      case 'menu':
        openItemMenu(control, item);
        break;
      case 'preview': {
        const image = imagePreview(item, 'preview-image');
        image.addEventListener('error', () => {
          if (taskBody.firstElementChild !== image) return;
          releasePreview(taskBody);
          image.replaceWith(emptyState('Trình duyệt không mở được ảnh này.', '', 'warning'));
        });
        openTask(item.name, image, { preview: 'image' });
        break;
      }
      case 'video-preview':
        stopPlayback();
        openTask(item.name, videoPreview(item), { preview: 'video' });
        break;
      case 'play':
        try {
          await toggleAudio(item.id);
        } catch (error) {
          notify(error.message, { error: true });
        }
        break;
    }
  });

  menu.addEventListener('toggle', () => {
    if (!menu.matches(':popover-open')) closeMenu();
  });
  menu.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action || busy) return;
    const apply = menuAction;
    closeMenu();
    void apply?.(action);
  });
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      const anchor = menuAnchor;
      closeMenu();
      anchor?.focus({ preventScroll: true });
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const controls = Array.from(menu.querySelectorAll('button:enabled'));
    if (!controls.length) return;
    event.preventDefault();
    const index = controls.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    let target = (index + step + controls.length) % controls.length;
    if (event.key === 'Home') target = 0;
    if (event.key === 'End') target = controls.length - 1;
    controls[target].focus();
  });
  window.addEventListener('resize', () => {
    scheduleMenuPosition();
    if (drag?.origin.isConnected) drag.horizontal = horizontalGrid(drag.origin);
  });
  document.addEventListener('scroll', (event) => {
    if (!menu.contains(event.target)) scheduleMenuPosition();
  }, true);

  function fileDrag(event) {
    return event.dataTransfer?.types.includes('Files');
  }

  async function collectEntryFiles(entry, files) {
    if (entry.isFile) {
      files.push(await new Promise((resolve, reject) => entry.file(resolve, reject)));
      return;
    }
    const reader = entry.createReader();
    while (true) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) return;
      for (const child of batch) await collectEntryFiles(child, files);
    }
  }

  async function collectDirectoryFiles(directory, files) {
    for await (const child of directory.values()) {
      if (child.kind === 'file') files.push(await child.getFile());
      else await collectDirectoryFiles(child, files);
    }
  }

  for (const eventName of ['dragover', 'drop']) {
    document.addEventListener(eventName, (event) => {
      if (fileDrag(event)) event.preventDefault();
    });
  }
  dropzone.addEventListener('dragover', (event) => {
    if (!fileDrag(event) || !ready || busy) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    dropzone.classList.add('is-over');
  });
  dropzone.addEventListener('dragleave', (event) => {
    if (!dropzone.contains(event.relatedTarget)) dropzone.classList.remove('is-over');
  });
  dropzone.addEventListener('drop', async (event) => {
    dropzone.classList.remove('is-over');
    if (!fileDrag(event)) return;
    event.preventDefault();
    if (!ready || busy) return;
    const target = currentScope();
    const { dataTransfer } = event;
    const items = Array.from(dataTransfer.items ?? []).filter((item) => item.kind === 'file').map((item) => {
      const entry = item.getAsEntry?.() ?? item.webkitGetAsEntry?.();
      // Chrome can identify a directory in a file:// page even when its older reader cannot open it.
      const handle = entry?.isDirectory ? item.getAsFileSystemHandle?.().catch(() => null) : null;
      return { entry, handle, file: entry ? null : item.getAsFile() };
    });
    if (!items.some(({ entry }) => entry?.isDirectory)) {
      void addMedia(Array.from(dataTransfer.files), target.kind, target);
      return;
    }
    const files = await operate('Đang đọc thư mục…', async () => {
      const collected = [];
      for (const { entry, handle, file } of items) {
        const directory = await handle;
        if (directory?.kind === 'directory') await collectDirectoryFiles(directory, collected);
        else if (entry) await collectEntryFiles(entry, collected);
        else if (file) collected.push(file);
      }
      return collected;
    }, { fallback: 'Không đọc được thư mục đã thả.' });
    if (!files) return;
    if (!files.length) notify('Thư mục đã thả không có tệp.', { error: true });
    else void addMedia(files, undefined, target);
  });

  function clearDrag() {
    drag?.origin.classList.remove('is-dragged');
    drag?.target?.classList.remove('drop-before', 'drop-after');
    drag = undefined;
  }

  function horizontalGrid(row) {
    return getComputedStyle(row.parentElement).gridTemplateColumns.includes(' ');
  }

  $('library-content').addEventListener('dragstart', (event) => {
    const row = event.target.closest('[data-draggable]');
    if (!row || busy) return;
    closeMenu();
    clearDrag();
    event.dataTransfer.setData('text/plain', row.dataset.id);
    event.dataTransfer.effectAllowed = 'move';
    drag = { origin: row, target: null, after: false, horizontal: horizontalGrid(row) };
    row.classList.add('is-dragged');
  });
  $('library-content').addEventListener('dragover', (event) => {
    if (!drag || busy || fileDrag(event)) return;
    const row = event.target.closest('[data-draggable]');
    if (!row || row === drag.origin || row.parentElement !== drag.origin.parentElement) {
      drag.target?.classList.remove('drop-before', 'drop-after');
      drag.target = null;
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const bounds = row.getBoundingClientRect();
    const after = drag.horizontal
      ? event.clientX > bounds.left + bounds.width / 2
      : event.clientY > bounds.top + bounds.height / 2;
    if (drag.target === row && drag.after === after) return;
    drag.target?.classList.remove('drop-before', 'drop-after');
    drag.after = after;
    drag.target = row;
    row.classList.add(drag.after ? 'drop-after' : 'drop-before');
  });
  $('library-content').addEventListener('drop', (event) => {
    if (!drag?.target || event.target.closest('[data-draggable]') !== drag.target) return;
    event.preventDefault();
    const { origin, target, after } = drag;
    clearDrag();
    void commit((records) => moveRelative(records, origin.dataset.id, target.dataset.id, after));
  });
  document.addEventListener('dragend', clearDrag);

  async function initialize() {
    try {
      db = await openLibrary();
      db.onversionchange = () => {
        db.close();
        ready = false;
        setStatus('Hãy tải lại trang', 'error');
        updateControls();
      };
      acceptSnapshot(await transact(db));
      ready = true;
      setStatus('Sẵn sàng');
      updateControls();
      if ('BroadcastChannel' in globalThis) {
        channel = new BroadcastChannel(libraryChannel);
        channel.onmessage = () => void refresh();
      }
      window.addEventListener('focus', () => void refresh());
    } catch (error) {
      setStatus('Không mở được kho lưu trữ', 'error');
      const alert = $('workspace-error');
      alert.textContent = errorMessage(error, 'Không mở được kho lưu trữ. Hãy bật quyền lưu dữ liệu trang rồi tải lại.');
      alert.hidden = false;
      workspace.setAttribute('aria-busy', 'false');
    }
  }

  workspace.dataset.started = 'true';
  void initialize();
})();
