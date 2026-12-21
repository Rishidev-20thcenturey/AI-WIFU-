/**
 * Multi-tier VRM/GLB binary loader and cache:
 * 1. In-memory LRU Map (0ms repeat access / instant avatar switching)
 * 2. Persistent browser CacheStorage (`waifu-vrm-cache-v1`) so 10-15MB models
 *    only download over the network once across reloads
 * 3. In-flight promise deduplication (prevents React StrictMode or rapid clicks
 *    from starting duplicate 14MB+ simultaneous downloads)
 * 4. Single-allocation pre-sized streaming reader + throttled progress updates
 */

const CACHE_NAME = 'waifu-vrm-cache-v2';
const MAX_MEMORY_MODELS = 2;
const DOWNLOAD_TIMEOUT_MS = 45000;
const GLTF_MAGIC = 0x46546c67; // 'glTF'

interface InflightEntry {
  promise: Promise<ArrayBuffer>;
  listeners: Set<(pct: number) => void>;
  lastPct: number;
  subscribers: number;
  abortController: AbortController;
  cancelTimer: ReturnType<typeof setTimeout> | null;
}

const memoryCache = new Map<string, ArrayBuffer>();
const inflightDownloads = new Map<string, InflightEntry>();

function normalizeModelUrl(url: string): string {
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  try {
    const parsed = new URL(url, window.location.origin);
    // Strip legacy cache-busting timestamps if any slipped in
    parsed.searchParams.delete('_t');
    return parsed.origin === window.location.origin
      ? `${parsed.pathname}${parsed.search}`
      : parsed.toString();
  } catch {
    return url;
  }
}

export function isValidGlbBuffer(buffer: ArrayBuffer): boolean {
  if (!buffer || buffer.byteLength < 12) return false;
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);
  return magic === GLTF_MAGIC && version === 2 && declaredLength >= 12 && buffer.byteLength >= declaredLength;
}

function setMemoryCache(key: string, buffer: ArrayBuffer): void {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  }
  memoryCache.set(key, buffer);
  while (memoryCache.size > MAX_MEMORY_MODELS) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) {
      memoryCache.delete(oldestKey);
    } else {
      break;
    }
  }
}

async function readFromDiskCache(cacheKey: string): Promise<ArrayBuffer | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(CACHE_NAME);
    const cachedRes = await cache.match(cacheKey);
    if (!cachedRes) return null;
    const buffer = await cachedRes.arrayBuffer();
    if (!isValidGlbBuffer(buffer)) {
      await cache.delete(cacheKey).catch(() => {});
      return null;
    }
    return buffer;
  } catch {
    return null;
  }
}

async function writeToDiskCache(cacheKey: string, buffer: ArrayBuffer): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  if (!isValidGlbBuffer(buffer)) return;
  try {
    const cache = await window.caches.open(CACHE_NAME);
    const response = new Response(buffer.slice(0), {
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Cache-Control': 'public, max-age=604800',
      },
    });
    await cache.put(cacheKey, response);
  } catch {
    // QuotaExceededError or private browsing: ignore cleanly
  }
}

