import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { authorize } from './groq-key-store.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const DB_FILE = process.env.GLOBALITI_DB_FILE
  ? path.resolve(process.env.GLOBALITI_DB_FILE)
  : (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME)
    ? path.resolve('/tmp', 'store.db')
    : path.resolve(__dirname, '../.globaliti/store.db')

export const BACKUP_DIR = path.resolve(path.dirname(DB_FILE), 'backups')

export const DAY_NAMES = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
]

export const DEFAULT_PRODUCTS = [
  { id: 'p1', barcode: '8990000000010', name: 'Matcha Cup', price: 8000, stock: 24, active: true, image: '/products/histeria-matcha.webp' },
  { id: 'p2', barcode: '8990000000027', name: 'Vanilla Cone', price: 6000, stock: 18, active: true, image: '/products/vanilla.webp' },
  { id: 'p3', barcode: '8990000000034', name: 'Cokelat Stick', price: 5000, stock: 32, active: true, image: '/products/chocolate.webp' },
  { id: 'p4', barcode: '8990000000041', name: 'Strawberry Cup', price: 8000, stock: 11, active: true, image: '/products/strawberry-sundae.webp' },
  { id: 'p5', barcode: '8990000000058', name: 'Aice Chocolate Sundae', price: 8000, stock: 20, active: true, image: '/products/chocolate-sundae.webp' },
  { id: 'p6', barcode: '8990000000065', name: 'Aice Choco Meets Oats', price: 5000, stock: 25, active: true, image: '/products/choco-meets-oats.webp' },
  { id: 'p7', barcode: '8990000000072', name: 'Aice Coffee Crispy', price: 5000, stock: 22, active: true, image: '/products/cofee-crispy.webp' },
  { id: 'p8', barcode: '8990000000089', name: 'Aice Coklat 2 Colors', price: 3000, stock: 30, active: true, image: '/products/coklat-2-colors.webp' },
  { id: 'p9', barcode: '8990000000096', name: 'Aice Durian Asli', price: 10000, stock: 15, active: true, image: '/products/durian.webp' },
  { id: 'p10', barcode: '8990000000102', name: 'Aice Durian Cup', price: 12000, stock: 12, active: true, image: '/products/durian-cupp.webp' },
  { id: 'p11', barcode: '8990000000119', name: 'Aice Fruizzy', price: 4000, stock: 28, active: true, image: '/products/fruizzy.webp' },
  { id: 'p12', barcode: '8990000000126', name: 'Aice Histeria Vanilla', price: 8000, stock: 18, active: true, image: '/products/histeria.webp' },
  { id: 'p13', barcode: '8990000000133', name: 'Aice Klepon', price: 4000, stock: 24, active: true, image: '/products/klepon.webp' },
  { id: 'p14', barcode: '8990000000140', name: 'Aice Mango Stick', price: 4000, stock: 25, active: true, image: '/products/mango.webp' },
  { id: 'p15', barcode: '8990000000157', name: 'Aice Mango Hi-C', price: 4000, stock: 20, active: true, image: '/products/mango-hi-c-tanpa-fifa.webp' },
  { id: 'p16', barcode: '8990000000164', name: 'Aice Mango Slush Low Fat', price: 8000, stock: 16, active: true, image: '/products/mango-slush.webp' },
  { id: 'p17', barcode: '8990000000171', name: 'Aice Milk Melon', price: 4000, stock: 26, active: true, image: '/products/milk-melon-2.webp' },
  { id: 'p18', barcode: '8990000000188', name: 'Aice Milk Tea Boba', price: 6000, stock: 20, active: true, image: '/products/milktea-boba.webp' },
  { id: 'p19', barcode: '8990000000195', name: 'Aice Mochi Milk Tea', price: 4500, stock: 30, active: true, image: '/products/mochi-milk-tea.webp' },
  { id: 'p20', barcode: '8990000000201', name: 'Aice Nanas Stick', price: 3000, stock: 35, active: true, image: '/products/nanas.webp' },
  { id: 'p21', barcode: '8990000000218', name: 'Aice Sweet Peach', price: 4000, stock: 22, active: true, image: '/products/peach.webp' },
  { id: 'p22', barcode: '8990000000225', name: 'Aice Semangka', price: 3000, stock: 40, active: true, image: '/products/semangka-kemasan.webp' },
  { id: 'p23', barcode: '8990000000232', name: 'Aice Sesame Choco Crispy', price: 5000, stock: 18, active: true, image: '/products/sesame-choco-crispy.webp' },
  { id: 'p24', barcode: '8990000000249', name: 'Aice Shine Muscat', price: 4000, stock: 25, active: true, image: '/products/shine-muscat.png' },
  { id: 'p25', barcode: '8990000000256', name: 'Aice Jagung Sweet Corn', price: 4000, stock: 35, active: true, image: '/products/sweetcorn.webp' },
  { id: 'p26', barcode: '8990000000263', name: 'Aice Taro Crispy', price: 5000, stock: 20, active: true, image: '/products/taro-crispy-3.webp' },
  { id: 'p27', barcode: '8990000000270', name: 'Aice Vanilla Chocolate Cup', price: 7000, stock: 18, active: true, image: '/products/vanilla-chocolate-cup.webp' },
  { id: 'p28', barcode: '8990000000287', name: 'Aice Crispy Balls', price: 6000, stock: 24, active: true, image: '/products/aice-crispy-balls.webp' },
  { id: 'p29', barcode: '8990000000294', name: 'Aice Durian Crispy', price: 10000, stock: 15, active: true, image: '/products/aice-durian.webp' },
  { id: 'p30', barcode: '8990000000300', name: 'Aice Jeruk Stick', price: 3000, stock: 30, active: true, image: '/products/aice-jeruk.webp' },
  { id: 'p31', barcode: '8990000000317', name: 'Aice Miki-Miki', price: 3000, stock: 35, active: true, image: '/products/aice-miki-miki.webp' },
  { id: 'p32', barcode: '8990000000324', name: 'Aice Susu Segar Milk', price: 3000, stock: 28, active: true, image: '/products/aice-milk.webp' },
  { id: 'p33', barcode: '8990000000331', name: 'Aice Mung Bean (Kacang Hijau)', price: 4000, stock: 25, active: true, image: '/products/aice-moong-bean.webp' },
  { id: 'p34', barcode: '8990000000348', name: 'Aice Banana Crispy', price: 5000, stock: 22, active: true, image: '/products/banana.webp' },
  { id: 'p35', barcode: '8990000000355', name: 'Aice Blueberry Cookies', price: 5000, stock: 20, active: true, image: '/products/blueberry-cookies.webp' },
  { id: 'p36', barcode: '8990000000362', name: 'Aice Choco Crispy Stick', price: 5000, stock: 25, active: true, image: '/products/choco-crispy.webp' },
]

export const DEFAULT_SALES = []

export const DEFAULT_EXPENSES = []

const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024 // 10MB maximum JSON payload
const MAX_SMALL_PAYLOAD_BYTES = 64 * 1024 // 64KB maximum for non-image/non-snapshot JSON endpoints
const MAX_EXPENSE_LABEL_LENGTH = 120
const MAX_PRODUCT_NAME_LENGTH = 200
const MAX_PRODUCT_BARCODE_LENGTH = 100
const ALLOWED_META_KEYS = new Set(['profile', 'paymentHotkeys', 'deletedProductIds'])
const ALLOWED_PROFILE_KEYS = new Set([
  'unitName',
  'schoolName',
  'foundationName',
  'address',
  'phone',
  'email',
  'website',
  'openingCash',
  'costRatioPercent',
])

let dbInstance = null

