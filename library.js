(() => {
  'use strict';

  const mimeTypes = {
    image: { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' },
    audio: { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4' },
    video: { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', mkv: 'video/matroska' },
  };

  function isMediaKind(kind) {
    return typeof kind === 'string' && Object.hasOwn(mimeTypes, kind);
  }

  function fileType(kind, filename) {
    const index = filename.lastIndexOf('.');
    if (index < 0) return undefined;
    const extension = filename.slice(index + 1).toLowerCase();
    if (!isMediaKind(kind)) return undefined;
    const types = mimeTypes[kind];
    return Object.hasOwn(types, extension) ? types[extension] : undefined;
  }

  function availableExtensions(kind) {
    return Object.keys(mimeTypes[kind]).map((extension) => `.${extension}`).join(',');
  }

  function makeId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function folderOf(item) {
    return item.folderId ?? null;
  }

  function groupKey(item) {
    return `${item.kind}:${folderOf(item) ?? ''}:${item.starred}`;
  }

  function isActiveInScope(item, kind, folderId) {
    return item.deletedAt === null && item.kind === kind && folderOf(item) === folderId;
  }

  function groupLength(records, kind, starred, folderId) {
    let count = 0;
    for (const item of records.values()) {
      if (item.starred === starred && isActiveInScope(item, kind, folderId)) count += 1;
    }
    return count;
  }

  function groupOf(records, kind, starred, folderId = null) {
    const group = [];
    for (const record of records.values()) {
      if (record.starred === starred && isActiveInScope(record, kind, folderId)) group.push(record);
    }
    return group.sort((a, b) => a.position - b.position);
  }

  function activeItem(records, id) {
    const item = records.get(id);
    if (!item || item.deletedAt !== null) throw new Error('Mục này đã chuyển vị trí hoặc đã bị xóa.');
    return item;
  }

  function addFiles(records, files, kind, folderId = null) {
    const offset = groupLength(records, kind, false, folderId);
    files.forEach((file, index) => {
      const id = makeId();
      const blob = file.slice(0, file.size, fileType(kind, file.name));
      records.set(id, {
        id, fileKey: id, kind, blob, originalName: file.name, name: file.name,
        folderId, starred: false, position: offset + index + 1, deletedAt: null,
      });
    });
  }

  function saveOrder(records, group) {
    group.forEach((item, index) => {
      const position = index + 1;
      if (item.position !== position || records.get(item.id) !== item) {
        records.set(item.id, { ...item, position });
      }
    });
  }

  function siblings(records, item) {
    return groupOf(records, item.kind, item.starred, folderOf(item)).filter((other) => other.id !== item.id);
  }

  function requireFolder(folders, id, kind) {
    const folder = folders.get(id);
    if (!folder || (kind && folder.kind !== kind)) throw new Error('Thư mục này không còn trong thư viện.');
    return folder;
  }

  function folderNameKey(name) {
    return name.trim().normalize('NFC').toLocaleLowerCase('vi');
  }

  function saveFolder(folders, folder, name) {
    const key = folderNameKey(name);
    if (!key) throw new Error('Hãy nhập tên thư mục.');
    for (const other of folders.values()) {
      if (other.id !== folder.id && other.kind === folder.kind && folderNameKey(other.name) === key) {
        throw new Error('Đã có thư mục trùng tên trong mục này.');
      }
    }
    folders.set(folder.id, { ...folder, name: name.trim() });
    return folder.id;
  }

  function createFolder(folders, kind, name) {
    return saveFolder(folders, { id: makeId(), kind }, name);
  }

  function renameFolder(folders, id, name) {
    return saveFolder(folders, requireFolder(folders, id), name);
  }

  function removeFolder(records, folders, id) {
    const folder = requireFolder(folders, id);
    for (const starred of [true, false]) {
      const root = groupOf(records, folder.kind, starred);
      const contents = groupOf(records, folder.kind, starred, id);
      saveOrder(records, root.concat(contents.map((item) => ({ ...item, folderId: null }))));
      for (const item of records.values()) {
        if (folderOf(item) === id && item.starred === starred && item.deletedAt !== null) {
          records.set(item.id, { ...item, folderId: null, position: root.length + item.position });
        }
      }
    }
    folders.delete(id);
  }

  function moveToFolder(records, folders, id, folderId) {
    const item = activeItem(records, id);
    if (folderId !== null) requireFolder(folders, folderId, item.kind);
    if (folderOf(item) === folderId) return;
    const targetLength = groupLength(records, item.kind, item.starred, folderId);
    saveOrder(records, siblings(records, item));
    records.set(id, { ...item, folderId, position: targetLength + 1 });
  }

  function renameItem(records, id, name) {
    const item = activeItem(records, id);
    if (item.name !== name) records.set(id, { ...item, name });
  }

  function toggleStar(records, id) {
    const item = activeItem(records, id);
    const destination = groupOf(records, item.kind, !item.starred, folderOf(item));
    saveOrder(records, siblings(records, item));
    saveOrder(records, [{ ...item, starred: !item.starred }, ...destination]);
  }

  function moveItem(records, id, destination) {
    const item = activeItem(records, id);
    const group = siblings(records, item);
    const index = destination === 'last' ? group.length : Number(destination) - 1;
    const position = Math.min(group.length, Math.max(0, index));
    group.splice(position, 0, item);
    saveOrder(records, group);
  }

  function moveRelative(records, id, targetId, after) {
    const item = activeItem(records, id);
    const group = siblings(records, item);
    const targetIndex = group.findIndex((other) => other.id === targetId);
    if (targetIndex < 0) throw new Error('Chỉ có thể kéo thả trong cùng một ngăn.');
    group.splice(targetIndex + Number(after), 0, item);
    saveOrder(records, group);
  }

  function trashItem(records, id) {
    const item = activeItem(records, id);
    const removed = { ...item, deletedAt: Date.now(), deletionId: makeId() };
    records.set(id, removed);
    saveOrder(records, siblings(records, item));
    return removed;
  }

  function trashScope(records, kind, folderId) {
    const deletedAt = Date.now();
    const deletionId = makeId();
    let count = 0;
    for (const [id, item] of records) {
      if (!isActiveInScope(item, kind, folderId)) continue;
      records.set(id, { ...item, deletedAt, deletionId });
      count += 1;
    }
    return { deletionId, count };
  }

  function restoredRecord(item) {
    const { deletionId, ...media } = item;
    return { ...media, deletedAt: null };
  }

  function restoreItem(records, id, deletionId) {
    const item = records.get(id);
    if (!item || item.deletedAt === null || (deletionId && item.deletionId !== deletionId)) {
      throw new Error('Mục này không còn trong Thùng rác.');
    }
    const group = groupOf(records, item.kind, item.starred, folderOf(item));
    group.splice(Math.min(item.position - 1, group.length), 0, restoredRecord(item));
    saveOrder(records, group);
    return records.get(id);
  }

  function restoreBatch(records, deletionId) {
    const removed = Array.from(records.values()).filter((item) => item.deletedAt !== null && item.deletionId === deletionId);
    if (!removed.length) throw new Error('Các mục của lượt xóa này đã được khôi phục hoặc thay thế.');
    return restoreRecords(records, removed);
  }

  function placedBatch(active, batch) {
    if (batch.length === 1) {
      const item = batch[0];
      active.splice(Math.min(item.position - 1, active.length), 0, restoredRecord(item));
      return active;
    }
    batch.sort((first, second) => first.position - second.position);
    const order = [];
    let index = 0;
    for (const item of batch) {
      while (order.length < item.position - 1 && index < active.length) {
        order.push(active[index]);
        index += 1;
      }
      order.push(restoredRecord(item));
    }
    return order.concat(active.slice(index));
  }

  function restoreRecords(records, removed) {
    const groups = new Map();
    for (const item of removed) {
      const key = groupKey(item);
      if (!groups.has(key)) groups.set(key, { pending: [], active: [] });
      groups.get(key).pending.push(item);
    }
    for (const item of records.values()) {
      if (item.deletedAt === null) groups.get(groupKey(item))?.active.push(item);
    }
    for (const { pending, active } of groups.values()) {
      pending.sort((first, second) => second.deletedAt - first.deletedAt || first.id.localeCompare(second.id));
      active.sort((first, second) => first.position - second.position);
      const batches = new Map();
      for (const item of pending) {
        const token = item.deletionId ?? item.id;
        if (!batches.has(token)) batches.set(token, []);
        batches.get(token).push(item);
      }
      let order = active;
      for (const batch of batches.values()) order = placedBatch(order, batch);
      saveOrder(records, order);
    }
    return removed.length;
  }

  function matchesTrash(item, filter) {
    return item.deletedAt !== null && (filter === 'all' || item.kind === filter);
  }

  function trashItems(records, filter) {
    const items = [];
    for (const item of records.values()) {
      if (matchesTrash(item, filter)) items.push(item);
    }
    return items;
  }

  function restoreTrash(records, filter) {
    return restoreRecords(records, trashItems(records, filter));
  }

  function purgeTrash(records, filter) {
    let count = 0;
    for (const [id, item] of records) {
      if (!matchesTrash(item, filter)) continue;
      records.delete(id);
      count += 1;
    }
    return count;
  }

  const databaseName = `Kho Media ${new URL('.', location.href).pathname}`;
  const mediaStore = 'media';
  const folderStore = 'folders';
  const settingsStore = 'settings';

  function openLibrary() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 2);
      let blocked = false;
      request.onupgradeneeded = ({ oldVersion }) => {
        if (oldVersion < 1) {
          request.result.createObjectStore(mediaStore, { keyPath: 'id' });
          request.result.createObjectStore(settingsStore);
        }
        if (oldVersion < 2) request.result.createObjectStore(folderStore, { keyPath: 'id' });
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Kho Media đang mở ở thẻ khác. Hãy đóng thẻ đó rồi tải lại trang.'));
      };
      request.onsuccess = () => {
        if (blocked) request.result.close();
        else resolve(request.result);
      };
    });
  }

  function writeChanges(store, before, after) {
    let changed = false;
    for (const id of before.keys()) {
      if (after.has(id)) continue;
      store.delete(id);
      changed = true;
    }
    for (const [id, item] of after) {
      if (before.get(id) === item) continue;
      store.put(item);
      changed = true;
    }
    return changed;
  }

  function transact(db, change, expectedRevision, known) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([mediaStore, folderStore, settingsStore], change ? 'readwrite' : 'readonly');
      const media = transaction.objectStore(mediaStore);
      const directory = transaction.objectStore(folderStore);
      const settings = transaction.objectStore(settingsStore);
      const revisionRequest = settings.get('revision');
      let result;
      let failure;

      function abort(error) {
        failure = error;
        transaction.abort();
      }

      function apply(previous, previousFolders, revision) {
        let records = previous;
        let folders = previousFolders;
        let value;
        let changed = false;
        if (change) {
          records = new Map(previous);
          folders = new Map(previousFolders);
          value = change(records, folders);
          const changedMedia = writeChanges(media, previous, records);
          const changedFolders = writeChanges(directory, previousFolders, folders);
          if (changedMedia || changedFolders) {
            revision = makeId();
            settings.put(revision, 'revision');
            changed = true;
          } else {
            records = previous;
            folders = previousFolders;
          }
        }
        result = { records, folders, revision, value, changed };
      }

      revisionRequest.onsuccess = () => {
        try {
          const revision = revisionRequest.result ?? null;
          if (expectedRevision !== undefined && revision !== expectedRevision) {
            throw new Error('Thư viện đã thay đổi ở thẻ khác. Hãy mở lại thao tác để kiểm tra và xác nhận lại.');
          }
          // Check the revision inside the same transaction before using the in-memory snapshot.
          if (known && known.revision === revision) {
            apply(known.records, known.folders, revision);
            return;
          }
          const foldersRequest = directory.getAll();
          const itemsRequest = media.getAll();
          itemsRequest.onsuccess = () => {
            try {
              const records = new Map();
              const folders = new Map();
              for (const item of itemsRequest.result) records.set(item.id, item);
              for (const folder of foldersRequest.result) folders.set(folder.id, folder);
              apply(records, folders, revision);
            } catch (error) {
              abort(error);
            }
          };
        } catch (error) {
          abort(error);
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Giao dịch lưu trữ bị hủy.'));
    });
  }

  globalThis.KhoMedia = {
    library: {
      fileType, availableExtensions, isMediaKind, makeId, folderOf, groupKey, groupOf, activeItem,
      folderNameKey, requireFolder, createFolder, renameFolder, removeFolder,
      addFiles, renameItem, toggleStar, moveItem, moveRelative, moveToFolder,
      trashItem, trashScope, restoreItem, restoreBatch, restoreTrash, purgeTrash,
      openLibrary, transact, libraryChannel: databaseName,
    },
  };
})();
