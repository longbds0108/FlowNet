/**
 * Last good snapshot, kept in IndexedDB on this device. On the next visit the
 * app shows it at once, labelled with its ledger, while the live sync runs;
 * writes stay paused until that sync has finished. Structured clone keeps the
 * Maps and bigints of a Snapshot as they are.
 *
 * Every call is best effort: a browser without IndexedDB, a private window that
 * refuses it, or a slow open simply means no cached copy.
 */
import { DEPLOYMENT } from './config'
import type { Snapshot } from './chain'

const DB = 'flownet'
const STORE = 'snapshots'
const VERSION = 1
/** Bump when the Snapshot shape changes: older copies are then ignored. */
const SHAPE = 2
const KEY = `${DEPLOYMENT.network_passphrase}|${DEPLOYMENT.flownet_contract_id}`
const OPEN_TIMEOUT_MS = 400

interface Stored {
  shape: number
  snap: Snapshot
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    const timer = setTimeout(() => resolve(null), OPEN_TIMEOUT_MS)
    try {
      const req = indexedDB.open(DB, VERSION)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE)
      req.onsuccess = () => {
        clearTimeout(timer)
        resolve(req.result)
      }
      req.onerror = () => {
        clearTimeout(timer)
        resolve(null)
      }
    } catch {
      clearTimeout(timer)
      resolve(null)
    }
  })
  return dbPromise
}

export async function readCachedSnapshot(): Promise<Snapshot | null> {
  const db = await open()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY)
      req.onsuccess = () => {
        const v = req.result as Stored | undefined
        resolve(v && v.shape === SHAPE ? v.snap : null)
      }
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function saveSnapshot(snap: Snapshot): Promise<void> {
  const db = await open()
  if (!db) return
  try {
    const value: Stored = { shape: SHAPE, snap }
    db.transaction(STORE, 'readwrite').objectStore(STORE).put(value, KEY)
  } catch {
    /* quota or a closed database: the next visit syncs from scratch */
  }
}