export function getDb() {
  if (dbInstance) return dbInstance
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true })
  const db = new DatabaseSync(DB_FILE)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec('PRAGMA busy_timeout = 5000;')
  initSchema(db)
  dbInstance = db
  return db
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      barcode TEXT NOT NULL,
      barcode_generated INTEGER NOT NULL DEFAULT 0,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      stock INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      image TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      total INTEGER NOT NULL,
      payment TEXT NOT NULL,
      sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      price INTEGER NOT NULL,
      stock_after INTEGER
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      amount INTEGER NOT NULL,
      date TEXT NOT NULL,
      sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
    CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
  `)

  try {
    db.exec('ALTER TABLE products DROP COLUMN reorder_point;')
  } catch {
    // Kolom sudah tidak ada pada skema baru
  }

  const row = db.prepare('SELECT count(*) as count FROM products').get()
  if ((row?.count ?? 0) === 0) {
    saveStoreDataInternal(db, {
      products: DEFAULT_PRODUCTS,
      sales: DEFAULT_SALES,
      expenses: DEFAULT_EXPENSES,
    })
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '1')
  }
  const revRow = db.prepare('SELECT value FROM app_meta WHERE key = ?').get('store_rev')
  if (!revRow) {
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('store_rev', '1')
  }
}

const sseClients = new Set()
let sseHeartbeatTimer = null

function ensureSseHeartbeat() {
  if (sseHeartbeatTimer) return
  sseHeartbeatTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': ping\n\n')
      } catch {
        sseClients.delete(client)
      }
    }
    if (sseClients.size === 0 && sseHeartbeatTimer) {
      clearInterval(sseHeartbeatTimer)
      sseHeartbeatTimer = null
    }
  }, 25_000)
  sseHeartbeatTimer.unref()
}

export function closeAllSseStreams() {
  if (sseHeartbeatTimer) {
    clearInterval(sseHeartbeatTimer)
    sseHeartbeatTimer = null
  }
  for (const client of sseClients) {
    try {
      client.end()
    } catch {}
  }
  sseClients.clear()
}

function emitStoreChange({ rev, scope = 'full', clientId = '' }) {
  const payload = JSON.stringify({ rev, scope, clientId: clientId || '', ts: Date.now() })
  const frame = `event: change\ndata: ${payload}\n\n`
  for (const client of sseClients) {
    try {
      client.write(frame)
    } catch {
      sseClients.delete(client)
    }
  }
}

export function getStoreRev() {
  const db = getDb()
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get('store_rev')
  const parsed = Number(row?.value)
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1
}

function bumpStoreRev(db) {
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get('store_rev')
  const current = Number(row?.value)
  const next = (Number.isFinite(current) && current >= 1 ? Math.floor(current) : 1) + 1
  db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('store_rev', String(next))
  return next
}

function safeRollback(db) {
  try {
    db.exec('ROLLBACK')
  } catch {}
}

function readMetaJson(db, key, fallback) {
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key)
  if (!row) return fallback
  try {
    return JSON.parse(row.value)
  } catch {
    return fallback
  }
}

function writeMetaJson(db, key, value) {
  db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run(key, JSON.stringify(value))
}

function formatProductRow(p) {
  return {
    id: p.id,
    barcode: p.barcode,
    barcodeGenerated: Boolean(p.barcode_generated),
    name: p.name,
    price: Number(p.price),
    stock: Number(p.stock),
    active: Boolean(p.active),
    image: p.image || undefined,
  }
}

function nextSaleIdInDb(db) {
  const rows = db.prepare('SELECT id FROM sales').all()
  let maxNum = 0
  for (const row of rows) {
    const num = Number(String(row.id || '').replace(/\D/g, '')) || 0
    if (num > maxNum) maxNum = num
  }
  return `TRX-${String(maxNum + 1).padStart(4, '0')}`
}

function makeConflictError(message, extra = {}) {
  const err = new Error(message)
  err.status = 409
  Object.assign(err, extra)
  return err
}

function makeBadRequestError(message) {
  const err = new Error(message)
  err.status = 400
  return err
}

function makeNotFoundError(message) {
  const err = new Error(message)
  err.status = 404
  return err
}

function makeHttpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

function parseIsoDate(raw, fieldLabel = 'Tanggal') {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw makeBadRequestError(`${fieldLabel} harus berformat YYYY-MM-DD`)
  }
  const [y, m, d] = raw.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw makeBadRequestError(`${fieldLabel} tidak valid`)
  }
  return raw
}

function parseTimeString(raw) {
  if (typeof raw !== 'string' || !/^\d{1,2}[:.]\d{2}(?:[:.]\d{2})?$/.test(raw.trim())) {
    throw makeBadRequestError('Format waktu transaksi tidak valid')
  }
  return raw.trim().slice(0, 8)
}

function parseRequiredString(raw, fieldLabel, maxLength) {
  if (typeof raw !== 'string') {
    throw makeBadRequestError(`${fieldLabel} wajib berupa teks`)
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    throw makeBadRequestError(`${fieldLabel} wajib diisi`)
  }
  if (trimmed.length > maxLength) {
    throw makeBadRequestError(`${fieldLabel} maksimal ${maxLength} karakter`)
  }
  return trimmed
}

function localDateStr(date = new Date()) {
  const d = typeof date === 'string' ? new Date(date) : date
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function isDbEmpty() {
  const db = getDb()
  const seedMeta = db.prepare('SELECT value FROM app_meta WHERE key = ?').get('is_default_seed')
  if (seedMeta?.value === '0') return false
  const row = db.prepare('SELECT count(*) as count FROM products').get()
  return (row?.count ?? 0) === 0
}

export function isDefaultSeed() {
  const db = getDb()
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get('is_default_seed')
  return row?.value === '1'
}

export function getStoreData() {
  const db = getDb()
  const products = db.prepare('SELECT * FROM products ORDER BY sort_order ASC, name ASC').all().map(p => ({
    id: p.id,
    barcode: p.barcode,
    barcodeGenerated: Boolean(p.barcode_generated),
    name: p.name,
    price: Number(p.price),
    stock: Number(p.stock),
    active: Boolean(p.active),
    image: p.image || undefined,
  }))

  const numericSaleId = (id) => Number(String(id || '').replace(/\D/g, '')) || 0
  const rawSales = db.prepare('SELECT * FROM sales ORDER BY date DESC, time DESC').all()
    .sort((a, b) =>
      String(b.date || '').localeCompare(String(a.date || '')) ||
      numericSaleId(b.id) - numericSaleId(a.id) ||
      String(b.time || '').localeCompare(String(a.time || '')) ||
      String(b.id || '').localeCompare(String(a.id || ''))
    )
  const itemsStmt = db.prepare('SELECT product_id, quantity, price, stock_after FROM sale_items WHERE sale_id = ?')

  const sales = rawSales.map(s => {
    const items = itemsStmt.all(s.id).map(i => ({
      productId: i.product_id,
      quantity: Number(i.quantity),
      price: Number(i.price),
      ...(i.stock_after != null ? { stockAfter: Number(i.stock_after) } : {}),
    }))
    return {
      id: s.id,
      date: s.date,
      time: s.time,
      total: Number(s.total),
      payment: s.payment,
      sample: Boolean(s.sample),
      items,
    }
  })

  const expenses = db.prepare('SELECT * FROM expenses ORDER BY date DESC').all().map(e => ({
    id: e.id,
    label: e.label,
    amount: Number(e.amount),
    date: e.date,
    sample: Boolean(e.sample),
  }))

  const metaRows = db.prepare('SELECT key, value FROM app_meta').all()
  const meta = {}
  for (const row of metaRows) {
    try {
      meta[row.key] = JSON.parse(row.value)
    } catch {
      meta[row.key] = row.value
    }
  }

  return {
    products,
    sales,
    expenses,
    aiMessages: meta.aiMessages || [],
    paymentHotkeys: meta.paymentHotkeys || undefined,
    profile: meta.profile || undefined,
    deletedProductIds: meta.deletedProductIds || [],
    rev: Number.isFinite(Number(meta.store_rev)) ? Math.floor(Number(meta.store_rev)) : 1,
  }
}

function saveStoreDataInternal(db, data) {
  db.exec('BEGIN TRANSACTION')
  try {
    if (Array.isArray(data.products)) {
      const upsertProduct = db.prepare(`
        INSERT INTO products (id, barcode, barcode_generated, name, price, stock, active, image, sort_order)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          barcode = excluded.barcode,
          barcode_generated = excluded.barcode_generated,
          name = excluded.name,
          price = excluded.price,
          stock = excluded.stock,
          active = excluded.active,
          image = excluded.image,
          sort_order = excluded.sort_order
      `)

      const productIds = new Set()
      data.products.forEach((p, idx) => {
        if (!p || typeof p.id !== 'string') return
        const cleanId = p.id.slice(0, 64)
        productIds.add(cleanId)
        upsertProduct.run(
          cleanId,
          String(p.barcode || '').slice(0, 100),
          p.barcodeGenerated ? 1 : 0,
          String(p.name || '').slice(0, 200),
          Math.max(0, Math.round(Number(p.price) || 0)),
          Math.max(0, Math.round(Number(p.stock) || 0)),
          p.active !== false ? 1 : 0,
          typeof p.image === 'string' ? p.image : null,
          idx
        )
      })

      if (data.products.length === 0) {
        db.exec('DELETE FROM products')
      } else if (productIds.size > 0) {
        const allExisting = db.prepare('SELECT id FROM products').all().map(r => r.id)
        const toDelete = allExisting.filter(id => !productIds.has(id))
        if (toDelete.length > 0) {
          const delStmt = db.prepare('DELETE FROM products WHERE id = ?')
          for (const id of toDelete) delStmt.run(id)
        }
      }
    }

    if (Array.isArray(data.sales)) {
      const insertSale = db.prepare(`
        INSERT INTO sales (id, date, time, total, payment, sample)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          date = excluded.date,
          time = excluded.time,
          total = excluded.total,
          payment = excluded.payment,
          sample = excluded.sample
      `)
      const deleteItems = db.prepare('DELETE FROM sale_items WHERE sale_id = ?')
      const insertItem = db.prepare(`
        INSERT INTO sale_items (sale_id, product_id, quantity, price, stock_after)
        VALUES (?, ?, ?, ?, ?)
      `)

      const saleIds = new Set()
      for (const s of data.sales) {
        if (!s || typeof s.id !== 'string') continue
        const cleanSaleId = s.id.slice(0, 64)
        saleIds.add(cleanSaleId)
        insertSale.run(
          cleanSaleId,
          String(s.date || localDateStr()).slice(0, 10),
          String(s.time || '00:00').slice(0, 8),
          Math.max(0, Math.round(Number(s.total) || 0)),
          s.payment === 'QRIS' ? 'QRIS' : 'Tunai',
          s.sample ? 1 : 0
        )
        deleteItems.run(cleanSaleId)
        if (Array.isArray(s.items)) {
          for (const item of s.items) {
            if (!item || !item.productId) continue
            insertItem.run(
              cleanSaleId,
              String(item.productId).slice(0, 64),
              Math.max(1, Math.round(Number(item.quantity) || 1)),
              Math.max(0, Math.round(Number(item.price) || 0)),
              item.stockAfter != null ? Math.round(Number(item.stockAfter)) : null
            )
          }
        }
      }

      const existingSales = db.prepare('SELECT id FROM sales').all().map(r => r.id)
      const toDeleteSales = existingSales.filter(id => !saleIds.has(id))
      if (toDeleteSales.length > 0) {
        const delSaleStmt = db.prepare('DELETE FROM sales WHERE id = ?')
        for (const id of toDeleteSales) delSaleStmt.run(id)
      }
    }

    if (Array.isArray(data.expenses)) {
      const insertExpense = db.prepare(`
        INSERT INTO expenses (id, label, amount, date, sample)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          label = excluded.label,
          amount = excluded.amount,
          date = excluded.date,
          sample = excluded.sample
      `)
      const expenseIds = new Set()
      for (const e of data.expenses) {
        if (!e || typeof e.id !== 'string') continue
        const cleanExpId = e.id.slice(0, 64)
        expenseIds.add(cleanExpId)
        insertExpense.run(
          cleanExpId,
          String(e.label || '').slice(0, 200),
          Math.max(0, Math.round(Number(e.amount) || 0)),
          String(e.date || localDateStr()).slice(0, 10),
          e.sample ? 1 : 0
        )
      }

      const existingExpenses = db.prepare('SELECT id FROM expenses').all().map(r => r.id)
      const toDeleteExpenses = existingExpenses.filter(id => !expenseIds.has(id))
      if (toDeleteExpenses.length > 0) {
        const delExpStmt = db.prepare('DELETE FROM expenses WHERE id = ?')
        for (const id of toDeleteExpenses) delExpStmt.run(id)
      }
    }

    const setMeta = db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)')
    if (data.profile) setMeta.run('profile', JSON.stringify(data.profile))
    if (data.paymentHotkeys) setMeta.run('paymentHotkeys', JSON.stringify(data.paymentHotkeys))
    if (data.deletedProductIds) setMeta.run('deletedProductIds', JSON.stringify(data.deletedProductIds))
    if (data.aiMessages) setMeta.run('aiMessages', JSON.stringify(data.aiMessages))
    setMeta.run('is_default_seed', '0')
    const rev = bumpStoreRev(db)

    db.exec('COMMIT')
    return { ok: true, rev }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function saveStoreData(data, { expectedRev = null, clientId = '' } = {}) {
  const db = getDb()
  if (expectedRev != null) {
    const currentRev = getStoreRev()
    if (Number(expectedRev) !== currentRev) {
      throw makeConflictError('Data di server telah diperbarui oleh komputer lain. Memuat ulang data terbaru.', {
        code: 'REV_CONFLICT',
        rev: currentRev,
      })
    }
  }
  const result = saveStoreDataInternal(db, data)
  try {
    performDailyBackup()
  } catch {}
  emitStoreChange({ rev: result.rev, scope: 'full', clientId })
  return result
}

export function createSaleAtomic(payload, clientId = '') {
  const db = getDb()
  const rawItems = Array.isArray(payload?.items) ? payload.items : []
  if (rawItems.length === 0) throw makeBadRequestError('Keranjang kosong')
  const payment = payload?.payment
  if (payment !== 'Tunai' && payment !== 'QRIS') {
    throw makeBadRequestError('Metode pembayaran harus Tunai atau QRIS')
  }
  const now = new Date()
  const date = payload?.date !== undefined ? parseIsoDate(payload.date, 'Tanggal transaksi') : localDateStr(now)
  const time = payload?.time !== undefined
    ? parseTimeString(payload.time)
    : now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

  // Gabungkan item duplikat untuk produk yang sama agar cek stok akurat
  const mergedMap = new Map()
  for (const item of rawItems) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw makeBadRequestError('Item transaksi tidak valid')
    }
    const productId = typeof item.productId === 'string' ? item.productId.trim() : ''
    if (!productId || productId.length > 64) {
      throw makeBadRequestError('Item transaksi tidak valid')
    }
    const quantity = parseIntInRange(item.quantity, 'Jumlah item', 1, 10000)
    const suppliedPrice = item.price !== undefined && item.price !== null
      ? parseIntInRange(item.price, 'Harga item', 0, 1_000_000_000)
      : null
    const existing = mergedMap.get(productId)
    if (existing) {
      existing.quantity += quantity
      if (suppliedPrice !== null) existing.suppliedPrices.push(suppliedPrice)
    } else {
      mergedMap.set(productId, {
        productId,
        quantity,
        suppliedPrices: suppliedPrice !== null ? [suppliedPrice] : [],
      })
    }
  }

  db.exec('BEGIN IMMEDIATE')
  try {
    const getProd = db.prepare('SELECT * FROM products WHERE id = ?')
    const updateStock = db.prepare('UPDATE products SET stock = ? WHERE id = ?')
    const itemsWithStock = []
    const updatedProducts = []
    let total = 0

    for (const entry of mergedMap.values()) {
      const prod = getProd.get(entry.productId)
      if (!prod) {
        throw makeConflictError('Produk sudah dihapus atau tidak ditemukan di server', {
          code: 'PRODUCT_MISSING',
          productId: entry.productId,
        })
      }
      const catalogPrice = Math.max(0, Math.round(Number(prod.price) || 0))
      if (entry.suppliedPrices.some((p) => p !== catalogPrice)) {
        throw makeConflictError(`Harga ${prod.name} tidak sesuai dengan katalog server. Muat ulang keranjang sebelum membayar.`, {
          code: 'PRICE_MISMATCH',
          productId: prod.id,
        })
      }
      const currentStock = Number(prod.stock)
      if (currentStock < entry.quantity) {
        throw makeConflictError(`Stok ${prod.name} tidak mencukupi (tersisa ${currentStock})`, {
          code: 'INSUFFICIENT_STOCK',
          productId: prod.id,
          available: currentStock,
        })
      }
      const nextStock = currentStock - entry.quantity
      updateStock.run(nextStock, prod.id)
      itemsWithStock.push({
        productId: prod.id,
        quantity: entry.quantity,
        price: catalogPrice,
        stockAfter: nextStock,
      })
      updatedProducts.push(formatProductRow({ ...prod, stock: nextStock }))
      total += catalogPrice * entry.quantity
    }

    const saleId = nextSaleIdInDb(db)

    db.prepare(`
      INSERT INTO sales (id, date, time, total, payment, sample)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(saleId, date, time, total, payment)

    const insertItem = db.prepare(`
      INSERT INTO sale_items (sale_id, product_id, quantity, price, stock_after)
      VALUES (?, ?, ?, ?, ?)
    `)
    for (const item of itemsWithStock) {
      insertItem.run(saleId, item.productId, item.quantity, item.price, item.stockAfter)
    }

    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')

    const sale = { id: saleId, date, time, total, payment, sample: false, items: itemsWithStock }
    try {
      performDailyBackup()
    } catch {}
    emitStoreChange({ rev, scope: 'sales', clientId })
    return { ok: true, rev, sale, products: updatedProducts }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function updateSaleAtomic(saleId, payload, clientId = '') {
  const db = getDb()
  const cleanSaleId = parseRequiredString(saleId, 'ID nota', 64)
  const hasPayment = payload?.payment !== undefined
  const hasDate = payload?.date !== undefined
  const rawUpdates = payload?.itemUpdates !== undefined ? payload.itemUpdates : undefined
  if (!hasPayment && !hasDate && rawUpdates === undefined) {
    throw makeBadRequestError('Tidak ada perubahan nota yang dikirim')
  }
  if (hasPayment && payload.payment !== 'Tunai' && payload.payment !== 'QRIS') {
    throw makeBadRequestError('Metode pembayaran harus Tunai atau QRIS')
  }
  const nextDate = hasDate ? parseIsoDate(payload.date, 'Tanggal transaksi') : null

  const updateMap = new Map()
  if (rawUpdates !== undefined) {
    if (!Array.isArray(rawUpdates) || rawUpdates.length === 0) {
      throw makeBadRequestError('Daftar perubahan item nota tidak valid')
    }
    for (const entry of rawUpdates) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw makeBadRequestError('Item perubahan nota tidak valid')
      }
      const productId = parseRequiredString(entry.productId, 'ID produk', 64)
      const quantity = parseIntInRange(entry.quantity, 'Jumlah item', 0, 10000)
      updateMap.set(productId, quantity)
    }
  }

  db.exec('BEGIN IMMEDIATE')
  try {
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(cleanSaleId)
    if (!sale) throw makeNotFoundError('Nota tidak ditemukan')

    const existingItems = db.prepare('SELECT id, product_id, quantity, price, stock_after FROM sale_items WHERE sale_id = ?').all(cleanSaleId)
    const existingByProduct = new Map(existingItems.map((i) => [i.product_id, i]))
    const getProd = db.prepare('SELECT * FROM products WHERE id = ?')
    const updateStock = db.prepare('UPDATE products SET stock = ? WHERE id = ?')
    const updatedProductsMap = new Map()

    for (const [productId, newQty] of updateMap.entries()) {
      const existing = existingByProduct.get(productId)
      const oldQty = existing ? Number(existing.quantity) : 0
      const qtyDiff = newQty - oldQty

      if (qtyDiff === 0 && existing) continue

      const prod = getProd.get(productId)
      if (!prod && !existing) {
        throw makeConflictError('Produk tidak ditemukan di katalog server', {
          code: 'PRODUCT_MISSING',
          productId,
        })
      }

      let nextProdStock = null
      if (prod && qtyDiff !== 0) {
        const currentStock = Number(prod.stock)
        nextProdStock = currentStock - qtyDiff
        if (nextProdStock < 0) {
          throw makeConflictError(`Stok ${prod.name} tidak mencukupi (tersisa ${currentStock})`, {
            code: 'INSUFFICIENT_STOCK',
            productId,
            available: currentStock,
          })
        }
        updateStock.run(nextProdStock, productId)
        updatedProductsMap.set(productId, formatProductRow({ ...prod, stock: nextProdStock }))
      }

      if (existing) {
        if (newQty <= 0) {
          db.prepare('DELETE FROM sale_items WHERE id = ?').run(existing.id)
        } else {
          const nextStockAfter = existing.stock_after != null
            ? Math.max(0, Number(existing.stock_after) - qtyDiff)
            : nextProdStock
          db.prepare('UPDATE sale_items SET quantity = ?, stock_after = ? WHERE id = ?').run(newQty, nextStockAfter, existing.id)
        }
      } else if (newQty > 0) {
        const catalogPrice = Math.max(0, Math.round(Number(prod.price) || 0))
        db.prepare(`
          INSERT INTO sale_items (sale_id, product_id, quantity, price, stock_after)
          VALUES (?, ?, ?, ?, ?)
        `).run(cleanSaleId, productId, newQty, catalogPrice, nextProdStock)
      }
    }

    const nextItems = db.prepare('SELECT product_id, quantity, price, stock_after FROM sale_items WHERE sale_id = ?').all(cleanSaleId)
    let deletedSale = false
    let updatedSale = null

    if (nextItems.length === 0) {
      db.prepare('DELETE FROM sales WHERE id = ?').run(cleanSaleId)
      deletedSale = true
    } else {
      const nextPayment = hasPayment ? payload.payment : sale.payment
      const finalDate = nextDate ?? sale.date
      const newTotal = nextItems.reduce((sum, it) => sum + Number(it.price) * Number(it.quantity), 0)
      db.prepare('UPDATE sales SET total = ?, payment = ?, date = ? WHERE id = ?').run(newTotal, nextPayment, finalDate, cleanSaleId)
      updatedSale = {
        id: sale.id,
        date: finalDate,
        time: sale.time,
        total: newTotal,
        payment: nextPayment,
        sample: Boolean(sale.sample),
        items: nextItems.map((it) => ({
          productId: it.product_id,
          quantity: Number(it.quantity),
          price: Number(it.price),
          ...(it.stock_after != null ? { stockAfter: Number(it.stock_after) } : {}),
        })),
      }
    }

    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    try {
      performDailyBackup()
    } catch {}
    emitStoreChange({ rev, scope: 'sales', clientId })
    return {
      ok: true,
      rev,
      saleId: cleanSaleId,
      deletedSale,
      sale: updatedSale,
      products: [...updatedProductsMap.values()],
    }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function cancelSaleItemAtomic(saleId, productId, cancelQty, clientId = '') {
  const db = getDb()
  const cleanSaleId = parseRequiredString(saleId, 'ID nota', 64)
  const cleanProductId = parseRequiredString(productId, 'ID produk', 64)
  const requestedQty = parseIntInRange(cancelQty, 'Jumlah pembatalan', 1, 10000)

  db.exec('BEGIN IMMEDIATE')
  try {
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(cleanSaleId)
    if (!sale) throw makeNotFoundError('Nota tidak ditemukan atau sudah dibatalkan')

    const items = db.prepare('SELECT id, product_id, quantity, price, stock_after FROM sale_items WHERE sale_id = ?').all(cleanSaleId)
    const targetItem = items.find((i) => i.product_id === cleanProductId)
    if (!targetItem) throw makeNotFoundError('Item tidak ditemukan di nota ini')

    const actualQty = Math.min(Number(targetItem.quantity), requestedQty)
    const refundAmount = Number(targetItem.price) * actualQty
    const remainingQty = Number(targetItem.quantity) - actualQty

    // Kembalikan stok produk jika produk masih ada
    const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(cleanProductId)
    let updatedProduct = null
    if (prod) {
      const nextStock = Number(prod.stock) + actualQty
      db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(nextStock, cleanProductId)
      updatedProduct = formatProductRow({ ...prod, stock: nextStock })
    }

    if (remainingQty > 0) {
      db.prepare('UPDATE sale_items SET quantity = ? WHERE id = ?').run(remainingQty, targetItem.id)
    } else {
      db.prepare('DELETE FROM sale_items WHERE id = ?').run(targetItem.id)
    }

    const nextItems = db.prepare('SELECT product_id, quantity, price, stock_after FROM sale_items WHERE sale_id = ?').all(cleanSaleId)
    let deletedSale = false
    let updatedSale = null
    if (nextItems.length === 0) {
      db.prepare('DELETE FROM sales WHERE id = ?').run(cleanSaleId)
      deletedSale = true
    } else {
      const newTotal = nextItems.reduce((sum, it) => sum + Number(it.price) * Number(it.quantity), 0)
      db.prepare('UPDATE sales SET total = ? WHERE id = ?').run(newTotal, cleanSaleId)
      updatedSale = {
        id: sale.id,
        date: sale.date,
        time: sale.time,
        total: newTotal,
        payment: sale.payment,
        sample: Boolean(sale.sample),
        items: nextItems.map((it) => ({
          productId: it.product_id,
          quantity: Number(it.quantity),
          price: Number(it.price),
          ...(it.stock_after != null ? { stockAfter: Number(it.stock_after) } : {}),
        })),
      }
    }

    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'sales', clientId })
    return {
      ok: true,
      rev,
      saleId: cleanSaleId,
      productId: cleanProductId,
      productName: prod?.name || 'Produk',
      cancelledQty: actualQty,
      refundAmount,
      deletedSale,
      sale: updatedSale,
      product: updatedProduct,
    }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

function parseIntInRange(raw, fieldLabel, min = 0, max = 1_000_000_000) {
  if (raw === null || raw === undefined || typeof raw === 'boolean' || typeof raw === 'object') {
    throw makeBadRequestError(`${fieldLabel} tidak valid`)
  }
  if (typeof raw === 'string' && raw.trim() === '') {
    throw makeBadRequestError(`${fieldLabel} wajib diisi`)
  }
  const num = Number(raw)
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < min || num > max) {
    throw makeBadRequestError(`${fieldLabel} harus berupa angka bulat antara ${min} dan ${max}`)
  }
  return num
}