async function fetchAndStreamGlb(
  url: string,
  entry: InflightEntry
): Promise<ArrayBuffer> {
  const emitProgress = (pct: number) => {
    const clamped = Math.min(78, Math.max(8, Math.round(pct)));
    if (clamped - entry.lastPct >= 3 || clamped === 78) {
      entry.lastPct = clamped;
      entry.listeners.forEach((cb) => cb(clamped));
    }
  };

  // Timeout guard if network stalls silently
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  const resetStallTimer = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      entry.abortController.abort(new Error('3D VRM download timed out'));
    }, DOWNLOAD_TIMEOUT_MS);
  };
  resetStallTimer();

  try {
    const res = await fetch(url, {
      cache: 'default',
      signal: entry.abortController.signal,
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch VRM (${res.status} ${res.statusText})`);
    }

    const contentLength = res.headers.get('content-length');
    const total = contentLength ? parseInt(contentLength, 10) : 0;

    let arrayBuffer: ArrayBuffer;

    if (res.body && total > 0) {
      const reader = res.body.getReader();
      // Pre-allocate exact target buffer to avoid chunk-array + copy doubling RAM
      let target = new Uint8Array(total);
      let loaded = 0;
      let overflowChunks: Uint8Array[] | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        resetStallTimer();

        if (value && value.byteLength > 0) {
          if (!overflowChunks && loaded + value.byteLength <= total) {
            target.set(value, loaded);
            loaded += value.byteLength;
          } else {
            // Defensive fallback if Content-Length header mismatches decompressed stream
            if (!overflowChunks) {
              overflowChunks = [target.subarray(0, loaded)];
            }
            overflowChunks.push(value);
            loaded += value.byteLength;
          }

          emitProgress(8 + (loaded / Math.max(total, loaded)) * 70);
        }
      }

      if (overflowChunks) {
        const combined = new Uint8Array(loaded);
        let offset = 0;
        for (const chunk of overflowChunks) {
          combined.set(chunk, offset);
          offset += chunk.byteLength;
        }
        arrayBuffer = combined.buffer;
      } else {
        arrayBuffer = loaded === total ? target.buffer : target.slice(0, loaded).buffer;
      }
    } else {
      emitProgress(45);
      arrayBuffer = await res.arrayBuffer();
      emitProgress(78);
    }

    if (!isValidGlbBuffer(arrayBuffer)) {
      throw new Error('Downloaded file is not a valid binary glTF / VRM model.');
    }

    return arrayBuffer;
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
  }
}

export interface VrmLoadHandle {
  promise: Promise<ArrayBuffer>;
  cancel: () => void;
}

export function loadVrmBufferCached(
  rawUrl: string,
  onProgress?: (pct: number) => void
): VrmLoadHandle {
  const normalized = normalizeModelUrl(rawUrl);
  const isEphemeral =
    normalized.startsWith('blob:') ||
    normalized.startsWith('data:') ||
    normalized.includes('/__kira_local__/');

  // 1. Synchronous in-memory cache hit
  const memHit = memoryCache.get(normalized);
  if (memHit && isValidGlbBuffer(memHit)) {
    // Move to most-recent in LRU
    setMemoryCache(normalized, memHit);
    onProgress?.(78);
    return {
      promise: Promise.resolve(memHit),
      cancel: () => {},
    };
  }

  let cancelled = false;
  const progressListener = (pct: number) => {
    if (!cancelled) onProgress?.(pct);
  };

  // Ephemeral blob/data URLs bypass CacheStorage
  if (isEphemeral) {
    const controller = new AbortController();
    const promise = (async () => {
      onProgress?.(35);
      const res = await fetch(normalized, { signal: controller.signal });
      if (!res.ok) throw new Error(`Failed to read local VRM (${res.status})`);
      const ab = await res.arrayBuffer();
      if (!isValidGlbBuffer(ab)) {
        throw new Error('Selected file is not a valid binary glTF / VRM model.');
      }
      onProgress?.(78);
      return ab;
    })();
    return {
      promise,
      cancel: () => {
        cancelled = true;
        controller.abort();
      },
    };
  }

  // 2. Deduplicate concurrent requests for the same URL (StrictMode / rapid switch)
  let existing = inflightDownloads.get(normalized);
  if (existing) {
    if (existing.cancelTimer) {
      clearTimeout(existing.cancelTimer);
      existing.cancelTimer = null;
    }
    existing.subscribers += 1;
    existing.listeners.add(progressListener);
    if (existing.lastPct > 8) {
      progressListener(existing.lastPct);
    }
    return {
      promise: existing.promise,
      cancel: () => {
        cancelled = true;
        if (!existing) return;
        existing.listeners.delete(progressListener);
        existing.subscribers = Math.max(0, existing.subscribers - 1);
        if (existing.subscribers === 0 && !existing.cancelTimer) {
          existing.cancelTimer = setTimeout(() => {
            if (existing && existing.subscribers === 0) {
              existing.abortController.abort(new Error('VRM load superseded'));
              inflightDownloads.delete(normalized);
            }
          }, 250);
        }
      },
    };
  }

  const abortController = new AbortController();
  const entry: InflightEntry = {
    promise: Promise.resolve(new ArrayBuffer(0)),
    listeners: new Set([progressListener]),
    lastPct: 8,
    subscribers: 1,
    abortController,
    cancelTimer: null,
  };

  entry.promise = (async () => {
    // 2a. Try persistent CacheStorage first
    const diskHit = await readFromDiskCache(normalized);
    if (diskHit) {
      setMemoryCache(normalized, diskHit);
      entry.lastPct = 78;
      entry.listeners.forEach((cb) => cb(78));
      return diskHit;
    }

    // 2b. Stream from network and populate both RAM & Disk caches
    const downloaded = await fetchAndStreamGlb(normalized, entry);
    setMemoryCache(normalized, downloaded);
    void writeToDiskCache(normalized, downloaded);
    return downloaded;
  })().finally(() => {
    if (entry.cancelTimer) {
      clearTimeout(entry.cancelTimer);
      entry.cancelTimer = null;
    }
    inflightDownloads.delete(normalized);
  });

  inflightDownloads.set(normalized, entry);

  return {
    promise: entry.promise,
    cancel: () => {
      cancelled = true;
      entry.listeners.delete(progressListener);
      entry.subscribers = Math.max(0, entry.subscribers - 1);
      // Grace period (250ms) preserves stream across React StrictMode immediate remount
      if (entry.subscribers === 0 && !entry.cancelTimer) {
        entry.cancelTimer = setTimeout(() => {
          if (entry.subscribers === 0) {
            entry.abortController.abort(new Error('VRM load cancelled'));
            inflightDownloads.delete(normalized);
          }
        }, 250);
      }
    },
  };
}
