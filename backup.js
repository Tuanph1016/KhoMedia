(() => {
  'use strict';

  const { fileType, folderOf, folderNameKey, groupKey, isMediaKind, makeId } = globalThis.KhoMedia.library;

  const format = 'kho-media-backup';
  const version = 2;
  const validId = /^[0-9a-f]{32}$/;
  const manifestName = 'manifest.json';
  const maxManifestBytes = 32 * 1024 * 1024;
  const zipOptions = { useWebWorkers: false };
  let zipLoader;

  function loadZip() {
    if (globalThis.zip) return Promise.resolve(globalThis.zip);
    if (!zipLoader) {
      zipLoader = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const unavailable = () => reject(new Error('Không mở được công cụ ZIP. Hãy kiểm tra tệp vendor/zip.min.js rồi thử lại.'));
        script.src = './vendor/zip.min.js';
        script.onload = () => {
          script.remove();
          if (globalThis.zip) resolve(globalThis.zip);
          else unavailable();
        };
        script.onerror = () => {
          script.remove();
          unavailable();
        };
        document.head.append(script);
      }).catch((error) => {
        zipLoader = undefined;
        throw error;
      });
    }
    return zipLoader;
  }

  function archivePath(item) {
    const extension = item.originalName.split('.').at(-1).toLowerCase();
    return `media/${item.id}.${extension}`;
  }

  function invalid(reason) {
    throw new Error(`Bản sao lưu không hợp lệ. ${reason}`);
  }

  async function createBackup({ records, folders }) {
    const { BlobReader, BlobWriter, ZipWriter } = await loadZip();
    const items = Array.from(records.values(), (item) => ({
      id: item.id, kind: item.kind, name: item.name, originalName: item.originalName,
      folderId: folderOf(item), starred: item.starred, position: item.position, deletedAt: item.deletedAt,
      deletionId: item.deletedAt !== null ? item.deletionId : undefined,
      size: item.blob.size, path: archivePath(item),
    }));
    const manifest = new Blob([JSON.stringify({ format, version, folders: [...folders.values()], items }, null, 2)], { type: 'application/json' });
    if (manifest.size > maxManifestBytes) throw new Error('Tệp mô tả thư viện vượt quá 32 MB.');

    const writer = new ZipWriter(new BlobWriter('application/zip'), { ...zipOptions, level: 0 });
    await writer.add(manifestName, new BlobReader(manifest));
    for (const item of items) {
      await writer.add(item.path, new BlobReader(records.get(item.id).blob));
    }
    return writer.close();
  }

  async function readEntry(entry, type) {
    const parts = [];
    let size = 0;
    const output = new WritableStream({
      write(chunk) {
        size += chunk.byteLength;
        if (size > entry.uncompressedSize) invalid('Kích thước tệp không khớp.');
        parts.push(chunk);
      },
    });
    try {
      await entry.getData(output, { ...zipOptions, checkCrc32: true });
    } catch {
      invalid(`Không đọc được hoặc có lỗi kiểm tra toàn vẹn ở ${entry.filename}.`);
    }
    if (size !== entry.uncompressedSize) invalid('Kích thước tệp không khớp.');
    return new Blob(parts, { type });
  }

  function validateManifest(manifest, entries) {
    if (manifest?.format !== format || ![1, version].includes(manifest.version) || !Array.isArray(manifest.items)) {
      invalid('Thiếu dữ liệu thư viện hoặc phiên bản chưa được hỗ trợ.');
    }

    const folders = new Map();
    const folderNames = new Set();
    if (manifest.version === version) {
      if (!Array.isArray(manifest.folders)) invalid('Thiếu danh sách thư mục.');
      for (const folder of manifest.folders) {
        if (!folder || typeof folder.id !== 'string' || !validId.test(folder.id) || folders.has(folder.id)
            || !isMediaKind(folder.kind) || typeof folder.name !== 'string' || !folder.name.trim()) {
          invalid('Thông tin của một hoặc nhiều thư mục bị sai.');
        }
        const key = `${folder.kind}:${folderNameKey(folder.name)}`;
        if (folderNames.has(key)) invalid('Có thư mục trùng tên.');
        folderNames.add(key);
        folders.set(folder.id, { id: folder.id, kind: folder.kind, name: folder.name.trim() });
      }
    }

    const media = new Map();
    const positions = new Map();
    for (const item of manifest.items) {
      const folderId = manifest.version === 1 ? null : item?.folderId;
      if (!item || typeof item.id !== 'string' || !validId.test(item.id) || media.has(item.id)
          || !isMediaKind(item.kind) || typeof item.name !== 'string' || !item.name.trim()
          || (folderId !== null && folders.get(folderId)?.kind !== item.kind)
          || typeof item.originalName !== 'string' || !fileType(item.kind, item.originalName)
          || typeof item.starred !== 'boolean' || !Number.isSafeInteger(item.position) || item.position < 1
          || (item.deletedAt !== null && (!Number.isSafeInteger(item.deletedAt) || item.deletedAt < 0))
          || (item.deletionId !== undefined && (item.deletedAt === null || typeof item.deletionId !== 'string' || !validId.test(item.deletionId)))
          || !Number.isSafeInteger(item.size) || item.size < 0 || item.path !== archivePath(item)) {
        invalid('Thông tin của một hoặc nhiều mục bị sai.');
      }
      const entry = entries.get(item.path);
      if (!entry || entry.uncompressedSize !== item.size) invalid(`Thiếu tệp hoặc sai kích thước của “${item.originalName}”.`);
      const storedItem = { ...item, folderId };
      media.set(item.id, storedItem);
      if (item.deletedAt === null) {
        const key = groupKey(storedItem);
        if (!positions.has(key)) positions.set(key, new Set());
        const group = positions.get(key);
        if (group.has(item.position)) invalid('Thứ tự của một ngăn bị trùng.');
        group.add(item.position);
      }
    }
    if (entries.size !== media.size + 1) invalid('ZIP chứa mục ngoài danh sách trong tệp mô tả.');

    for (const group of positions.values()) {
      for (const position of group) {
        if (position > group.size) invalid('Thứ tự của một ngăn bị sai.');
      }
    }
    return { media, folders };
  }

  async function readBackup(file) {
    const { BlobReader, ZipReader } = await loadZip();
    const reader = new ZipReader(new BlobReader(file), zipOptions);
    try {
      let listing;
      try {
        listing = await reader.getEntries();
      } catch {
        invalid('Không mở được tệp ZIP.');
      }

      const entries = new Map();
      for (const entry of listing) {
        if (entry.directory && entry.filename === 'media/') continue;
        if (entry.directory || entry.encrypted || entries.has(entry.filename)) {
          invalid('ZIP có mục trùng, mục được mã hóa hoặc thư mục không đúng.');
        }
        entries.set(entry.filename, entry);
      }

      const manifestEntry = entries.get(manifestName);
      if (!manifestEntry || manifestEntry.uncompressedSize > maxManifestBytes) invalid('Thiếu manifest.json hoặc tệp này quá lớn.');
      const manifestBlob = await readEntry(manifestEntry, 'application/json');
      let manifest;
      try {
        manifest = JSON.parse(await manifestBlob.text());
      } catch {
        invalid('Không đọc được dữ liệu trong manifest.json.');
      }

      const { media, folders } = validateManifest(manifest, entries);
      const records = new Map();
      const batchIds = new Map();
      for (const { id, kind, name, originalName, folderId, starred, position, deletedAt, deletionId, path } of media.values()) {
        const blob = await readEntry(entries.get(path), fileType(kind, originalName));
        const item = { id, kind, name, originalName, folderId, starred, position, deletedAt, blob, fileKey: makeId() };
        if (deletedAt !== null) {
          const key = deletionId ? `${deletedAt}:${deletionId}` : id;
          if (!batchIds.has(key)) batchIds.set(key, makeId());
          item.deletionId = batchIds.get(key);
        }
        records.set(id, item);
      }
      return { records, folders };
    } finally {
      await reader.close();
    }
  }

  globalThis.KhoMedia.backup = { createBackup, readBackup };
})();