export function createProductAtomic(payload, clientId = '') {
  const db = getDb()
  const name = parseRequiredString(payload?.name, 'Nama produk', MAX_PRODUCT_NAME_LENGTH)
  const barcode = parseRequiredString(payload?.barcode, 'Barcode produk', MAX_PRODUCT_BARCODE_LENGTH)
  const price = parseIntInRange(payload?.price, 'Harga jual', 0, 1_000_000_000)
  const stock = parseIntInRange(payload?.stock, 'Stok awal', 0, 1_000_000_000)
  const id = typeof payload?.id === 'string' && payload.id.trim()
    ? payload.id.trim().slice(0, 64)
    : `p${Date.now()}-${Math.floor(Math.random() * 1000)}`
  if (payload?.active !== undefined && typeof payload.active !== 'boolean') {
    throw makeBadRequestError('Status aktif produk harus berupa boolean')
  }
  if (payload?.barcodeGenerated !== undefined && typeof payload.barcodeGenerated !== 'boolean') {
    throw makeBadRequestError('Penanda barcode buatan harus berupa boolean')
  }
  const active = payload?.active !== false ? 1 : 0
  const barcodeGenerated = payload?.barcodeGenerated ? 1 : 0
  const image = typeof payload?.image === 'string' ? payload.image : null

  db.exec('BEGIN IMMEDIATE')
  try {
    const dup = db.prepare('SELECT id FROM products WHERE barcode = ?').get(barcode)
    if (dup) throw makeConflictError('Barcode sudah digunakan produk lain', { code: 'DUPLICATE_BARCODE' })

    const minRow = db.prepare('SELECT COALESCE(MIN(sort_order), 0) as min_order FROM products').get()
    const sortOrder = Number(minRow?.min_order ?? 0) - 1

    db.prepare(`
      INSERT INTO products (id, barcode, barcode_generated, name, price, stock, active, image, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, barcode, barcodeGenerated, name, price, stock, active, image, sortOrder)

    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')

    const product = formatProductRow({
      id, barcode, barcode_generated: barcodeGenerated, name, price, stock, active, image,
    })
    emitStoreChange({ rev, scope: 'products', clientId })
    return { ok: true, rev, product }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function updateProductAtomic(productId, payload, clientId = '') {
  const db = getDb()
  const cleanId = String(productId || '').slice(0, 64)

  db.exec('BEGIN IMMEDIATE')
  try {
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(cleanId)
    if (!existing) throw makeNotFoundError('Produk tidak ditemukan')

    const name = payload?.name !== undefined ? parseRequiredString(payload.name, 'Nama produk', MAX_PRODUCT_NAME_LENGTH) : existing.name
    const barcode = payload?.barcode !== undefined ? parseRequiredString(payload.barcode, 'Barcode produk', MAX_PRODUCT_BARCODE_LENGTH) : existing.barcode

    const dup = db.prepare('SELECT id FROM products WHERE barcode = ? AND id != ?').get(barcode, cleanId)
    if (dup) throw makeConflictError('Barcode sudah digunakan produk lain', { code: 'DUPLICATE_BARCODE' })

    const price = payload?.price !== undefined ? parseIntInRange(payload.price, 'Harga jual', 0, 1_000_000_000) : Number(existing.price)
    const stock = payload?.stock !== undefined ? parseIntInRange(payload.stock, 'Stok', 0, 1_000_000_000) : Number(existing.stock)
    if (payload?.active !== undefined && typeof payload.active !== 'boolean') {
      throw makeBadRequestError('Status aktif produk harus berupa boolean')
    }
    if (payload?.barcodeGenerated !== undefined && typeof payload.barcodeGenerated !== 'boolean') {
      throw makeBadRequestError('Penanda barcode buatan harus berupa boolean')
    }
    const active = payload?.active !== undefined ? (payload.active ? 1 : 0) : existing.active
    const barcodeGenerated = payload?.barcodeGenerated !== undefined ? (payload.barcodeGenerated ? 1 : 0) : existing.barcode_generated
    const image = payload?.image !== undefined ? (typeof payload.image === 'string' ? payload.image : null) : existing.image

    db.prepare(`
      UPDATE products
      SET barcode = ?, barcode_generated = ?, name = ?, price = ?, stock = ?, active = ?, image = ?
      WHERE id = ?
    `).run(barcode, barcodeGenerated, name, price, stock, active, image, cleanId)

    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')

    const product = formatProductRow({
      id: cleanId, barcode, barcode_generated: barcodeGenerated, name, price, stock, active, image,
    })
    emitStoreChange({ rev, scope: 'products', clientId })
    return { ok: true, rev, product }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function adjustProductStockAtomic(productId, payload, clientId = '') {
  const db = getDb()
  const cleanId = String(productId || '').slice(0, 64)

  db.exec('BEGIN IMMEDIATE')
  try {
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(cleanId)
    if (!existing) throw makeNotFoundError('Produk tidak ditemukan')

    const currentStock = Number(existing.stock)
    let nextStock
    if (payload?.setStock !== undefined) {
      nextStock = parseIntInRange(payload.setStock, 'Stok', 0, 1_000_000_000)
    } else {
      const rawDelta = payload?.delta
      if (rawDelta === null || rawDelta === undefined || typeof rawDelta === 'boolean' || typeof rawDelta === 'object' || (typeof rawDelta === 'string' && rawDelta.trim() === '')) {
        throw makeBadRequestError('Perubahan stok tidak valid')
      }
      const delta = Number(rawDelta)
      if (!Number.isFinite(delta) || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000_000) {
        throw makeBadRequestError('Perubahan stok tidak valid')
      }
      nextStock = currentStock + delta
    }
    if (nextStock < 0) {
      throw makeConflictError('Stok akhir tidak boleh negatif', { code: 'NEGATIVE_STOCK', available: currentStock })
    }

    db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(nextStock, cleanId)
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')

    const product = formatProductRow({ ...existing, stock: nextStock })
    emitStoreChange({ rev, scope: 'products', clientId })
    return { ok: true, rev, product }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function toggleProductActiveAtomic(productId, active, clientId = '') {
  const db = getDb()
  const cleanId = String(productId || '').slice(0, 64)
  if (typeof active !== 'boolean') {
    throw makeBadRequestError('Status aktif produk harus berupa boolean')
  }

  db.exec('BEGIN IMMEDIATE')
  try {
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(cleanId)
    if (!existing) throw makeNotFoundError('Produk tidak ditemukan')
    const nextActive = active ? 1 : 0
    db.prepare('UPDATE products SET active = ? WHERE id = ?').run(nextActive, cleanId)
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')

    const product = formatProductRow({ ...existing, active: nextActive })
    emitStoreChange({ rev, scope: 'products', clientId })
    return { ok: true, rev, product }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function reorderProductsAtomic(ids, clientId = '') {
  if (!Array.isArray(ids)) throw makeBadRequestError('Daftar urutan produk tidak valid')
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    const stmt = db.prepare('UPDATE products SET sort_order = ? WHERE id = ?')
    ids.forEach((id, idx) => {
      if (typeof id === 'string' && id.trim()) stmt.run(idx, id.trim().slice(0, 64))
    })
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'products', clientId })
    return { ok: true, rev }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function deleteProductAtomic(productId, clientId = '') {
  const db = getDb()
  const cleanId = String(productId || '').slice(0, 64)

  db.exec('BEGIN IMMEDIATE')
  try {
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(cleanId)
    if (!existing) throw makeNotFoundError('Produk tidak ditemukan')
    db.prepare('DELETE FROM products WHERE id = ?').run(cleanId)
    const deleted = readMetaJson(db, 'deletedProductIds', [])
    const list = Array.isArray(deleted) ? deleted.filter((x) => typeof x === 'string') : []
    if (!list.includes(cleanId)) list.push(cleanId)
    writeMetaJson(db, 'deletedProductIds', list)
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'products', clientId })
    return { ok: true, rev, deletedId: cleanId, deletedProductIds: list }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function createExpenseAtomic(payload, clientId = '') {
  const db = getDb()
  const label = parseRequiredString(payload?.label, 'Keterangan beban', MAX_EXPENSE_LABEL_LENGTH)
  const amount = parseIntInRange(payload?.amount, 'Nominal beban', 1, 1_000_000_000)
  const id = typeof payload?.id === 'string' && payload.id.trim()
    ? payload.id.trim().slice(0, 64)
    : `exp-${Date.now()}-${Math.floor(Math.random() * 1000)}`
  const date = payload?.date !== undefined ? parseIsoDate(payload.date, 'Tanggal beban') : localDateStr()

  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('INSERT INTO expenses (id, label, amount, date, sample) VALUES (?, ?, ?, ?, 0)').run(id, label, amount, date)
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    try {
      performDailyBackup()
    } catch {}
    const expense = { id, label, amount, date, sample: false }
    emitStoreChange({ rev, scope: 'expenses', clientId })
    return { ok: true, rev, expense }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function updateExpenseAtomic(expenseId, payload, clientId = '') {
  const db = getDb()
  const cleanId = parseRequiredString(expenseId, 'ID beban', 64)
  const hasLabel = payload?.label !== undefined
  const hasAmount = payload?.amount !== undefined
  const hasDate = payload?.date !== undefined
  if (!hasLabel && !hasAmount && !hasDate) {
    throw makeBadRequestError('Tidak ada perubahan beban yang dikirim')
  }

  db.exec('BEGIN IMMEDIATE')
  try {
    const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(cleanId)
    if (!existing) throw makeNotFoundError('Catatan beban tidak ditemukan')
    const label = hasLabel ? parseRequiredString(payload.label, 'Keterangan beban', MAX_EXPENSE_LABEL_LENGTH) : existing.label
    const amount = hasAmount ? parseIntInRange(payload.amount, 'Nominal beban', 1, 1_000_000_000) : Number(existing.amount)
    const date = hasDate ? parseIsoDate(payload.date, 'Tanggal beban') : existing.date
    db.prepare('UPDATE expenses SET label = ?, amount = ?, date = ? WHERE id = ?').run(label, amount, date, cleanId)
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    try {
      performDailyBackup()
    } catch {}
    const expense = { id: cleanId, label, amount, date, sample: Boolean(existing.sample) }
    emitStoreChange({ rev, scope: 'expenses', clientId })
    return { ok: true, rev, expense }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function deleteExpenseAtomic(expenseId, clientId = '') {
  const db = getDb()
  const cleanId = parseRequiredString(expenseId, 'ID beban', 64)

  db.exec('BEGIN IMMEDIATE')
  try {
    const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(cleanId)
    if (!existing) throw makeNotFoundError('Catatan beban tidak ditemukan')
    db.prepare('DELETE FROM expenses WHERE id = ?').run(cleanId)
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    try {
      performDailyBackup()
    } catch {}
    emitStoreChange({ rev, scope: 'expenses', clientId })
    return { ok: true, rev, deletedId: cleanId }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function clearSampleDataAtomic(clientId = '') {
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('DELETE FROM sales WHERE sample = 1').run()
    db.prepare('DELETE FROM expenses WHERE sample = 1').run()
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'full', clientId })
    return { ok: true, rev }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function resetAllStockAtomic(clientId = '') {
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('UPDATE products SET stock = 0').run()
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'products', clientId })
    return { ok: true, rev }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function resetFinanceAtomic({ restoreStock = false } = {}, clientId = '') {
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    if (restoreStock) {
      const soldRows = db.prepare('SELECT product_id, SUM(quantity) as qty FROM sale_items GROUP BY product_id').all()
      const restoreStmt = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?')
      for (const row of soldRows) {
        const qty = Math.round(Number(row.qty) || 0)
        if (qty > 0) restoreStmt.run(qty, row.product_id)
      }
    }
    db.prepare('DELETE FROM sales').run()
    db.prepare('DELETE FROM expenses').run()
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'full', clientId })
    return { ok: true, rev }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

function validateMetaProfile(rawProfile) {
  const profile = requirePlainObject(rawProfile, 'Format profil usaha tidak valid')
  for (const key of Object.keys(profile)) {
    if (!ALLOWED_PROFILE_KEYS.has(key)) {
      throw makeBadRequestError(`Kolom profil tidak dikenal: ${key}`)
    }
  }
  const clean = {}
  if (profile.unitName !== undefined) {
    clean.unitName = parseRequiredString(profile.unitName, 'Nama unit usaha', 160)
  }
  if (profile.openingCash !== undefined) {
    clean.openingCash = parseIntInRange(profile.openingCash, 'Modal kas awal', 0, 1_000_000_000_000)
  }
  if (profile.costRatioPercent !== undefined) {
    const ratio = profile.costRatioPercent
    if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio < 0 || ratio > 100) {
      throw makeBadRequestError('Persentase HPP harus berupa angka antara 0 dan 100')
    }
    clean.costRatioPercent = ratio
  }
  for (const key of ['schoolName', 'foundationName', 'address', 'phone', 'email', 'website']) {
    if (profile[key] !== undefined) {
      if (typeof profile[key] !== 'string' || profile[key].length > 300) {
        throw makeBadRequestError(`Kolom ${key} harus berupa teks maksimal 300 karakter`)
      }
      clean[key] = profile[key].trim()
    }
  }
  return clean
}

export function updateMetaAtomic(payload, clientId = '') {
  requirePlainObject(payload, 'Format pengaturan harus berupa objek JSON')
  const keys = Object.keys(payload)
  if (keys.length === 0) {
    throw makeBadRequestError('Tidak ada data pengaturan yang dikirim')
  }
  for (const key of keys) {
    if (!ALLOWED_META_KEYS.has(key)) {
      throw makeBadRequestError(`Kolom pengaturan tidak dikenal: ${key}`)
    }
  }

  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    if (payload.profile !== undefined) {
      const incoming = validateMetaProfile(payload.profile)
      const existing = readMetaJson(db, 'profile', {})
      const merged = existing && typeof existing === 'object' && !Array.isArray(existing)
        ? { ...existing, ...incoming }
        : incoming
      writeMetaJson(db, 'profile', merged)
    }
    if (payload.paymentHotkeys !== undefined) {
      const hotkeys = requirePlainObject(payload.paymentHotkeys, 'Format hotkey pembayaran tidak valid')
      const cleanHotkeys = {}
      for (const [k, v] of Object.entries(hotkeys)) {
        if (typeof v !== 'string' || v.length > 16) {
          throw makeBadRequestError('Nilai hotkey pembayaran harus berupa teks maksimal 16 karakter')
        }
        cleanHotkeys[k] = v
      }
      writeMetaJson(db, 'paymentHotkeys', cleanHotkeys)
    }
    if (payload.deletedProductIds !== undefined) {
      if (!Array.isArray(payload.deletedProductIds) || !payload.deletedProductIds.every((x) => typeof x === 'string' && x.length <= 64)) {
        throw makeBadRequestError('Daftar deletedProductIds tidak valid')
      }
      writeMetaJson(db, 'deletedProductIds', payload.deletedProductIds)
    }
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'meta', clientId })
    return { ok: true, rev }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function upsertAiMessagesAtomic(incoming, clientId = '') {
  if (!Array.isArray(incoming)) {
    throw makeHttpError(400, 'Daftar pesan AI harus berupa array')
  }
  const list = []
  for (const m of incoming) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) {
      throw makeHttpError(400, 'Format pesan AI tidak valid')
    }
    if (typeof m.id !== 'string' || !m.id.trim()) {
      throw makeHttpError(400, 'ID pesan AI tidak valid')
    }
    if (m.role !== 'user' && m.role !== 'assistant') {
      throw makeHttpError(400, 'Role pesan AI harus user atau assistant')
    }
    if (typeof m.text !== 'string') {
      throw makeHttpError(400, 'Teks pesan AI harus berupa string')
    }
    list.push({ ...m, id: m.id.slice(0, 128), text: m.text.slice(0, 24000) })
  }
  if (list.length === 0) return { ok: true, rev: getStoreRev(), messages: readMetaJson(getDb(), 'aiMessages', []) }

  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    const existing = readMetaJson(db, 'aiMessages', [])
    const next = Array.isArray(existing) ? [...existing] : []
    const indexById = new Map(next.map((m, i) => [m?.id, i]))

    for (const msg of list) {
      const cleanMsg = { ...msg, streaming: false }
      const idx = indexById.get(cleanMsg.id)
      if (idx !== undefined) {
        next[idx] = cleanMsg
      } else {
        indexById.set(cleanMsg.id, next.length)
        next.push(cleanMsg)
      }
    }

    const capped = next.length > 200 ? next.slice(next.length - 200) : next
    writeMetaJson(db, 'aiMessages', capped)
    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run('is_default_seed', '0')
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'ai', clientId })
    return { ok: true, rev, messages: capped }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function clearAiMessagesAtomic(welcomeMessage, clientId = '') {
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    const initial = welcomeMessage && typeof welcomeMessage === 'object' ? [welcomeMessage] : []
    writeMetaJson(db, 'aiMessages', initial)
    const rev = bumpStoreRev(db)
    db.exec('COMMIT')
    emitStoreChange({ rev, scope: 'ai', clientId })
    return { ok: true, rev, messages: initial }
  } catch (err) {
    safeRollback(db)
    throw err
  }
}

export function getBackupSlotInfo(date = new Date()) {
  const d = typeof date === 'string' ? new Date(date) : date
  const jsDay = d.getDay() // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  const slot = jsDay === 0 ? 7 : jsDay // 1 = Monday (Day 1) ... 7 = Sunday (Day 7)
  const dayName = DAY_NAMES[slot - 1]
  const filename = `globaliti-backup-day-${slot}-${dayName}.sqlite`
  const dateStr = localDateStr(d)
  return {
    slot,
    dayName,
    filename,
    dateStr,
  }
}

export function performDailyBackup({ force = false, date = new Date() } = {}) {
  const slotInfo = getBackupSlotInfo(date)
  const backupDir = BACKUP_DIR
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true })
  }

  const manifestPath = path.join(backupDir, 'backup-manifest.json')
  let manifest = {
    totalBackupsRun: 0,
    lastRunDate: null,
    slots: {},
  }

  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    } catch {}
  }

  const existingSlot = manifest.slots?.[slotInfo.slot]
  const targetPath = path.join(backupDir, slotInfo.filename)

  if (!force && existingSlot?.date === slotInfo.dateStr && fs.existsSync(targetPath)) {
    return {
      ok: true,
      skipped: true,
      message: `Cadangan hari ke-${slotInfo.slot} (${slotInfo.dayName}) untuk tanggal ${slotInfo.dateStr} sudah ada.`,
      slot: slotInfo.slot,
      dayName: slotInfo.dayName,
      filename: slotInfo.filename,
      path: targetPath,
    }
  }

  const db = getDb()
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
  } catch {}

  if (fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath)
    } catch {}
  }

  const escapedPath = targetPath.replace(/'/g, "''")
  db.exec(`VACUUM INTO '${escapedPath}';`)

  const stat = fs.statSync(targetPath)
  manifest.totalBackupsRun = (manifest.totalBackupsRun || 0) + 1
  manifest.lastRunDate = slotInfo.dateStr
  manifest.updatedAt = new Date().toISOString()
  manifest.slots = manifest.slots || {}
  manifest.slots[slotInfo.slot] = {
    slot: slotInfo.slot,
    dayName: slotInfo.dayName,
    filename: slotInfo.filename,
    date: slotInfo.dateStr,
    timestamp: manifest.updatedAt,
    size: stat.size,
  }

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')

  return {
    ok: true,
    skipped: false,
    slot: slotInfo.slot,
    dayName: slotInfo.dayName,
    filename: slotInfo.filename,
    path: targetPath,
    size: stat.size,
    date: slotInfo.dateStr,
    overwritten: manifest.totalBackupsRun > 7,
  }
}

export function getBackupList() {
  const backupDir = BACKUP_DIR
  const manifestPath = path.join(backupDir, 'backup-manifest.json')
  let manifest = { totalBackupsRun: 0, lastRunDate: null, slots: {} }

  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    } catch {}
  }

  const todayInfo = getBackupSlotInfo()
  const slots = []
  for (let i = 1; i <= 7; i++) {
    const dayName = DAY_NAMES[i - 1]
    const filename = `globaliti-backup-day-${i}-${dayName}.sqlite`
    const filePath = path.join(backupDir, filename)
    const exists = fs.existsSync(filePath)
    const info = manifest.slots?.[i] || null
    let size = 0
    if (exists) {
      try {
        size = fs.statSync(filePath).size
      } catch {}
    }

    slots.push({
      slot: i,
      dayName,
      label: `Hari ${i} (${dayName.charAt(0).toUpperCase() + dayName.slice(1)})`,
      filename,
      exists,
      isToday: i === todayInfo.slot,
      size,
      date: info?.date || null,
      timestamp: info?.timestamp || null,
    })
  }

  return {
    ok: true,
    todaySlot: todayInfo.slot,
    todayDayName: todayInfo.dayName,
    totalBackupsRun: manifest.totalBackupsRun || 0,
    lastRunDate: manifest.lastRunDate || null,
    slots,
  }
}

function requirePlainObject(value, message = 'Format data harus berupa objek JSON') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw makeBadRequestError(message)
  }
  return value
}

function toPublicBackupResponse(result) {
  const { path: _internalPath, ...safe } = result
  return safe
}

function isJsonContentType(req) {
  const ct = String(req.headers['content-type'] || '').toLowerCase()
  return ct.includes('application/json')
}

async function readJsonBody(req, { maxBytes = MAX_PAYLOAD_BYTES, requireJson = false } = {}) {
  const maxLabel = maxBytes >= 1024 * 1024
    ? `${Math.round(maxBytes / (1024 * 1024))}MB`
    : `${Math.round(maxBytes / 1024)}KB`
  const contentLength = Number(req.headers['content-length'])
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw makeHttpError(413, `Ukuran permintaan melebihi batas maksimum ${maxLabel}`)
  }

  const parseRaw = (raw) => {
    if (!raw.trim()) return {}
    if (requireJson && !isJsonContentType(req)) {
      throw makeHttpError(415, 'Content-Type harus application/json')
    }
    try {
      return JSON.parse(raw)
    } catch {
      throw makeHttpError(400, 'Format JSON tidak valid')
    }
  }

  if (req.body !== undefined) {
    if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
      const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body
      if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
        throw makeHttpError(413, `Ukuran permintaan melebihi batas maksimum ${maxLabel}`)
      }
      return parseRaw(raw)
    }
    if (req.body && typeof req.body === 'object') {
      return req.body
    }
    return {}
  }

  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let rejected = false
    req.on('data', (chunk) => {
      if (rejected) return
      size += chunk.length
      if (size > maxBytes) {
        rejected = true
        req.pause()
        reject(makeHttpError(413, `Ukuran permintaan melebihi batas maksimum ${maxLabel}`))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (rejected) return
      const raw = Buffer.concat(chunks).toString('utf8')
      try {
        resolve(parseRaw(raw))
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', (err) => {
      if (!rejected) reject(err)
    })
  })
}

export async function handleSqliteApi(req, res, pathname) {
  if (!pathname.startsWith('/api/db')) return false

  // Tolak permintaan cross-site dari tab atau situs asing
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.writeHead(403)
    res.end(JSON.stringify({ ok: false, error: 'Permintaan lintas situs ditolak' }))
    return true
  }

  const referer = req.headers.referer
  if (referer && req.headers.host) {
    try {
      if (new URL(referer).host.toLowerCase() !== String(req.headers.host).toLowerCase()) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.writeHead(403)
        res.end(JSON.stringify({ ok: false, error: 'Permintaan lintas situs ditolak' }))
        return true
      }
    } catch {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.writeHead(403)
      res.end(JSON.stringify({ ok: false, error: 'Referer tidak valid' }))
      return true
    }
  }

  const authError = authorize(req)
  if (authError) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.writeHead(authError.status)
    res.end(JSON.stringify({ ok: false, error: authError.message }))
    return true
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')

  const clientId = String(req.headers['x-globaliti-client'] || '').slice(0, 64)

  try {
    if (pathname === '/api/db/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      res.write(`event: ready\ndata: ${JSON.stringify({ rev: getStoreRev() })}\n\n`)
      sseClients.add(res)
      ensureSseHeartbeat()
      req.on('close', () => {
        sseClients.delete(res)
      })
      return true
    }

    if (pathname === '/api/db/store') {
      if (req.method === 'GET') {
        const empty = isDbEmpty()
        const data = empty ? null : getStoreData()
        const rev = data?.rev ?? getStoreRev()
        res.writeHead(200)
        res.end(JSON.stringify({ ok: true, empty, isDefaultSeed: isDefaultSeed(), rev, data }))
        return true
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        const body = requirePlainObject(await readJsonBody(req, { requireJson: true }))
        const expectedRev = body.expectedRev != null ? body.expectedRev : null
        if (expectedRev === null && !isDbEmpty()) {
          throw makeConflictError('Pembaruan penuh wajib menyertakan expectedRev agar tidak menimpa data komputer lain.', {
            code: 'REV_REQUIRED',
            rev: getStoreRev(),
          })
        }
        const payload = body.data !== undefined ? requirePlainObject(body.data) : body
        const result = saveStoreData(payload, { expectedRev, clientId })
        res.writeHead(200)
        res.end(JSON.stringify({ ok: true, rev: result.rev }))
        return true
      }
    }

    if (pathname === '/api/db/sales' && req.method === 'POST') {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const result = createSaleAtomic(body, clientId)
      res.writeHead(201)
      res.end(JSON.stringify(result))
      return true
    }

    const cancelSaleMatch = pathname.match(/^\/api\/db\/sales\/([^/]+)\/cancel-item$/)
    if (cancelSaleMatch && req.method === 'POST') {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const saleId = decodeURIComponent(cancelSaleMatch[1])
      const result = cancelSaleItemAtomic(saleId, body.productId, body.quantity, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    const saleItemMatch = pathname.match(/^\/api\/db\/sales\/([^/]+)$/)
    if (saleItemMatch && (req.method === 'PUT' || req.method === 'PATCH')) {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const saleId = decodeURIComponent(saleItemMatch[1])
      const result = updateSaleAtomic(saleId, body, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    if (pathname === '/api/db/products/reorder' && (req.method === 'PUT' || req.method === 'POST')) {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const result = reorderProductsAtomic(body.ids, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    if (pathname === '/api/db/products' && req.method === 'POST') {
      const body = requirePlainObject(await readJsonBody(req, { requireJson: true }))
      const result = createProductAtomic(body, clientId)
      res.writeHead(201)
      res.end(JSON.stringify(result))
      return true
    }

    const productStockMatch = pathname.match(/^\/api\/db\/products\/([^/]+)\/stock$/)
    if (productStockMatch && (req.method === 'PATCH' || req.method === 'POST')) {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const productId = decodeURIComponent(productStockMatch[1])
      const result = adjustProductStockAtomic(productId, body, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    const productActiveMatch = pathname.match(/^\/api\/db\/products\/([^/]+)\/active$/)
    if (productActiveMatch && (req.method === 'PATCH' || req.method === 'POST')) {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const productId = decodeURIComponent(productActiveMatch[1])
      const result = toggleProductActiveAtomic(productId, body.active, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    const productItemMatch = pathname.match(/^\/api\/db\/products\/([^/]+)$/)
    if (productItemMatch) {
      const productId = decodeURIComponent(productItemMatch[1])
      if (req.method === 'PUT' || req.method === 'PATCH') {
        const body = requirePlainObject(await readJsonBody(req, { requireJson: true }))
        const result = updateProductAtomic(productId, body, clientId)
        res.writeHead(200)
        res.end(JSON.stringify(result))
        return true
      }
      if (req.method === 'DELETE') {
        const result = deleteProductAtomic(productId, clientId)
        res.writeHead(200)
        res.end(JSON.stringify(result))
        return true
      }
    }

    if (pathname === '/api/db/expenses' && req.method === 'POST') {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const result = createExpenseAtomic(body, clientId)
      res.writeHead(201)
      res.end(JSON.stringify(result))
      return true
    }

    const expenseItemMatch = pathname.match(/^\/api\/db\/expenses\/([^/]+)$/)
    if (expenseItemMatch) {
      const expenseId = decodeURIComponent(expenseItemMatch[1])
      if (req.method === 'PUT' || req.method === 'PATCH') {
        const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
        const result = updateExpenseAtomic(expenseId, body, clientId)
        res.writeHead(200)
        res.end(JSON.stringify(result))
        return true
      }
      if (req.method === 'DELETE') {
        const result = deleteExpenseAtomic(expenseId, clientId)
        res.writeHead(200)
        res.end(JSON.stringify(result))
        return true
      }
    }

    if (pathname === '/api/db/clear-sample' && req.method === 'POST') {
      const result = clearSampleDataAtomic(clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    if (pathname === '/api/db/reset-stock' && req.method === 'POST') {
      const result = resetAllStockAtomic(clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    if (pathname === '/api/db/reset-finance' && req.method === 'POST') {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const result = resetFinanceAtomic({ restoreStock: Boolean(body.restoreStock) }, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    if (pathname === '/api/db/meta' && (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'POST')) {
      const body = requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const result = updateMetaAtomic(body, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    if (pathname === '/api/db/ai-messages/upsert' && req.method === 'POST') {
      const body = requirePlainObject(await readJsonBody(req, { requireJson: true }))
      const result = upsertAiMessagesAtomic(body.messages, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    if (pathname === '/api/db/ai-messages' && req.method === 'DELETE') {
      const body = await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES }).catch(() => ({}))
      const result = clearAiMessagesAtomic(body?.welcomeMessage, clientId)
      res.writeHead(200)
      res.end(JSON.stringify(result))
      return true
    }

    if (pathname === '/api/db/migrate' && (req.method === 'POST' || req.method === 'PUT')) {
      const body = requirePlainObject(await readJsonBody(req, { requireJson: true }))
      if (isDbEmpty() || isDefaultSeed()) {
        const result = saveStoreData(body, { clientId })
        res.writeHead(200)
        res.end(JSON.stringify({ ok: true, migrated: true, rev: result.rev }))
      } else {
        res.writeHead(200)
        res.end(JSON.stringify({ ok: true, migrated: false, rev: getStoreRev(), message: 'Database sudah berisi data' }))
      }
      return true
    }

    if (pathname === '/api/db/backups') {
      if (req.method === 'GET') {
        const list = getBackupList()
        res.writeHead(200)
        res.end(JSON.stringify(list))
        return true
      }
      if (req.method === 'POST') {
        requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
        const result = performDailyBackup({ force: true })
        res.writeHead(200)
        res.end(JSON.stringify(toPublicBackupResponse(result)))
        return true
      }
    }

    if (pathname === '/api/db/backups/run' && req.method === 'POST') {
      requirePlainObject(await readJsonBody(req, { maxBytes: MAX_SMALL_PAYLOAD_BYTES, requireJson: true }))
      const result = performDailyBackup({ force: true })
      res.writeHead(200)
      res.end(JSON.stringify(toPublicBackupResponse(result)))
      return true
    }

    const backupSlotMatch = pathname.match(/^\/api\/db\/backups\/([1-7]|day-[1-7])$/)
    if (backupSlotMatch && req.method === 'GET') {
      const rawSlot = backupSlotMatch[1]
      const slotNum = parseInt(rawSlot.replace('day-', ''), 10)
      const dayName = DAY_NAMES[slotNum - 1]
      const filename = `globaliti-backup-day-${slotNum}-${dayName}.sqlite`
      const targetPath = path.join(BACKUP_DIR, filename)

      if (!fs.existsSync(targetPath)) {
        res.writeHead(404)
        res.end(JSON.stringify({ ok: false, error: `Berkas cadangan hari ke-${slotNum} (${filename}) belum tersedia` }))
        return true
      }

      const stat = fs.statSync(targetPath)
      res.writeHead(200, {
        'Content-Type': 'application/x-sqlite3',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
      })
      fs.createReadStream(targetPath).pipe(res)
      return true
    }

    if ((pathname === '/api/db/backup.sqlite' || pathname === '/api/db/backup') && req.method === 'GET') {
      const db = getDb() // pastikan db ada
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
      } catch {
        // checkpoint fallback jika sibuk
      }
      if (!fs.existsSync(DB_FILE)) {
        res.writeHead(404)
        res.end(JSON.stringify({ ok: false, error: 'Database belum dibuat' }))
        return true
      }
      const stat = fs.statSync(DB_FILE)
      res.writeHead(200, {
        'Content-Type': 'application/x-sqlite3',
        'Content-Disposition': `attachment; filename="globaliti-store-${localDateStr()}.sqlite"`,
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
      })
      fs.createReadStream(DB_FILE).pipe(res)
      return true
    }

    res.writeHead(404)
    res.end(JSON.stringify({ ok: false, error: 'Endpoint database tidak ditemukan' }))
    return true
  } catch (err) {
    const status = err.status || 500
    const message = status >= 500 ? 'Gagal memproses permintaan database' : (err.message || 'Permintaan tidak valid')
    const extra = status === 409
      ? {
          ...(err.code ? { code: err.code } : {}),
          ...(err.rev != null ? { rev: err.rev } : {}),
          ...(err.productId ? { productId: err.productId } : {}),
          ...(err.available != null ? { available: err.available } : {}),
        }
      : {}
    res.writeHead(status)
    res.end(JSON.stringify({ ok: false, error: message, ...extra }))
    return true
  }
}
