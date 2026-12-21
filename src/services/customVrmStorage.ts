const DB_NAME = 'kira-custom-vrm-db';
const DB_VERSION = 1;
const STORE_NAME = 'models';
const CUSTOM_KEY = 'active_custom_vrm';
const SELECTION_KEY = 'KIRA_ACTIVE_VRM_V1';
export const DEFAULT_VRM_URL = '/avatar_c.vrm';
export const ANDROID_LOCAL_CUSTOM_VRM_PATH = '/__kira_local__/custom.vrm';

export interface CustomVrmRecord {
  name: string;
  buffer: ArrayBuffer;
  updatedAt: number;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCustomVrmFile(file: File): Promise<CustomVrmRecord> {
  const buffer = await file.arrayBuffer();
  const record: CustomVrmRecord = {
    name: file.name || 'custom.vrm',
    buffer,
    updatedAt: Date.now(),
  };
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record, CUSTOM_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }
  saveVrmSelection('custom', record.name);
  return record;
}

export async function loadCustomVrmRecord(): Promise<CustomVrmRecord | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(CUSTOM_KEY);
      req.onsuccess = () => {
        const val = req.result as CustomVrmRecord | undefined;
        resolve(val && val.buffer && val.buffer.byteLength > 12 ? val : null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearCustomVrmFile(): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(CUSTOM_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }
  saveVrmSelection(DEFAULT_VRM_URL, null);
}

export function saveVrmSelection(selection: string, customName?: string | null): void {
  try {
    localStorage.setItem(SELECTION_KEY, JSON.stringify({ selection, customName: customName || null }));
  } catch {
    // ignore storage quota errors
  }
}

export function loadVrmSelection(): { selection: string; customName: string | null } {
  try {
    const raw = localStorage.getItem(SELECTION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.selection === 'string') {
        return {
          selection: parsed.selection,
          customName: typeof parsed.customName === 'string' ? parsed.customName : null,
        };
      }
    }
  } catch {
    // ignore
  }
  return { selection: DEFAULT_VRM_URL, customName: null };
}
