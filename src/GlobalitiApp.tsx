import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  ArrowsDownUp,
  Barcode,
  Broom,
  CaretDown,
  CaretLeft,
  CaretLineLeft,
  CaretLineRight,
  CaretRight,
  Check,
  CheckCircle,
  Cube,
  FileText,
  GearSix,
  Info,
  MagnifyingGlass,
  Minus,
  Package,
  PencilSimple,
  Printer,
  Plus,
  Power,
  Prohibit,
  Scan,
  SquaresFour,
  Table as TableIcon,
  ShoppingBag,
  ShoppingCart,
  Sparkle,
  Trash,
  Wallet,
  Warning,
  WarningCircle,
  X,
} from '@phosphor-icons/react'
import type { Product, Sale, SaleItem } from './types'
import './index.css'
import './globaliti-base.css'
import './globaliti-layout.css'
import './globaliti-overlays.css'
import './globaliti-catalog.css'
import './globaliti-finance.css'
import './globaliti-formal-report.css'
import './globaliti-ai.css'
import './globaliti-responsive.css'
import './globaliti-settings.css'
import FinanceView from './components/FinanceView'
import PosNotesPanel from './components/PosNotesPanel'
import AiView from './components/AiView'
import FloatingAssistant from './components/FloatingAssistant'
import UpdateButton from './components/UpdateButton'
import SettingsView from './components/SettingsView'
import {
  apiAdjustProductStock,
  apiCancelSaleItem,
  apiClearAiMessages,
  apiClearSampleData,
  apiCreateExpense,
  apiCreateProduct,
  apiCreateSale,
  apiDeleteExpense,
  apiDeleteProduct,
  apiReorderProducts,
  apiResetAllStock,
  apiResetFinance,
  apiToggleProductActive,
  apiUpdateExpense,
  apiUpdateMeta,
  apiUpdateProduct,
  apiUpdateSale,
  apiUpsertAiMessages,
  fetchServerStore,
  loadStore,
  migrateLocalStoreToServer,
  normalizeStoreData,
  runDailyBackup,
  saveStoreLocal,
  STORE_KEY,
  subscribeStoreEvents,
  type StoreData,
} from './lib/store'
import { estimateCost } from './lib/hpp'
import { fetchGroqKeyStatus } from './lib/groqKey'
import { fileToProductImage, safeProductImage } from './lib/productImage'
import { localDateKey } from './lib/dailySales'
import BarcodeImage from './components/BarcodeImage'
import BarcodePrintDialog from './components/BarcodePrintDialog'
import { generateEan13, isValidEan13 } from './lib/barcode'
import { DEFAULT_PROFILE, costRatio, type BusinessProfile } from './lib/business'
import type { AiMessage, Expense, PaymentHotkeys } from './types'

type CatalogSort = 'manual' | 'buyers' | 'units' | 'stock-high' | 'stock-low' | 'name' | 'price-high' | 'price-low' | 'active-first' | 'inactive-first'

const CATALOG_SORTS: { id: CatalogSort; label: string }[] = [
  { id: 'manual', label: 'Urutan kasir' },
  { id: 'buyers', label: 'Pembeli terbanyak' },
  { id: 'units', label: 'Terjual terbanyak' },
  { id: 'stock-high', label: 'Stok terbanyak' },
  { id: 'stock-low', label: 'Stok tersedikit' },
  { id: 'name', label: 'Nama A-Z' },
  { id: 'price-high', label: 'Harga tertinggi' },
  { id: 'price-low', label: 'Harga terendah' },
  { id: 'active-first', label: 'Produk aktif di atas' },
  { id: 'inactive-first', label: 'Produk nonaktif di atas' },
]

type View = 'pos' | 'products' | 'finance' | 'ai' | 'settings'
type StockReason = 'Stok masuk' | 'Stok keluar' | 'Koreksi stok' | 'Rusak atau hilang'
type ProductForm = Omit<Product, 'id' | 'active' | 'price' | 'stock'> & {
  price: number | ''
  stock: number | ''
}

const initialProducts: Product[] = [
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

const initialSales: Sale[] = []
const initialExpenses: Expense[] = []

const productImages: Record<string, string> = {
  p1: '/products/histeria-matcha.webp',
  p2: '/products/vanilla.webp',
  p3: '/products/chocolate.webp',
  p4: '/products/strawberry-sundae.webp',
  p5: '/products/chocolate-sundae.webp',
  p6: '/products/choco-meets-oats.webp',
  p7: '/products/cofee-crispy.webp',
  p8: '/products/coklat-2-colors.webp',
  p9: '/products/durian.webp',
  p10: '/products/durian-cupp.webp',
  p11: '/products/fruizzy.webp',
  p12: '/products/histeria.webp',
  p13: '/products/klepon.webp',
  p14: '/products/mango.webp',
  p15: '/products/mango-hi-c-tanpa-fifa.webp',
  p16: '/products/mango-slush.webp',
  p17: '/products/milk-melon-2.webp',
  p18: '/products/milktea-boba.webp',
  p19: '/products/mochi-milk-tea.webp',
  p20: '/products/nanas.webp',
  p21: '/products/peach.webp',
  p22: '/products/semangka-kemasan.webp',
  p23: '/products/sesame-choco-crispy.webp',
  p24: '/products/shine-muscat.png',
  p25: '/products/sweetcorn.webp',
  p26: '/products/taro-crispy-3.webp',
  p27: '/products/vanilla-chocolate-cup.webp',
  p28: '/products/aice-crispy-balls.webp',
  p29: '/products/aice-durian.webp',
  p30: '/products/aice-jeruk.webp',
  p31: '/products/aice-miki-miki.webp',
  p32: '/products/aice-milk.webp',
  p33: '/products/aice-moong-bean.webp',
  p34: '/products/banana.webp',
  p35: '/products/blueberry-cookies.webp',
  p36: '/products/choco-crispy.webp',
}

const getProductImage = (productOrId: string | Product | undefined) => {
  if (!productOrId) return '/products/default-icecream.svg'
  if (typeof productOrId === 'object') {
    return safeProductImage(productOrId.image) ?? (productImages[productOrId.id] || '/products/default-icecream.svg')
  }
  return productImages[productOrId] || '/products/default-icecream.svg'
}

const nextSaleId = (sales: Sale[]) =>
  `TRX-${String(sales.reduce((max, sale) => Math.max(max, Number(sale.id.replace(/\D/g, '')) || 0), 0) + 1).padStart(4, '0')}`

// Batas wajar untuk angka yang datang dari asisten AI; keluaran model tidak dipercaya begitu saja.
const MAX_AMOUNT = 1_000_000_000
const isAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_AMOUNT
const HOTKEY_PATTERN = /^(F([1-9]|1[0-2])|[A-Za-z0-9])$/

const formatRupiah = (value: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(value)

const defaultPaymentHotkeys: PaymentHotkeys = { tunai: '1', qris: '2' }

const defaultAiWelcomeMessage: AiMessage = {
  id: 'msg-welcome',
  role: 'assistant',
  text: 'Halo! Saya Asisten Globaliti. Ada yang bisa saya bantu untuk cek stok es krim atau operasional toko hari ini? Anda bisa langsung bertanya atau meminta bantuan dengan bahasa santai sehari-hari.',
  time: '08:00',
}

function GlobalitiApp() {
  const [storageError, setStorageError] = useState('')
  const [restored] = useState<{ data: Partial<StoreData>; failed: boolean }>(() => {
    try { return { data: loadStore(), failed: false } } catch { return { data: {}, failed: true } }
  })
  const storageBlocked = restored.failed
  const [view, setView] = useState<View>('pos')
  const [financeTab, setFinanceTab] = useState<'laba_rugi' | 'neraca' | 'penjualan' | 'beban'>('laba_rugi')
  const [financeExpanded, setFinanceExpanded] = useState(true)
  const [products, setProducts] = useState<Product[]>(() => {
    if (restored.data.products) {
      const seedMap = new Map(initialProducts.map((p) => [p.id, p]))
      const merged = restored.data.products.map((p) => {
        const seed = seedMap.get(p.id)
        return seed ? { ...seed, ...p, image: p.image || seed.image } : p
      })
      const restoredIds = new Set(restored.data.products.map((p) => p.id))
      const deleted = new Set(restored.data.deletedProductIds ?? [])
      initialProducts.forEach((p) => {
        if (!restoredIds.has(p.id) && !deleted.has(p.id)) merged.push(p)
      })
      return merged
    }
    return initialProducts
  })
  const [deletedProductIds, setDeletedProductIds] = useState<string[]>(restored.data.deletedProductIds ?? [])
  const [productToDelete, setProductToDelete] = useState<Product | null>(null)
  const [confirmResetAllStock, setConfirmResetAllStock] = useState(false)
  const [confirmResetFinance, setConfirmResetFinance] = useState(false)
  const [showBarcodePrint, setShowBarcodePrint] = useState(false)
  const [showBarcodePreview, setShowBarcodePreview] = useState(false)
  const [sales, setSales] = useState<Sale[]>(restored.data.sales ?? initialSales)
  const [notice, setNotice] = useState('')
  const [barcodeInput, setBarcodeInput] = useState('')
  const barcodeInputRef = useRef<HTMLInputElement | null>(null)
  const productSearchRef = useRef<HTMLInputElement | null>(null)
  const [confirmingPayment, setConfirmingPayment] = useState(false)
  const [productQuery, setProductQuery] = useState('')
  const [catalogQuery, setCatalogQuery] = useState('')
  const [catalogSort, setCatalogSort] = useState<CatalogSort>(() => {
    try {
      const saved = localStorage.getItem('globaliti_catalog_sort')
      if (saved) return saved as CatalogSort
    } catch {}
    return 'manual'
  })
  const [catalogMode, setCatalogMode] = useState<'cards' | 'table'>(() => {
    try {
      const saved = localStorage.getItem('globaliti_catalog_mode')
      if (saved === 'cards' || saved === 'table') return saved
    } catch {}
    return 'cards'
  })
  const [resetFinanceRestoreStock, setResetFinanceRestoreStock] = useState(true)
  const [zoomFactor, setZoomFactor] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('globaliti_zoom_factor')
      if (saved) {
        const parsed = parseFloat(saved)
        if (!isNaN(parsed) && parsed >= 0.5 && parsed <= 2.0) {
          return Math.round(parsed * 100) / 100
        }
      }
    } catch {}
    return 1.0
  })
  const [profile, setProfile] = useState<BusinessProfile>(restored.data.profile ?? DEFAULT_PROFILE)
  const [reordering, setReordering] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const productGridRef = useRef<HTMLDivElement | null>(null)
  const dragPointerY = useRef<number | null>(null)
  const [showProductForm, setShowProductForm] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [productForm, setProductForm] = useState<ProductForm>({
    barcode: '',
    name: '',
    price: 5000,
    stock: 10,
  })
  const [stockProduct, setStockProduct] = useState<Product | null>(null)
  const [stockDelta, setStockDelta] = useState('')
  const [stockReason, setStockReason] = useState<StockReason>('Stok masuk')
  const [cart, setCart] = useState<SaleItem[]>([])
  const [paymentMethod, setPaymentMethod] = useState<'Tunai' | 'QRIS'>('Tunai')
  const [paymentHotkeys, setPaymentHotkeys] = useState<PaymentHotkeys>(restored.data.paymentHotkeys ?? defaultPaymentHotkeys)
  const [saleComplete, setSaleComplete] = useState<Sale | null>(null)
  const [expenses, setExpenses] = useState<Expense[]>(restored.data.expenses ?? initialExpenses)
  const [aiMessages, setAiMessages] = useState<AiMessage[]>(restored.data.aiMessages ?? [defaultAiWelcomeMessage])
  const [groqEnabled, setGroqEnabled] = useState(false)
  const [openAdvancedSeq, setOpenAdvancedSeq] = useState(0)
  useEffect(() => {
    fetchGroqKeyStatus().then((status) => setGroqEnabled(status.configured))
  }, [])

  const shellRef = useRef<HTMLDivElement | null>(null)
  const sidebarRef = useRef<HTMLElement | null>(null)

  // Terapkan skala zoom aplikasi dan simpan ke localStorage
  useEffect(() => {
    try {
      ;(document.documentElement.style as any).zoom = String(zoomFactor)
      document.documentElement.style.setProperty('--gc-zoom', String(zoomFactor))
      localStorage.setItem('globaliti_zoom_factor', String(zoomFactor))
    } catch {}
  }, [zoomFactor])

  // Sinkronkan tinggi aktual navigasi atas pada layar sempit (menghindari overlap topbar)
  useEffect(() => {
    const sidebar = sidebarRef.current
    const shell = shellRef.current
    if (!sidebar || !shell) return
    const syncChromeHeight = () => {
      shell.style.setProperty('--gc-mobile-chrome-h', `${sidebar.offsetHeight}px`)
    }
    syncChromeHeight()
    const observer = new ResizeObserver(syncChromeHeight)
    observer.observe(sidebar)
    return () => observer.disconnect()
  }, [])

  // Pastikan pill navigasi aktif terlihat di bilah horizontal mobile
  useEffect(() => {
    if (!window.matchMedia('(max-width: 940px)').matches) return
    const active = sidebarRef.current?.querySelector<HTMLElement>('.nav-subitem.active, .nav-item.active')
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [view, financeTab])

  // Listener pintasan keyboard dan scroll mouse untuk zoom in/out
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd' || e.code === 'Equal') {
          e.preventDefault()
          setZoomFactor((prev) => Math.min(2.0, Math.round((prev + 0.05) * 100) / 100))
        } else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract' || e.code === 'Minus') {
          e.preventDefault()
          setZoomFactor((prev) => Math.max(0.5, Math.round((prev - 0.05) * 100) / 100))
        } else if (e.key === '0' || e.code === 'Numpad0' || e.code === 'Digit0') {
          e.preventDefault()
          setZoomFactor(1.0)
        }
      }
    }

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault()
        const delta = e.deltaY < 0 ? 0.05 : -0.05
        setZoomFactor((prev) => Math.min(2.0, Math.max(0.5, Math.round((prev + delta) * 100) / 100)))
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('wheel', handleWheel)
    }
  }, [])

  const handleSetCatalogSort = (newSort: CatalogSort) => {
    setCatalogSort(newSort)
    try {
      localStorage.setItem('globaliti_catalog_sort', newSort)
    } catch {}
  }

  const handleSetCatalogMode = (newMode: 'cards' | 'table') => {
    setCatalogMode(newMode)
    try {
      localStorage.setItem('globaliti_catalog_mode', newMode)
    } catch {}
  }

  const localDataRef = useRef({ products, sales, expenses, aiMessages, paymentHotkeys, profile, deletedProductIds })
  localDataRef.current = { products, sales, expenses, aiMessages, paymentHotkeys, profile, deletedProductIds }
  const batchIdCounterRef = useRef(0)
  const isWebDriver = typeof navigator !== 'undefined' && Boolean(navigator.webdriver)
  const serverRevRef = useRef(0)
  const serverOnlineRef = useRef(false)
  const refreshTimerRef = useRef<number | null>(null)
  const skipNextLocalSaveRef = useRef(false)
  const completingSaleRef = useRef(false)
  const [syncDisconnected, setSyncDisconnected] = useState(false)
  const [isRemoteClient, setIsRemoteClient] = useState(false)
  const [serverHydrated, setServerHydrated] = useState(() => isWebDriver)

  const applyServerSnapshot = (data: Partial<StoreData>, rev?: number) => {
    if (typeof rev === 'number' && rev > 0) {
      serverRevRef.current = Math.max(serverRevRef.current, rev)
    }
    if (data.products) setProducts(data.products)
    if (data.sales) setSales(data.sales)
    if (data.expenses) setExpenses(data.expenses)
    if (data.profile) setProfile(data.profile)
    if (data.paymentHotkeys) setPaymentHotkeys(data.paymentHotkeys)
    if (data.deletedProductIds) setDeletedProductIds(data.deletedProductIds)
    if (data.aiMessages) {
      setAiMessages((current) => {
        const localStreaming = current.filter((m) => m.streaming)
        if (localStreaming.length === 0) return data.aiMessages!
        const merged = [...data.aiMessages!]
        const ids = new Set(merged.map((m) => m.id))
        for (const msg of localStreaming) {
          if (!ids.has(msg.id)) merged.push(msg)
        }
        return merged
      })
    }
  }

  const refreshFromServer = async () => {
    if (isWebDriver || !serverOnlineRef.current) return
    const res = await fetchServerStore()
    if (!res.ok) return
    if (typeof res.rev === 'number' && res.rev < serverRevRef.current) return
    if (typeof res.rev === 'number') {
      serverRevRef.current = Math.max(serverRevRef.current, res.rev)
    }
    if (res.data) {
      applyServerSnapshot(res.data, res.rev)
    }
  }

  const noteRev = (rev?: number) => {
    if (typeof rev !== 'number' || rev <= serverRevRef.current) return
    if (rev === serverRevRef.current + 1) {
      serverRevRef.current = rev
      return
    }
    // Ada perubahan dari komputer lain di antara rev sebelumnya dan rev ini:
    // jangan lompati rev agar Nota/stok/beban dari komputer lain ikut ditarik.
    void refreshFromServer()
  }

  useEffect(() => {
    if (storageBlocked || isWebDriver) return

    fetchServerStore()
      .then((res) => {
        if (!res.ok) return
        serverOnlineRef.current = true
        if (typeof res.rev === 'number') serverRevRef.current = res.rev
        window.electronAPI?.network?.getConfig().then((cfg) => {
          if (cfg?.config?.mode === 'client') setIsRemoteClient(true)
        }).catch(() => {})
        const hasRealLocalData = Boolean(
          (restored.data.sales && restored.data.sales.some((s) => !s.sample)) ||
          (restored.data.expenses && restored.data.expenses.some((e) => !e.sample)) ||
          (restored.data.deletedProductIds && restored.data.deletedProductIds.length > 0)
        )
        if (res.empty || (res.isDefaultSeed && hasRealLocalData)) {
          migrateLocalStoreToServer(localDataRef.current)
            .then((mig) => {
              if (mig.rev) serverRevRef.current = Math.max(serverRevRef.current, mig.rev)
            })
            .catch(() => {})
          return
        }
        if (res.data) {
          applyServerSnapshot(res.data, res.rev)
        }
      })
      .catch(() => {})
      .finally(() => {
        setServerHydrated(true)
      })
  }, [storageBlocked, restored.data, isWebDriver])

  // Langganan pembaruan real-time (SSE) agar perubahan dari komputer lain langsung tampil
  useEffect(() => {
    if (storageBlocked || isWebDriver || !serverHydrated || !serverOnlineRef.current) return
    const unsubscribe = subscribeStoreEvents({
      onReady: ({ rev }) => {
        setSyncDisconnected(false)
        if (rev > serverRevRef.current) {
          refreshFromServer()
        }
      },
      onChange: (payload) => {
        if (payload.rev <= serverRevRef.current) return
        if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = window.setTimeout(() => {
          refreshTimerRef.current = null
          refreshFromServer()
        }, 120)
      },
      onConnectionChange: (connected) => {
        setSyncDisconnected(!connected)
      },
    })
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }
      unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageBlocked, isWebDriver, serverHydrated])

  useEffect(() => {
    if (storageBlocked || !serverHydrated) return
    if (skipNextLocalSaveRef.current) {
      skipNextLocalSaveRef.current = false
      return
    }
    try {
      // Cache lokal saja: perubahan ke server SQLite dikirim lewat endpoint atomik per aksi
      saveStoreLocal({ products, sales, expenses, aiMessages, paymentHotkeys, profile, deletedProductIds })
      setStorageError('')
    } catch {
      setStorageError('Penyimpanan lokal gagal. Ekspor cadangan sebelum melanjutkan.')
    }
  }, [products, sales, expenses, aiMessages, paymentHotkeys, profile, deletedProductIds, storageBlocked, serverHydrated])

  // Sinkronisasi lintas-tab berbasis event storage saat aplikasi berjalan di mode lokal (tanpa SSE server)
  useEffect(() => {
    if (storageBlocked) return
    const handleStorage = (event: StorageEvent) => {
      if (serverOnlineRef.current) return
      if (event.key !== STORE_KEY || !event.newValue) return
      try {
        const parsed = JSON.parse(event.newValue)
        if (parsed?.version !== 1 || !parsed?.data || typeof parsed.data !== 'object') return
        const normalized = normalizeStoreData(parsed.data)
        skipNextLocalSaveRef.current = true
        applyServerSnapshot(normalized)
      } catch {
        // Abaikan payload storage rusak dari tab lain
      }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageBlocked])

  useEffect(() => {
    if (view !== 'pos') return

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Abaikan jika tombol modifier aktif (Ctrl, Alt, Meta/Cmd)
      if (e.ctrlKey || e.altKey || e.metaKey) return

      const targetEl = e.target as HTMLElement | null
      const activeEl = document.activeElement as HTMLElement | null

      // PENTING: Jangan pernah mencegat atau mengalihkan keystroke jika pengguna sedang
      // berada di dalam panel Asisten AI (.assistant-panel, .ai-page, form ai), atau modal dialog apa pun
      const isInsideAssistantOrDialog =
        Boolean(targetEl?.closest?.('.assistant-panel, #assistant-panel, .ai-page, .ai-floating, .ai-input-form, .modal-backdrop-globaliti, .modal-backdrop, [role="dialog"]')) ||
        Boolean(activeEl?.closest?.('.assistant-panel, #assistant-panel, .ai-page, .ai-floating, .ai-input-form, .modal-backdrop-globaliti, .modal-backdrop, [role="dialog"]'))

      if (isInsideAssistantOrDialog) {
        return
      }

      const inputEl = barcodeInputRef.current
      const isInputFocused = !!activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        (activeEl as HTMLElement).isContentEditable
      )

      // Prioritas 1: Pintasan Hotkey Pembayaran Kasir (default: "1" Tunai, "2" QRIS)
      // PENTING: Hotkey HANYA boleh aktif jika pengguna TIDAK sedang fokus pada kotak input apa pun
      if (!isInputFocused) {
        const pressed = e.key.toUpperCase()
        const tunaiKey = (paymentHotkeys.tunai || '1').toUpperCase()
        const qrisKey = (paymentHotkeys.qris || '2').toUpperCase()

        if (pressed === tunaiKey) {
          e.preventDefault()
          setPaymentMethod('Tunai')
          return
        }
        if (pressed === qrisKey) {
          e.preventDefault()
          setPaymentMethod('QRIS')
          return
        }
      }

      // "/" memfokuskan kolom cari produk (seperti pintasan cari di banyak aplikasi web)
      if (e.key === '/' && !isInputFocused) {
        e.preventDefault()
        productSearchRef.current?.focus()
        return
      }

      // Prioritas 2: Arahkan segala input angka 0-9 ke barcode input box
      if (e.key >= '0' && e.key <= '9') {
        if (!inputEl) return

        if (document.activeElement !== inputEl) {
          e.preventDefault()
          inputEl.focus()
          const len = inputEl.value.length
          inputEl.setSelectionRange(len, len)
          setBarcodeInput((prev) => prev + e.key)
        }
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [view, paymentHotkeys, barcodeInput])

  // Enter selalu berarti "Bayar", walau fokus ada di tombol lain (fase capture mencegah tombol itu
  // ikut terklik). Alurnya: Enter membuka konfirmasi, Enter lagi membayar, Enter lagi menutup struk.
  // Kolom teks tetap memakai Enter sendiri (input barcode menambah produk). Enter yang ditahan diabaikan
  // supaya tidak melewati konfirmasi dan struk.
  const onEnterRef = useRef<(e: KeyboardEvent) => void>(() => {})
  onEnterRef.current = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
    if (saleComplete) {
      e.preventDefault()
      setSaleComplete(null)
      return
    }
    if (confirmingPayment) {
      e.preventDefault()
      confirmPayment()
      return
    }
    if (view !== 'pos') return
    const target = e.target as HTMLElement | null
    if (target?.closest?.('input, textarea, [contenteditable="true"], .assistant-panel, #assistant-panel, .ai-page, .ai-floating, .ai-input-form, [role="dialog"]')) return
    if (cart.length === 0) return
    e.preventDefault()
    setConfirmingPayment(true)
  }

  useEffect(() => {
    const onEnter = (e: KeyboardEvent) => onEnterRef.current(e)
    window.addEventListener('keydown', onEnter, true)
    return () => window.removeEventListener('keydown', onEnter, true)
  }, [])

  useEffect(() => {
    if (!confirmingPayment) return
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmingPayment(false)
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [confirmingPayment])

  const exportBackup = () => {
    const content = JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data: { products, sales, expenses, aiMessages, profile, deletedProductIds } }, null, 2)
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `globaliti-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // "Hari ini" hanya nota bertanggal hari ini; nota lama tanpa tanggal tidak dihitung.
  const todayKey = localDateKey()
  const todaySales = sales.filter((sale) => sale.date === todayKey)
  const todaySalesTotal = todaySales.reduce((sum, sale) => sum + sale.total, 0)
  const hasSampleData = sales.some((sale) => sale.sample) || expenses.some((expense) => expense.sample)
  const cartCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart])
  const cartTotal = useMemo(() => cart.reduce((sum, item) => sum + item.quantity * item.price, 0), [cart])

  const notify = (message: string) => {
    setNotice(message)
    if (typeof navigator !== 'undefined' && navigator.webdriver) {
      window.setTimeout(() => setNotice(''), 1000)
    }
  }

  const filteredProducts = products.filter((product) => product.active && `${product.name} ${product.barcode}`.toLowerCase().includes(productQuery.toLowerCase()))
  // Pembeli = jumlah nota yang memuat produk; terjual = jumlah unit. Dihitung dari seluruh riwayat nota.
  const salesByProduct = useMemo(() => {
    const totals = new Map<string, { buyers: number; units: number }>()
    for (const sale of sales) {
      for (const item of sale.items) {
        const entry = totals.get(item.productId) ?? { buyers: 0, units: 0 }
        entry.units += item.quantity
        totals.set(item.productId, entry)
      }
      for (const productId of new Set(sale.items.map((item) => item.productId))) {
        const entry = totals.get(productId)
        if (entry) entry.buyers += 1
      }
    }
    return totals
  }, [sales])
  const soldOf = (id: string) => salesByProduct.get(id) ?? { buyers: 0, units: 0 }
  const catalogProducts = products
    .filter((product) => `${product.name} ${product.barcode}`.toLowerCase().includes(catalogQuery.toLowerCase()))
    .sort((a, b) => {
      switch (catalogSort) {
        case 'buyers': return soldOf(b.id).buyers - soldOf(a.id).buyers || soldOf(b.id).units - soldOf(a.id).units
        case 'units': return soldOf(b.id).units - soldOf(a.id).units || soldOf(b.id).buyers - soldOf(a.id).buyers
        case 'stock-high': return b.stock - a.stock
        case 'stock-low': return a.stock - b.stock
        case 'name': return a.name.localeCompare(b.name, 'id')
        case 'price-high': return b.price - a.price
        case 'price-low': return a.price - b.price
        case 'active-first': return Number(b.active) - Number(a.active)
        case 'inactive-first': return Number(a.active) - Number(b.active)
        default: return 0
      }
    })
  const productById = (id: string) => products.find((product) => product.id === id)

  // Urutan daftar produk adalah urutan array `products`, jadi ikut tersimpan di penyimpanan lokal & server.
  const moveProduct = (id: string, to: 'first' | 'last' | 'earlier' | 'later' | { onto: string }) => {
    const current = localDataRef.current.products
    const from = current.findIndex((product) => product.id === id)
    if (from < 0) return
    let dest: number
    if (to === 'first') dest = 0
    else if (to === 'last') dest = current.length - 1
    else if (typeof to === 'object') dest = current.findIndex((product) => product.id === to.onto)
    else {
      // Geser melewati produk aktif terdekat; produk nonaktif tidak tampil di kasir
      const step = to === 'earlier' ? -1 : 1
      dest = from + step
      while (dest >= 0 && dest < current.length && !current[dest].active) dest += step
    }
    if (dest < 0 || dest >= current.length || dest === from) return
    const next = [...current]
    const [item] = next.splice(from, 1)
    next.splice(dest, 0, item)
    setProducts(next)
    if (serverOnlineRef.current) {
      apiReorderProducts(next.map((p) => p.id)).then((res) => {
        if (res.ok) noteRev(res.rev)
        else {
          notify(res.error || 'Gagal menyimpan urutan produk')
          refreshFromServer()
        }
      })
    }
  }

  // Browser tidak selalu menggulir daftar saat tile diseret ke tepinya, jadi digulir manual
  // selama menyeret: makin dekat ke tepi atas/bawah, makin cepat.
  useEffect(() => {
    if (!dragId) return
    const timer = window.setInterval(() => {
      const grid = productGridRef.current
      const y = dragPointerY.current
      if (!grid || y === null) return
      const rect = grid.getBoundingClientRect()
      const zone = 72
      if (y < rect.top + zone) grid.scrollTop -= Math.min(24, Math.ceil((rect.top + zone - y) / 3))
      else if (y > rect.bottom - zone) grid.scrollTop += Math.min(24, Math.ceil((y - (rect.bottom - zone)) / 3))
    }, 16)
    return () => {
      window.clearInterval(timer)
      dragPointerY.current = null
    }
  }, [dragId])

  // Setelah dipindah, tile tetap terlihat di daftar yang bisa digulir
  const keepProductInView = (id: string) => {
    requestAnimationFrame(() => {
      const grid = productGridRef.current
      const tile = grid?.querySelector<HTMLElement>(`[data-product-id="${id}"]`)
      if (!grid || !tile) return
      const gridRect = grid.getBoundingClientRect()
      const tileRect = tile.getBoundingClientRect()
      if (tileRect.top < gridRect.top) grid.scrollTop -= gridRect.top - tileRect.top
      else if (tileRect.bottom > gridRect.bottom) grid.scrollTop += tileRect.bottom - gridRect.bottom
    })
  }

  const moveProductAndShow = (id: string, to: Parameters<typeof moveProduct>[1]) => {
    moveProduct(id, to)
    keepProductInView(id)
  }

  const toggleReordering = () => {
    setProductQuery('')
    setDragId(null)
    setDragOverId(null)
    setReordering((current) => !current)
  }
  const inventoryValue = useMemo(() => products.reduce((sum, product) => sum + product.stock * estimateCost(product.price, costRatio(profile)), 0), [products, profile])

  const productActions = (product: Product) => (
    <>
      <button
        type="button"
        className="box-btn-adjust"
        title="Sesuaikan stok"
        aria-label="Sesuaikan stok"
        onClick={() => openStockAdjustment(product)}
      >
        <Package size={16} weight="bold" />
        <span>Stok</span>
      </button>
      <button
        type="button"
        className="box-btn-edit"
        title="Edit produk"
        onClick={() => openEditProduct(product)}
      >
        <PencilSimple size={16} />
        <span>Edit</span>
      </button>
      <span className="box-btn-group">
      <button
        type="button"
        className={`box-btn-toggle ${product.active ? 'active' : 'inactive'}`}
        title={product.active ? 'Nonaktifkan produk' : 'Aktifkan produk'}
        onClick={() => toggleProduct(product)}
      >
        <Power size={16} />
      </button>
      <button
        type="button"
        className="box-btn-delete"
        title="Hapus produk dari katalog"
        aria-label={`Hapus produk ${product.name} dari katalog`}
        onClick={() => setProductToDelete(product)}
      >
        <Trash size={16} />
      </button>
      </span>
    </>
  )

  // Nota lama menyimpan id produk, jadi riwayat penjualan tetap utuh; produknya tampil sebagai "Produk dihapus".
  const deleteProduct = async (product: Product) => {
    setProductToDelete(null)
    if (serverOnlineRef.current) {
      const res = await apiDeleteProduct(product.id)
      if (!res.ok) {
        notify(res.error || 'Gagal menghapus produk')
        await refreshFromServer()
        return
      }
      noteRev(res.rev)
      if (res.deletedProductIds) setDeletedProductIds(res.deletedProductIds)
    } else {
      setDeletedProductIds((current) => (current.includes(product.id) ? current : [...current, product.id]))
    }
    setProducts((current) => current.filter((item) => item.id !== product.id))
    setCart((current) => current.filter((item) => item.productId !== product.id))
    notify(`${product.name} dihapus dari katalog`)
  }

  const openAddProduct = () => {
    setEditingProduct(null)
    setProductForm({ barcode: '', name: '', price: 5000, stock: 10 })
    setShowProductForm(true)
  }

  const openEditProduct = (product: Product) => {
    setEditingProduct(product)
    setProductForm({ barcode: product.barcode, name: product.name, price: product.price, stock: product.stock, image: product.image, barcodeGenerated: product.barcodeGenerated })
    setShowProductForm(true)
  }

  const updateProductForm = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = event.target
    setProductForm((current) => ({
      ...current,
      [name]: ['price', 'stock'].includes(name) ? (value === '' ? '' : Number(value)) : value,
      // Barcode yang diketik atau dipindai sendiri bukan barcode buatan aplikasi
      ...(name === 'barcode' ? { barcodeGenerated: undefined } : {}),
    }))
  }

  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const chooseProductImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const image = await fileToProductImage(file)
      setProductForm((current) => ({ ...current, image }))
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Gambar tidak dapat dibaca')
    }
  }
  // Foto unggahan saja yang bisa dihapus; produk bawaan kembali ke gambar aslinya.
  const hasCustomImage = Boolean(productForm.image?.startsWith('data:'))
  const productFormImage = productForm.image || getProductImage(editingProduct?.id)

  useEffect(() => {
    if (!showBarcodePreview) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setShowBarcodePreview(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [showBarcodePreview])

  const generateBarcode = () =>
    setProductForm((current) => ({ ...current, barcode: generateEan13(new Set(products.map((product) => product.barcode))), barcodeGenerated: true }))

  const submitProduct = async (event: FormEvent) => {
    event.preventDefault()
    const duplicate = products.some((product) => product.barcode === productForm.barcode && (!editingProduct || product.id !== editingProduct.id))
    if (duplicate) {
      notify('Barcode sudah digunakan produk lain')
      return
    }
    if (!productForm.name.trim() || !productForm.barcode.trim()) {
      notify('Nama produk dan barcode wajib diisi')
      return
    }
    const form = event.currentTarget as HTMLFormElement
    const rawPrice = (form.elements.namedItem('price') as HTMLInputElement | null)?.value ?? ''
    const rawStock = (form.elements.namedItem('stock') as HTMLInputElement | null)?.value ?? ''
    if (rawPrice.trim() === '') {
      notify('Harga jual wajib diisi')
      return
    }
    if (rawStock.trim() === '') {
      notify('Stok awal wajib diisi')
      return
    }
    const parsedPrice = Number(rawPrice)
    const parsedStock = Number(rawStock)
    if (!Number.isFinite(parsedPrice) || !Number.isInteger(parsedPrice) || parsedPrice < 0 || parsedPrice > 1_000_000_000) {
      notify('Harga jual harus berupa angka bulat antara 0 dan 1.000.000.000')
      return
    }
    if (!Number.isFinite(parsedStock) || !Number.isInteger(parsedStock) || parsedStock < 0 || parsedStock > 1_000_000_000) {
      notify('Stok awal harus berupa angka bulat antara 0 dan 1.000.000.000')
      return
    }
    const cleanName = productForm.name.trim()
    const validatedForm = { ...productForm, name: cleanName, price: parsedPrice, stock: parsedStock }
    if (editingProduct) {
      if (serverOnlineRef.current) {
        const res = await apiUpdateProduct(editingProduct.id, validatedForm)
        if (!res.ok || !res.product) {
          notify(res.error || 'Gagal memperbarui produk')
          if (res.status === 409) await refreshFromServer()
          return
        }
        noteRev(res.rev)
        setProducts((current) => current.map((product) => product.id === editingProduct.id ? res.product! : product))
      } else {
        setProducts((current) => current.map((product) => product.id === editingProduct.id ? { ...product, ...validatedForm } : product))
      }
      notify('Produk diperbarui')
    } else {
      if (serverOnlineRef.current) {
        const res = await apiCreateProduct(validatedForm)
        if (!res.ok || !res.product) {
          notify(res.error || 'Gagal menambahkan produk')
          if (res.status === 409) await refreshFromServer()
          return
        }
        noteRev(res.rev)
        setProducts((current) => [res.product!, ...current])
      } else {
        const newProduct: Product = { id: `p${Date.now()}`, ...validatedForm, active: true }
        setProducts((current) => [newProduct, ...current])
      }
      notify('Produk baru ditambahkan')
    }
    setShowProductForm(false)
  }

  const toggleProduct = async (product: Product) => {
    const nextActive = !product.active
    if (serverOnlineRef.current) {
      const res = await apiToggleProductActive(product.id, nextActive)
      if (!res.ok || !res.product) {
        notify(res.error || 'Gagal mengubah status produk')
        await refreshFromServer()
        return
      }
      noteRev(res.rev)
      setProducts((current) => current.map((item) => item.id === product.id ? res.product! : item))
      return
    }
    setProducts((current) => current.map((item) => item.id === product.id ? { ...item, active: nextActive } : item))
  }

  const openStockAdjustment = (product: Product) => {
    setStockProduct(product)
    setStockDelta('')
    setStockReason('Stok masuk')
  }

  const stockReasonMeta = {
    'Stok masuk': { label: 'Jumlah masuk', hint: 'Menambah stok', placeholder: '10', min: 1, tone: 'positive' },
    'Stok keluar': { label: 'Jumlah keluar', hint: 'Mengurangi stok', placeholder: '5', min: 1, tone: 'danger' },
    'Rusak atau hilang': { label: 'Jumlah rusak / hilang', hint: 'Mengurangi stok', placeholder: '2', min: 1, tone: 'danger' },
    'Koreksi stok': { label: 'Stok baru', hint: 'Hasil hitung fisik', placeholder: '17', min: 0, tone: 'signature' },
  } as const

  const submitStockAdjustment = async (event: FormEvent) => {
    event.preventDefault()
    if (!stockProduct || stockDelta.trim() === '') return
    const qty = Number(stockDelta)
    const isCorrection = stockReason === 'Koreksi stok'
    const isOut = stockReason === 'Stok keluar' || stockReason === 'Rusak atau hilang'
    if (!Number.isInteger(qty) || (isCorrection ? qty < 0 : qty <= 0)) {
      notify(isCorrection ? 'Stok baru harus berupa angka bulat 0 atau lebih' : 'Jumlah harus berupa angka bulat lebih dari 0')
      return
    }
    const delta = isCorrection ? qty - stockProduct.stock : isOut ? -qty : qty
    if (delta === 0) return
    const nextStock = stockProduct.stock + delta
    if (nextStock < 0) {
      notify('Stok akhir tidak boleh negatif')
      return
    }
    if (serverOnlineRef.current) {
      const payload = isCorrection ? { setStock: qty } : { delta }
      const res = await apiAdjustProductStock(stockProduct.id, payload)
      if (!res.ok || !res.product) {
        notify(res.error || 'Gagal memperbarui stok')
        await refreshFromServer()
        return
      }
      noteRev(res.rev)
      setProducts((current) => current.map((product) => product.id === stockProduct.id ? res.product! : product))
      notify(`Stok ${stockProduct.name} diperbarui menjadi ${res.product.stock}`)
      setStockProduct(null)
      return
    }
    setProducts((current) => current.map((product) => product.id === stockProduct.id ? { ...product, stock: nextStock } : product))
    notify(`Stok ${stockProduct.name} diperbarui menjadi ${nextStock}`)
    setStockProduct(null)
  }


  const addToCart = (product: Product) => {
    const inCart = cart.find((item) => item.productId === product.id)
    const currentQuantity = inCart?.quantity ?? 0
    if (currentQuantity + 1 > product.stock) {
      notify(`Stok ${product.name} tidak mencukupi`)
      return
    }
    setCart((currentCart) => {
      const existing = currentCart.find((item) => item.productId === product.id)
      if (existing) {
        return currentCart.map((item) => item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item)
      }
      return [...currentCart, { productId: product.id, quantity: 1, price: product.price }]
    })
  }

  const handleBarcode = (event: FormEvent) => {
    event.preventDefault()
    const scanned = barcodeInput.trim()
    const product = products.find((item) => item.barcode === scanned && item.active)
    if (!product) {
      notify('Barcode tidak ditemukan')
      setBarcodeInput('')
      return
    }
    addToCart(product)
    setBarcodeInput('')
  }

  const updateQuantity = (productId: string, nextQuantity: number) => {
    const product = productById(productId)
    if (!product || nextQuantity < 1) return
    if (nextQuantity > product.stock) {
      notify(`Stok tersisa ${product.stock}`)
      return
    }
    setCart((currentCart) => currentCart.map((item) => item.productId === productId ? { ...item, quantity: nextQuantity } : item))
  }

  const removeFromCart = (productId: string) => {
    setCart((currentCart) => currentCart.filter((item) => item.productId !== productId))
  }

  const completeSale = async (): Promise<boolean> => {
    if (cart.length === 0 || completingSaleRef.current) return false
    completingSaleRef.current = true
    try {
      const now = new Date()
      const saleDate = localDateKey(now)
      const saleTime = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

      if (serverOnlineRef.current) {
        const res = await apiCreateSale({
          items: cart,
          payment: paymentMethod,
          date: saleDate,
          time: saleTime,
        })
        if (!res.ok || !res.sale) {
          notify(res.error || 'Gagal menyimpan transaksi')
          await refreshFromServer()
          return false
        }
        noteRev(res.rev)
        if (res.products && res.products.length > 0) {
          const updatedMap = new Map(res.products.map((p) => [p.id, p]))
          setProducts((currentProducts) => currentProducts.map((p) => updatedMap.get(p.id) ?? p))
        }
        setSales((currentSales) => (currentSales.some((s) => s.id === res.sale!.id) ? currentSales : [res.sale!, ...currentSales]))
        setSaleComplete(res.sale)
        setCart([])
        return true
      }

      const executeLocalCheckout = (): boolean => {
        let latestProducts = localDataRef.current.products
        let latestSales = localDataRef.current.sales
        let latestStore: Partial<StoreData> = {}
        try {
          latestStore = loadStore()
          if (Array.isArray(latestStore.products) && latestStore.products.length > 0) {
            latestProducts = latestStore.products
          }
          if (Array.isArray(latestStore.sales)) {
            latestSales = latestStore.sales
          }
        } catch {
          // Gunakan state memori jika localStorage belum terbaca
        }

        const mergedCart = new Map<string, { productId: string; quantity: number; price: number }>()
        for (const item of cart) {
          const existing = mergedCart.get(item.productId)
          if (existing) existing.quantity += item.quantity
          else mergedCart.set(item.productId, { productId: item.productId, quantity: item.quantity, price: item.price })
        }

        const productMap = new Map(latestProducts.map((p) => [p.id, p]))
        const itemsWithStock: SaleItem[] = []
        let total = 0

        for (const entry of mergedCart.values()) {
          const prod = productMap.get(entry.productId)
          if (!prod) {
            skipNextLocalSaveRef.current = true
            localDataRef.current = { ...localDataRef.current, products: latestProducts, sales: latestSales }
            setProducts(latestProducts)
            setSales(latestSales)
            notify('Produk sudah dihapus atau tidak ditemukan')
            return false
          }
          if (prod.stock < entry.quantity) {
            skipNextLocalSaveRef.current = true
            localDataRef.current = { ...localDataRef.current, products: latestProducts, sales: latestSales }
            setProducts(latestProducts)
            setSales(latestSales)
            notify(`Stok ${prod.name} tidak mencukupi (tersisa ${prod.stock})`)
            return false
          }
          const stockAfter = prod.stock - entry.quantity
          itemsWithStock.push({
            productId: prod.id,
            quantity: entry.quantity,
            price: entry.price,
            stockAfter,
          })
          total += entry.price * entry.quantity
        }

        const sale: Sale = {
          id: nextSaleId(latestSales),
          date: saleDate,
          time: saleTime,
          items: itemsWithStock,
          total,
          payment: paymentMethod,
        }
        const nextProducts = latestProducts.map((product) => {
          const entry = mergedCart.get(product.id)
          return entry ? { ...product, stock: product.stock - entry.quantity } : product
        })
        const nextSales = [sale, ...latestSales]
        const nextData: StoreData = {
          products: nextProducts,
          sales: nextSales,
          expenses: Array.isArray(latestStore.expenses) ? latestStore.expenses : localDataRef.current.expenses,
          aiMessages: Array.isArray(latestStore.aiMessages) ? latestStore.aiMessages : localDataRef.current.aiMessages,
          paymentHotkeys: latestStore.paymentHotkeys ?? localDataRef.current.paymentHotkeys,
          profile: latestStore.profile ?? localDataRef.current.profile,
          deletedProductIds: Array.isArray(latestStore.deletedProductIds)
            ? latestStore.deletedProductIds
            : localDataRef.current.deletedProductIds,
        }

        saveStoreLocal(nextData)
        skipNextLocalSaveRef.current = true
        localDataRef.current = { ...localDataRef.current, ...nextData }
        setProducts(nextProducts)
        setSales(nextSales)
        setSaleComplete(sale)
        setCart([])
        return true
      }

      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        return await navigator.locks.request('globaliti_store_checkout', () => executeLocalCheckout())
      }
      return executeLocalCheckout()
    } finally {
      completingSaleRef.current = false
    }
  }

  const startNewSale = () => setSaleComplete(null)

  const requestPayment = () => {
    if (cart.length > 0) setConfirmingPayment(true)
  }

  const confirmPayment = () => {
    setConfirmingPayment(false)
    void completeSale()
  }

  const rejectAiAction = (msg = 'Usulan asisten tidak valid dan tidak diterapkan'): string => msg

  const nextUniqueId = (prefix: string) => {
    batchIdCounterRef.current += 1
    return `${prefix}${Date.now()}-${batchIdCounterRef.current}`
  }

  const handleAiAdjustStock = async (productId: string, delta: number, _reason: string): Promise<boolean | string> => {
    const amount = Number(delta)
    const currentProducts = localDataRef.current.products
    const target = currentProducts.find((p) => p.id === productId)
    if (!target || !Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) return rejectAiAction()
    if (target.stock + amount < 0) return `Stok ${target.name} tidak mencukupi (tersisa ${target.stock})`
    if (serverOnlineRef.current) {
      const res = await apiAdjustProductStock(productId, { delta: amount })
      if (!res.ok || !res.product) {
        await refreshFromServer()
        return res.error || 'Gagal menyinkronkan stok ke server'
      }
      noteRev(res.rev)
      const nextProducts = localDataRef.current.products.map((p) => (p.id === productId ? res.product! : p))
      localDataRef.current = { ...localDataRef.current, products: nextProducts }
      setProducts(nextProducts)
      return true
    }
    const nextProducts = currentProducts.map((p) => (p.id === productId ? { ...p, stock: p.stock + amount } : p))
    localDataRef.current = { ...localDataRef.current, products: nextProducts }
    setProducts(nextProducts)
    return true
  }

  const handleAiRecordSale = async (items: SaleItem[], payment: 'Tunai' | 'QRIS'): Promise<boolean | string> => {
    const currentProducts = localDataRef.current.products
    const currentSales = localDataRef.current.sales
    const cleanItems = Array.isArray(items)
      ? items.map((item) => ({ productId: String(item.productId), quantity: Number(item.quantity), price: Number(item.price) }))
      : []
    const valid = cleanItems.length > 0 && cleanItems.every((item) =>
      currentProducts.some((p) => p.id === item.productId) && Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 10000 && isAmount(item.price))
    if (!valid) return rejectAiAction()
    const qtyByProduct = new Map<string, number>()
    for (const item of cleanItems) {
      const nextQty = (qtyByProduct.get(item.productId) ?? 0) + item.quantity
      const prod = currentProducts.find((p) => p.id === item.productId)!
      if (nextQty > prod.stock) return `Stok ${prod.name} tidak mencukupi (tersisa ${prod.stock})`
      qtyByProduct.set(item.productId, nextQty)
    }
    const method = payment === 'QRIS' ? 'QRIS' : 'Tunai'
    const total = cleanItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
    const now = new Date()
    const saleDate = localDateKey(now)
    const saleTime = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

    if (serverOnlineRef.current) {
      const res = await apiCreateSale({ items: cleanItems, payment: method, date: saleDate, time: saleTime })
      if (!res.ok || !res.sale) {
        await refreshFromServer()
        return res.error || 'Gagal mencatat transaksi dari asisten AI'
      }
      noteRev(res.rev)
      if (res.products) {
        const updatedMap = new Map(res.products.map((p) => [p.id, p]))
        const nextProducts = localDataRef.current.products.map((p) => updatedMap.get(p.id) ?? p)
        localDataRef.current = { ...localDataRef.current, products: nextProducts }
        setProducts(nextProducts)
      }
      const nextSales = localDataRef.current.sales.some((s) => s.id === res.sale!.id)
        ? localDataRef.current.sales
        : [res.sale!, ...localDataRef.current.sales]
      localDataRef.current = { ...localDataRef.current, sales: nextSales }
      setSales(nextSales)
      return true
    }

    const stockById = new Map(currentProducts.map((p) => [p.id, p.stock]))
    const itemsWithStock = cleanItems.map((item) => {
      const nextStock = (stockById.get(item.productId) ?? 0) - item.quantity
      stockById.set(item.productId, nextStock)
      return { ...item, stockAfter: nextStock }
    })
    const sale: Sale = {
      id: nextSaleId(currentSales),
      date: saleDate,
      time: saleTime,
      items: itemsWithStock,
      total,
      payment: method,
    }
    const nextProducts = currentProducts.map((product) => ({
      ...product,
      stock: stockById.get(product.id) ?? product.stock,
    }))
    const nextSales = [sale, ...currentSales]
    localDataRef.current = { ...localDataRef.current, products: nextProducts, sales: nextSales }
    setProducts(nextProducts)
    setSales(nextSales)
    return true
  }

  const handleAiRecordExpense = async (description: string, amount: number): Promise<boolean | string> => {
    const label = String(description ?? '').trim().slice(0, 120)
    const value = Number(amount)
    if (!label || !isAmount(value) || !Number.isInteger(value) || value === 0) return rejectAiAction()
    const newExp: Expense = {
      id: nextUniqueId('exp-'),
      date: localDateKey(),
      label,
      amount: value,
    }
    if (serverOnlineRef.current) {
      const res = await apiCreateExpense(newExp)
      if (!res.ok || !res.expense) {
        await refreshFromServer()
        return res.error || 'Gagal menyinkronkan beban ke server'
      }
      noteRev(res.rev)
      const nextExpenses = [res.expense, ...localDataRef.current.expenses]
      localDataRef.current = { ...localDataRef.current, expenses: nextExpenses }
      setExpenses(nextExpenses)
      return true
    }
    const nextExpenses = [newExp, ...localDataRef.current.expenses]
    localDataRef.current = { ...localDataRef.current, expenses: nextExpenses }
    setExpenses(nextExpenses)
    return true
  }

  const handleAiUpdatePrice = async (productId: string, newPrice: number): Promise<boolean | string> => {
    const price = Number(newPrice)
    const currentProducts = localDataRef.current.products
    if (!currentProducts.some((p) => p.id === productId) || !isAmount(price) || !Number.isInteger(price)) return rejectAiAction()
    if (serverOnlineRef.current) {
      const res = await apiUpdateProduct(productId, { price })
      if (!res.ok || !res.product) {
        await refreshFromServer()
        return res.error || 'Gagal memperbarui harga di server'
      }
      noteRev(res.rev)
      const nextProducts = localDataRef.current.products.map((p) => (p.id === productId ? res.product! : p))
      localDataRef.current = { ...localDataRef.current, products: nextProducts }
      setProducts(nextProducts)
      return true
    }
    const nextProducts = currentProducts.map((product) => (product.id === productId ? { ...product, price } : product))
    localDataRef.current = { ...localDataRef.current, products: nextProducts }
    setProducts(nextProducts)
    return true
  }

  const handleAiAddProduct = async (data: Omit<Product, 'id' | 'active'>): Promise<boolean | string> => {
    const name = String(data?.name ?? '').trim()
    const barcode = String(data?.barcode ?? '').trim()
    const price = Number(data?.price)
    const stock = Number(data?.stock)
    if (!name || name.length > 100 || !barcode || barcode.length > 100 || !isAmount(price) || !Number.isInteger(price) || !isAmount(stock) || !Number.isInteger(stock)) return rejectAiAction()
    const currentProducts = localDataRef.current.products
    if (currentProducts.some((product) => product.barcode === barcode)) return 'Barcode sudah digunakan produk lain'
    // Gambar tidak pernah diterima dari asisten
    const newProd: Product = {
      id: nextUniqueId('p'),
      barcode,
      name,
      price,
      stock,
      active: true,
      ...(data?.barcodeGenerated ? { barcodeGenerated: true } : {}),
    }
    if (serverOnlineRef.current) {
      const res = await apiCreateProduct(newProd)
      if (!res.ok || !res.product) {
        await refreshFromServer()
        return res.error || 'Gagal menambahkan produk ke server'
      }
      noteRev(res.rev)
      const nextProducts = [res.product, ...localDataRef.current.products]
      localDataRef.current = { ...localDataRef.current, products: nextProducts }
      setProducts(nextProducts)
      return true
    }
    const nextProducts = [newProd, ...currentProducts]
    localDataRef.current = { ...localDataRef.current, products: nextProducts }
    setProducts(nextProducts)
    return true
  }

  const handleAiUpdateSale = async (
    saleId: string,
    updates: { itemUpdates?: Array<{ productId: string; quantity: number }>; payment?: 'Tunai' | 'QRIS'; date?: string }
  ): Promise<boolean | string> => {
    const currentSales = localDataRef.current.sales
    const currentProducts = localDataRef.current.products
    const targetSale = currentSales.find((s) => s.id === saleId)
    if (!targetSale) return rejectAiAction()
    const hasPayment = updates?.payment !== undefined
    const hasDate = updates?.date !== undefined
    const rawItemUpdates = Array.isArray(updates?.itemUpdates) ? updates.itemUpdates : []
    if (!hasPayment && !hasDate && rawItemUpdates.length === 0) return rejectAiAction()
    if (hasPayment && updates.payment !== 'Tunai' && updates.payment !== 'QRIS') return rejectAiAction()
    if (hasDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(updates.date))) return rejectAiAction()

    const stockById = new Map(currentProducts.map((p) => [p.id, p.stock]))
    const nextItemsMap = new Map(targetSale.items.map((it) => [it.productId, { ...it }]))

    for (const upd of rawItemUpdates) {
      const pid = String(upd?.productId ?? '')
      const nextQty = Number(upd?.quantity)
      if (!pid || !Number.isInteger(nextQty) || nextQty < 0 || nextQty > 10000) return rejectAiAction()
      const existing = nextItemsMap.get(pid)
      const oldQty = existing ? existing.quantity : 0
      const diff = nextQty - oldQty
      const prod = currentProducts.find((p) => p.id === pid)
      if (!prod && !existing) return rejectAiAction()
      if (prod) {
        const available = stockById.get(pid) ?? prod.stock
        if (available - diff < 0) return `Stok ${prod.name} tidak mencukupi (tersisa ${available})`
        stockById.set(pid, available - diff)
      }
      if (existing) {
        if (nextQty === 0) {
          nextItemsMap.delete(pid)
        } else {
          nextItemsMap.set(pid, {
            ...existing,
            quantity: nextQty,
            ...(existing.stockAfter !== undefined ? { stockAfter: Math.max(0, existing.stockAfter - diff) } : {}),
          })
        }
      } else if (nextQty > 0 && prod) {
        nextItemsMap.set(pid, {
          productId: pid,
          quantity: nextQty,
          price: prod.price,
          stockAfter: stockById.get(pid),
        })
      }
    }

    if (serverOnlineRef.current) {
      const res = await apiUpdateSale(saleId, {
        ...(rawItemUpdates.length > 0 ? { itemUpdates: rawItemUpdates } : {}),
        ...(hasPayment ? { payment: updates.payment } : {}),
        ...(hasDate ? { date: updates.date } : {}),
      })
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal memperbarui nota di server'
      }
      noteRev(res.rev)
      if (res.products && res.products.length > 0) {
        const updatedMap = new Map(res.products.map((p) => [p.id, p]))
        const nextProducts = localDataRef.current.products.map((p) => updatedMap.get(p.id) ?? p)
        localDataRef.current = { ...localDataRef.current, products: nextProducts }
        setProducts(nextProducts)
      }
      const nextSales = res.deletedSale
        ? localDataRef.current.sales.filter((s) => s.id !== saleId)
        : res.sale
          ? localDataRef.current.sales.map((s) => (s.id === saleId ? res.sale! : s))
          : localDataRef.current.sales
      localDataRef.current = { ...localDataRef.current, sales: nextSales }
      setSales(nextSales)
      return true
    }

    const nextItems = [...nextItemsMap.values()]
    const nextProducts = currentProducts.map((p) =>
      stockById.has(p.id) ? { ...p, stock: stockById.get(p.id)! } : p
    )
    const nextSales = nextItems.length === 0
      ? currentSales.filter((s) => s.id !== saleId)
      : currentSales.map((s) => {
          if (s.id !== saleId) return s
          const total = nextItems.reduce((sum, it) => sum + it.price * it.quantity, 0)
          return {
            ...s,
            items: nextItems,
            total,
            payment: hasPayment ? updates.payment! : s.payment,
            date: hasDate ? updates.date! : s.date,
          }
        })

    localDataRef.current = { ...localDataRef.current, products: nextProducts, sales: nextSales }
    setProducts(nextProducts)
    setSales(nextSales)
    return true
  }

  const handleAiCancelSaleItem = async (saleId: string, productId: string, quantity: number): Promise<boolean | string> => {
    const currentSales = localDataRef.current.sales
    const sale = currentSales.find((s) => s.id === saleId)
    const item = sale?.items.find((it) => it.productId === productId)
    const qty = Number(quantity)
    if (!sale || !item || !Number.isInteger(qty) || qty < 1 || qty > item.quantity) return rejectAiAction()
    if (serverOnlineRef.current) {
      const res = await apiCancelSaleItem(saleId, productId, qty)
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal membatalkan item'
      }
      noteRev(res.rev)
      if (res.product) {
        const nextProducts = localDataRef.current.products.map((p) => (p.id === productId ? res.product! : p))
        localDataRef.current = { ...localDataRef.current, products: nextProducts }
        setProducts(nextProducts)
      }
      const nextSales = res.deletedSale
        ? localDataRef.current.sales.filter((s) => s.id !== saleId)
        : res.sale
          ? localDataRef.current.sales.map((s) => (s.id === saleId ? res.sale! : s))
          : localDataRef.current.sales
      localDataRef.current = { ...localDataRef.current, sales: nextSales }
      setSales(nextSales)
      return true
    }
    const nextProducts = localDataRef.current.products.map((p) =>
      p.id === productId ? { ...p, stock: p.stock + qty } : p
    )
    const nextSales = currentSales
      .map((s) => {
        if (s.id !== saleId) return s
        const nextItems = s.items
          .map((it) => (it.productId === productId ? { ...it, quantity: it.quantity - qty } : it))
          .filter((it) => it.quantity > 0)
        if (nextItems.length === 0) return null
        return { ...s, items: nextItems, total: nextItems.reduce((acc, it) => acc + it.price * it.quantity, 0) }
      })
      .filter((s): s is Sale => s !== null)
    localDataRef.current = { ...localDataRef.current, products: nextProducts, sales: nextSales }
    setProducts(nextProducts)
    setSales(nextSales)
    return true
  }

  const handleAiUpdateExpense = async (
    expenseId: string,
    updates: { label?: string; amount?: number; date?: string }
  ): Promise<boolean | string> => {
    const currentExpenses = localDataRef.current.expenses
    const existing = currentExpenses.find((e) => e.id === expenseId)
    if (!existing) return rejectAiAction()
    const hasLabel = updates?.label !== undefined
    const hasAmount = updates?.amount !== undefined
    const hasDate = updates?.date !== undefined
    if (!hasLabel && !hasAmount && !hasDate) return rejectAiAction()
    const label = hasLabel ? String(updates.label).trim().slice(0, 120) : existing.label
    const amount = hasAmount ? Number(updates.amount) : existing.amount
    const date = hasDate ? String(updates.date) : existing.date
    if (!label || !isAmount(amount) || !Number.isInteger(amount) || amount === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return rejectAiAction()

    if (serverOnlineRef.current) {
      const res = await apiUpdateExpense(expenseId, {
        ...(hasLabel ? { label } : {}),
        ...(hasAmount ? { amount } : {}),
        ...(hasDate ? { date } : {}),
      })
      if (!res.ok || !res.expense) {
        await refreshFromServer()
        return res.error || 'Gagal memperbarui beban di server'
      }
      noteRev(res.rev)
      const nextExpenses = localDataRef.current.expenses.map((e) => (e.id === expenseId ? res.expense! : e))
      localDataRef.current = { ...localDataRef.current, expenses: nextExpenses }
      setExpenses(nextExpenses)
      return true
    }

    const updated: Expense = { ...existing, label, amount, date }
    const nextExpenses = currentExpenses.map((e) => (e.id === expenseId ? updated : e))
    localDataRef.current = { ...localDataRef.current, expenses: nextExpenses }
    setExpenses(nextExpenses)
    return true
  }

  const handleAiDeleteExpense = async (expenseId: string): Promise<boolean | string> => {
    const currentExpenses = localDataRef.current.expenses
    if (!currentExpenses.some((e) => e.id === expenseId)) return rejectAiAction()
    if (serverOnlineRef.current) {
      const res = await apiDeleteExpense(expenseId)
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal menghapus catatan beban'
      }
      noteRev(res.rev)
    }
    const nextExpenses = localDataRef.current.expenses.filter((e) => e.id !== expenseId)
    localDataRef.current = { ...localDataRef.current, expenses: nextExpenses }
    setExpenses(nextExpenses)
    return true
  }

  const handleAiUpdateProduct = async (
    productId: string,
    updates: Partial<Pick<Product, 'name' | 'barcode' | 'price' | 'stock' | 'barcodeGenerated'>>
  ): Promise<boolean | string> => {
    const currentProducts = localDataRef.current.products
    const existing = currentProducts.find((p) => p.id === productId)
    if (!existing) return rejectAiAction()
    const name = updates?.name !== undefined ? String(updates.name).trim() : existing.name
    const barcode = updates?.barcode !== undefined ? String(updates.barcode).trim() : existing.barcode
    const price = updates?.price !== undefined ? Number(updates.price) : existing.price
    const stock = updates?.stock !== undefined ? Number(updates.stock) : existing.stock
    if (!name || name.length > 200 || !barcode || barcode.length > 100 || !isAmount(price) || !Number.isInteger(price) || !isAmount(stock) || !Number.isInteger(stock)) {
      return rejectAiAction()
    }
    if (barcode !== existing.barcode && currentProducts.some((p) => p.id !== productId && p.barcode === barcode)) {
      return 'Barcode sudah digunakan produk lain'
    }
    const cleanPatch: Partial<Product> = {
      ...(updates?.name !== undefined ? { name } : {}),
      ...(updates?.barcode !== undefined ? { barcode, barcodeGenerated: updates.barcodeGenerated ?? false } : {}),
      ...(updates?.price !== undefined ? { price } : {}),
      ...(updates?.stock !== undefined ? { stock } : {}),
    }
    if (serverOnlineRef.current) {
      const res = await apiUpdateProduct(productId, cleanPatch)
      if (!res.ok || !res.product) {
        await refreshFromServer()
        return res.error || 'Gagal memperbarui produk di server'
      }
      noteRev(res.rev)
      const nextProducts = localDataRef.current.products.map((p) => (p.id === productId ? res.product! : p))
      localDataRef.current = { ...localDataRef.current, products: nextProducts }
      setProducts(nextProducts)
      return true
    }
    const nextProducts = currentProducts.map((p) => (p.id === productId ? { ...p, ...cleanPatch } : p))
    localDataRef.current = { ...localDataRef.current, products: nextProducts }
    setProducts(nextProducts)
    return true
  }

  const handleAiToggleProductActive = async (productId: string, active: boolean): Promise<boolean | string> => {
    const existing = localDataRef.current.products.find((p) => p.id === productId)
    if (!existing || typeof active !== 'boolean') return rejectAiAction()
    if (existing.active === active) return true
    if (serverOnlineRef.current) {
      const res = await apiToggleProductActive(productId, active)
      if (!res.ok || !res.product) {
        await refreshFromServer()
        return res.error || 'Gagal mengubah status produk'
      }
      noteRev(res.rev)
      const nextProducts = localDataRef.current.products.map((p) => (p.id === productId ? res.product! : p))
      localDataRef.current = { ...localDataRef.current, products: nextProducts }
      setProducts(nextProducts)
      return true
    }
    const nextProducts = localDataRef.current.products.map((p) => (p.id === productId ? { ...p, active } : p))
    localDataRef.current = { ...localDataRef.current, products: nextProducts }
    setProducts(nextProducts)
    return true
  }

  const handleAiDeleteProduct = async (productId: string): Promise<boolean | string> => {
    const existing = localDataRef.current.products.find((p) => p.id === productId)
    if (!existing) return rejectAiAction()
    if (serverOnlineRef.current) {
      const res = await apiDeleteProduct(productId)
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal menghapus produk'
      }
      noteRev(res.rev)
      if (res.deletedProductIds) {
        localDataRef.current = { ...localDataRef.current, deletedProductIds: res.deletedProductIds }
        setDeletedProductIds(res.deletedProductIds)
      }
    } else {
      const nextDeleted = localDataRef.current.deletedProductIds.includes(productId)
        ? localDataRef.current.deletedProductIds
        : [...localDataRef.current.deletedProductIds, productId]
      localDataRef.current = { ...localDataRef.current, deletedProductIds: nextDeleted }
      setDeletedProductIds(nextDeleted)
    }
    const nextProducts = localDataRef.current.products.filter((p) => p.id !== productId)
    localDataRef.current = { ...localDataRef.current, products: nextProducts }
    setProducts(nextProducts)
    setCart((current) => current.filter((item) => item.productId !== productId))
    return true
  }

  const handleAiUpdateProfile = async (updates: Partial<BusinessProfile>): Promise<boolean | string> => {
    if (!updates || typeof updates !== 'object') return rejectAiAction()
    const current = localDataRef.current.profile
    const next: BusinessProfile = { ...current }
    if (updates.unitName !== undefined) {
      const val = String(updates.unitName).trim().slice(0, 160)
      if (!val) return rejectAiAction()
      next.unitName = val
    }
    for (const key of ['schoolName', 'foundationName', 'address', 'phone', 'email', 'website'] as const) {
      if (updates[key] !== undefined) {
        next[key] = String(updates[key]).trim().slice(0, 300)
      }
    }
    if (updates.openingCash !== undefined) {
      const cash = Number(updates.openingCash)
      if (!Number.isFinite(cash) || !Number.isInteger(cash) || cash < 0 || cash > 1e12) return rejectAiAction()
      next.openingCash = cash
    }
    if (updates.costRatioPercent !== undefined) {
      const ratio = Number(updates.costRatioPercent)
      if (!Number.isFinite(ratio) || ratio < 0 || ratio > 100) return rejectAiAction()
      next.costRatioPercent = ratio
    }
    if (serverOnlineRef.current) {
      const res = await apiUpdateMeta({ profile: next })
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal menyimpan profil ke server'
      }
      noteRev(res.rev)
    }
    localDataRef.current = { ...localDataRef.current, profile: next }
    setProfile(next)
    return true
  }

  const handleAiRunBackup = async (): Promise<boolean | string> => {
    if (!serverOnlineRef.current) {
      return 'Cadangan SQLite hanya tersedia saat terhubung ke server lokal.'
    }
    const res = await runDailyBackup()
    if (!res.ok) return 'Gagal membuat cadangan harian.'
    return true
  }

  const handleAiClearSampleData = async (): Promise<boolean | string> => {
    if (serverOnlineRef.current) {
      const res = await apiClearSampleData()
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal menghapus data contoh'
      }
      noteRev(res.rev)
    }
    const nextSales = localDataRef.current.sales.filter((sale) => !sale.sample)
    const nextExpenses = localDataRef.current.expenses.filter((expense) => !expense.sample)
    localDataRef.current = { ...localDataRef.current, sales: nextSales, expenses: nextExpenses }
    setSales(nextSales)
    setExpenses(nextExpenses)
    return true
  }

  const handleAiResetAllStock = async (): Promise<boolean | string> => {
    if (serverOnlineRef.current) {
      const res = await apiResetAllStock()
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal menolkan stok produk'
      }
      noteRev(res.rev)
    }
    const nextProducts = localDataRef.current.products.map((p) => ({ ...p, stock: 0 }))
    localDataRef.current = { ...localDataRef.current, products: nextProducts }
    setProducts(nextProducts)
    return true
  }

  const handleAiResetFinance = async (restoreStock: boolean): Promise<boolean | string> => {
    const restore = Boolean(restoreStock)
    if (serverOnlineRef.current) {
      const res = await apiResetFinance(restore)
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal mereset data keuangan'
      }
      noteRev(res.rev)
      await refreshFromServer()
      return true
    }
    if (restore) {
      const soldMap: Record<string, number> = {}
      localDataRef.current.sales.forEach((s) => {
        s.items.forEach((it) => {
          soldMap[it.productId] = (soldMap[it.productId] || 0) + it.quantity
        })
      })
      const nextProducts = localDataRef.current.products.map((p) => (soldMap[p.id] ? { ...p, stock: p.stock + soldMap[p.id] } : p))
      localDataRef.current = { ...localDataRef.current, products: nextProducts }
      setProducts(nextProducts)
    }
    localDataRef.current = { ...localDataRef.current, sales: [], expenses: [] }
    setSales([])
    setExpenses([])
    return true
  }

  const handleAiUpdateHotkeys = async (newKeys: PaymentHotkeys): Promise<boolean | string> => {
    const tunai = String(newKeys?.tunai ?? '').trim()
    const qris = String(newKeys?.qris ?? '').trim()
    if (!HOTKEY_PATTERN.test(tunai) || !HOTKEY_PATTERN.test(qris) || tunai.toUpperCase() === qris.toUpperCase()) return rejectAiAction()
    const nextKeys = { tunai, qris }
    if (serverOnlineRef.current) {
      const res = await apiUpdateMeta({ paymentHotkeys: nextKeys })
      if (!res.ok) {
        await refreshFromServer()
        return res.error || 'Gagal menyimpan hotkey ke server'
      }
      noteRev(res.rev)
    }
    localDataRef.current = { ...localDataRef.current, paymentHotkeys: nextKeys }
    setPaymentHotkeys(nextKeys)
    return true
  }

  const clearSampleData = async () => {
    if (serverOnlineRef.current) {
      const res = await apiClearSampleData()
      if (!res.ok) {
        notify(res.error || 'Gagal menghapus data contoh')
        await refreshFromServer()
        return
      }
      noteRev(res.rev)
    }
    setSales((current) => current.filter((sale) => !sale.sample))
    setExpenses((current) => current.filter((expense) => !expense.sample))
    notify('Data contoh dihapus. Pembukuan kini hanya berisi catatan Anda')
  }

  const handleAddExpense = async (expenseData: Omit<Expense, 'id'>) => {
    const newExp: Expense = {
      id: `exp-${Date.now()}`,
      ...expenseData,
    }
    if (serverOnlineRef.current) {
      const res = await apiCreateExpense(newExp)
      if (!res.ok || !res.expense) {
        notify(res.error || 'Gagal mencatat beban operasional')
        return
      }
      noteRev(res.rev)
      setExpenses((current) => [res.expense!, ...current])
      notify('Beban operasional berhasil dicatat')
      return
    }
    setExpenses((current) => [newExp, ...current])
    notify('Beban operasional berhasil dicatat')
  }

  const handleDeleteExpense = async (expenseId: string) => {
    if (serverOnlineRef.current) {
      const res = await apiDeleteExpense(expenseId)
      if (!res.ok) {
        notify(res.error || 'Gagal menghapus catatan beban')
        await refreshFromServer()
        return
      }
      noteRev(res.rev)
    }
    setExpenses((current) => current.filter((expense) => expense.id !== expenseId))
    notify('Catatan beban operasional berhasil dihapus')
  }

  const handleCancelSaleItem = async (saleId: string, productId: string, cancelQty: number) => {
    const sale = sales.find((s) => s.id === saleId)
    if (!sale) return

    const item = sale.items.find((it) => it.productId === productId)
    if (!item) return

    const actualQty = Math.min(item.quantity, Math.max(1, cancelQty))
    const refundAmount = item.price * actualQty
    const prod = products.find((p) => p.id === productId)
    const pName = prod?.name ?? 'Produk'

    if (serverOnlineRef.current) {
      const res = await apiCancelSaleItem(saleId, productId, actualQty)
      if (!res.ok) {
        notify(res.error || 'Gagal membatalkan item')
        await refreshFromServer()
        return
      }
      noteRev(res.rev)
      if (res.product) {
        setProducts((current) => current.map((p) => (p.id === productId ? res.product! : p)))
      }
      setSales((current) => {
        if (res.deletedSale) return current.filter((s) => s.id !== saleId)
        if (res.sale) return current.map((s) => (s.id === saleId ? res.sale! : s))
        return current
      })
      notify(
        `Pembelian ${res.productName || pName} (${res.cancelledQty ?? actualQty} unit) berhasil dibatalkan. Stok bertambah ${res.cancelledQty ?? actualQty} dan kas berkurang ${formatRupiah(res.refundAmount ?? refundAmount)}.`
      )
      return
    }

    // 1. Restore product stock
    setProducts((current) =>
      current.map((p) => (p.id === productId ? { ...p, stock: p.stock + actualQty } : p))
    )

    // 2. Adjust or remove sale
    setSales((current) =>
      current
        .map((s) => {
          if (s.id !== saleId) return s

          const nextItems: SaleItem[] = []
          for (const it of s.items) {
            if (it.productId === productId) {
              const rem = it.quantity - actualQty
              if (rem > 0) {
                nextItems.push({ ...it, quantity: rem })
              }
            } else {
              nextItems.push(it)
            }
          }

          if (nextItems.length === 0) {
            return null
          }

          const newTotal = nextItems.reduce((acc, it) => acc + it.price * it.quantity, 0)
          return {
            ...s,
            items: nextItems,
            total: newTotal,
          }
        })
        .filter((s): s is Sale => s !== null)
    )

    notify(
      `Pembelian ${pName} (${actualQty} unit) berhasil dibatalkan. Stok bertambah ${actualQty} dan kas berkurang ${formatRupiah(refundAmount)}.`
    )
  }

  if (storageBlocked) return <main className="storage-warning" role="alert"><h1>Data lokal tidak dapat dibaca</h1><p>Data asli tidak ditimpa. Jangan hapus penyimpanan browser. Hubungi pengelola untuk memulihkan cadangan.</p></main>

  const handleClearChat = () => {
    setAiMessages([defaultAiWelcomeMessage])
    if (serverOnlineRef.current) {
      apiClearAiMessages(defaultAiWelcomeMessage).then((res) => {
        if (res.ok) noteRev(res.rev)
        else {
          notify(res.error || 'Gagal membersihkan riwayat asisten di server')
          void refreshFromServer()
        }
      })
    }
  }

  const handleCommitAiMessages = (msgs: AiMessage[]) => {
    if (!serverOnlineRef.current || msgs.length === 0) return
    apiUpsertAiMessages(msgs).then((res) => {
      if (res.ok) noteRev(res.rev)
      else void refreshFromServer()
    })
  }

  const handleReplaceAiMessages = (msgs: AiMessage[]) => {
    if (!serverOnlineRef.current || msgs.length === 0) return
    const [first, ...rest] = msgs
    apiClearAiMessages(first).then((clearRes) => {
      if (!clearRes.ok) {
        void refreshFromServer()
        return
      }
      noteRev(clearRes.rev)
      if (rest.length === 0) return
      apiUpsertAiMessages(rest).then((upsertRes) => {
        if (upsertRes.ok) noteRev(upsertRes.rev)
        else void refreshFromServer()
      })
    })
  }

  return (
    <div className="globaliti-shell" ref={shellRef}>
      {storageError && <div role="alert" className="storage-warning">{storageError}</div>}
      <aside className="sidebar" ref={sidebarRef}>
        <div className="brand-lockup brand-card" title="SMKS TI Bali Global Denpasar — Globaliti Creative Center">
          <div className="brand-tile">
            <img src="/globaliti-creative-center-icon.png" alt="Globaliti Creative Center" width={24} height={24} />
          </div>
          <strong className="brand-name">Globaliti POS</strong>
        </div>
        <nav className="sidebar-nav-container" aria-label="Navigasi Utama">
          <div className="sidebar-section">
            <span className="sidebar-label">Operasional</span>
            <button
              className={view === 'pos' ? 'nav-item active' : 'nav-item'}
              aria-current={view === 'pos' ? 'page' : undefined}
              onClick={() => setView('pos')}
            >
              <ShoppingCart size={16} />
              <span className="nav-label-text">Kasir POS</span>
            </button>
            <button
              className={view === 'products' ? 'nav-item active' : 'nav-item'}
              aria-current={view === 'products' ? 'page' : undefined}
              onClick={() => setView('products')}
            >
              <Cube size={16} />
              <span className="nav-label-text">Katalog & Stok</span>
            </button>
          </div>
          <div className="sidebar-section">
            <span className="sidebar-label">Pembukuan</span>
            <div className={view === 'finance' ? 'sidebar-nav-group is-active' : 'sidebar-nav-group'}>
              <div className="nav-item-composite">
                <button
                  type="button"
                  className={view === 'finance' ? 'nav-item active has-children' : 'nav-item has-children'}
                  aria-current={view === 'finance' ? 'page' : undefined}
                  onClick={() => {
                    setView('finance')
                    setFinanceExpanded(true)
                  }}
                >
                  <FileText size={16} />
                  <span className="nav-label-text">Laporan Keuangan</span>
                </button>
                <button
                  type="button"
                  className={`nav-expand-btn ${financeExpanded ? 'expanded' : ''}`}
                  aria-label={financeExpanded ? 'Tutup sub-halaman Laporan Keuangan' : 'Buka sub-halaman Laporan Keuangan'}
                  title={financeExpanded ? 'Tutup sub-halaman' : 'Buka sub-halaman'}
                  onClick={(e) => {
                    e.stopPropagation()
                    setFinanceExpanded((prev) => !prev)
                  }}
                >
                  <CaretDown size={13} />
                </button>
              </div>
              {financeExpanded && (
                <div className="sidebar-subnav" role="group" aria-label="Sub-halaman Laporan Keuangan">
                  <button
                    type="button"
                    className={view === 'finance' && financeTab === 'laba_rugi' ? 'nav-subitem active' : 'nav-subitem'}
                    aria-current={view === 'finance' && financeTab === 'laba_rugi' ? 'page' : undefined}
                    onClick={() => {
                      setView('finance')
                      setFinanceTab('laba_rugi')
                    }}
                  >
                    <span className="nav-label-text">Laba Rugi</span>
                  </button>
                  <button
                    type="button"
                    className={view === 'finance' && financeTab === 'neraca' ? 'nav-subitem active' : 'nav-subitem'}
                    aria-current={view === 'finance' && financeTab === 'neraca' ? 'page' : undefined}
                    onClick={() => {
                      setView('finance')
                      setFinanceTab('neraca')
                    }}
                  >
                    <span className="nav-label-text">Posisi Keuangan (Neraca)</span>
                  </button>
                  <button
                    type="button"
                    className={view === 'finance' && financeTab === 'penjualan' ? 'nav-subitem active' : 'nav-subitem'}
                    aria-current={view === 'finance' && financeTab === 'penjualan' ? 'page' : undefined}
                    onClick={() => {
                      setView('finance')
                      setFinanceTab('penjualan')
                    }}
                  >
                    <span className="nav-label-text">Penjualan Harian</span>
                  </button>
                  <button
                    type="button"
                    className={view === 'finance' && financeTab === 'beban' ? 'nav-subitem active' : 'nav-subitem'}
                    aria-current={view === 'finance' && financeTab === 'beban' ? 'page' : undefined}
                    onClick={() => {
                      setView('finance')
                      setFinanceTab('beban')
                    }}
                  >
                    <span className="nav-label-text">Beban Operasional</span>
                  </button>
                </div>
              )}
            </div>
            <button
              className={view === 'ai' ? 'nav-item active' : 'nav-item'}
              aria-current={view === 'ai' ? 'page' : undefined}
              onClick={() => setView('ai')}
            >
              <Sparkle size={16} />
              <span className="nav-label-text">Asisten AI</span>
            </button>
          </div>
          <div className="sidebar-footer">
            <span className="sidebar-label">Sistem</span>
            <button
              className={view === 'settings' ? 'nav-item active' : 'nav-item'}
              aria-current={view === 'settings' ? 'page' : undefined}
              onClick={() => {
                setOpenAdvancedSeq(0)
                setView('settings')
              }}
            >
              <GearSix size={16} />
              <span className="nav-label-text">Pengaturan</span>
            </button>
          </div>
        </nav>
      </aside>

      <div className="app-column">
        <header className="topbar-globaliti">
          <div>
            <h1>{view === 'pos' ? 'Kasir Toko' : view === 'products' ? 'Katalog & Stok' : view === 'finance' ? 'Laporan Keuangan' : view === 'ai' ? 'Asisten AI' : 'Pengaturan'}</h1>
          </div>
          <div className="topbar-actions">
            {view === 'ai' && groqEnabled && (
              <button
                type="button"
                className="topbar-action-btn"
                aria-label="Bersihkan Chat"
                title="Bersihkan riwayat percakapan"
                onClick={handleClearChat}
              >
                <Broom size={14} aria-hidden="true" />
                <span>Bersihkan Chat</span>
              </button>
            )}
            <UpdateButton onError={notify} />
            <div className="date-chip">{new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
            {view !== 'ai' && (
              <FloatingAssistant onClearChat={handleClearChat} enabled={groqEnabled}>
                <AiView variant="floating"
                  profile={profile}
                  products={products}
                  sales={sales}
                  expenses={expenses}
                  groqEnabled={groqEnabled}
                  messages={aiMessages}
                  paymentHotkeys={paymentHotkeys}
                  onUpdatePaymentHotkeys={handleAiUpdateHotkeys}
                  onUpdateMessages={setAiMessages}
                  onCommitMessages={handleCommitAiMessages}
                  onReplaceMessages={handleReplaceAiMessages}
                  onAdjustStock={handleAiAdjustStock}
                  onRecordSale={handleAiRecordSale}
                  onUpdateSale={handleAiUpdateSale}
                  onCancelSaleItem={handleAiCancelSaleItem}
                  onRecordExpense={handleAiRecordExpense}
                  onUpdateExpense={handleAiUpdateExpense}
                  onDeleteExpense={handleAiDeleteExpense}
                  onUpdatePrice={handleAiUpdatePrice}
                  onAddProduct={handleAiAddProduct}
                  onUpdateProduct={handleAiUpdateProduct}
                  onToggleProductActive={handleAiToggleProductActive}
                  onDeleteProduct={handleAiDeleteProduct}
                  onUpdateProfile={handleAiUpdateProfile}
                  onRunBackup={handleAiRunBackup}
                  onClearSampleData={handleAiClearSampleData}
                  onResetAllStock={handleAiResetAllStock}
                  onResetFinance={handleAiResetFinance}
                  deletedProductIds={deletedProductIds}
                />
              </FloatingAssistant>
            )}
          </div>
        </header>

        {syncDisconnected && serverOnlineRef.current && (
          <div className="sync-banner" role="status">
            <span>Koneksi sinkronisasi real-time terputus. Mencoba menghubungkan ulang ke server...</span>
            {isRemoteClient && window.electronAPI?.network && (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="secondary-button" onClick={() => window.electronAPI?.network?.retryRemote()}>
                  Coba Lagi
                </button>
                <button type="button" className="secondary-button" onClick={() => window.electronAPI?.network?.switchToLocal()}>
                  Mode Lokal
                </button>
              </div>
            )}
          </div>
        )}

        <main className={`app-main ${view === 'pos' ? 'pos-layout' : 'app-main-full'}`}>

          {view === 'pos' && (
            <>
          <section className="pos-left">
            <div className="pos-summary-bar">
              <div className="pos-metric">
                <span className="pos-metric-label">Penjualan Hari Ini</span>
                <strong className="pos-metric-value">{formatRupiah(todaySalesTotal)}</strong>
              </div>
              <div className="pos-metric-divider" />
              <div className="pos-metric">
                <span className="pos-metric-label">Total Transaksi</span>
                <strong className="pos-metric-value">{todaySales.length} nota</strong>
              </div>
            </div>

            <div className="scan-panel">
              <div className="scan-heading">
                <h2>Pindai Barcode</h2>
                <Scan size={22} />
              </div>
              <form className="scan-form" onSubmit={handleBarcode}>
                <Barcode size={21} />
                <input ref={barcodeInputRef} value={barcodeInput} onChange={(event) => setBarcodeInput(event.target.value)} placeholder="Scan atau ketik barcode, lalu Enter" autoComplete="off" aria-label="Input barcode produk" />
                <button type="submit" className="scan-submit">Tambah</button>
              </form>
              <div className="scan-hint"><Scan size={14} /> Scanner USB mode keyboard akan langsung mengisi kolom ini.</div>
            </div>

            <div className="product-browser">
              <div className="browser-toolbar">
                <h2>Pilih Produk Es Krim</h2>
                <div className="browser-toolbar-tools">
                  <div className="product-search">
                    <MagnifyingGlass size={17} />
                    <input ref={productSearchRef} value={productQuery} onChange={(event) => setProductQuery(event.target.value)} placeholder="Cari produk" aria-label="Cari produk" disabled={reordering} />
                    <kbd className="hotkey-badge" aria-hidden="true">/</kbd>
                  </div>
                  <button type="button" className={reordering ? 'reorder-toggle active' : 'reorder-toggle'} aria-pressed={reordering} onClick={toggleReordering}>
                    {reordering ? <Check size={16} weight="bold" /> : <ArrowsDownUp size={16} />}
                    {reordering ? 'Selesai' : 'Atur urutan'}
                  </button>
                </div>
              </div>
              {reordering && <p className="reorder-hint">Seret produk atau pakai tombol panah. Produk yang sulit dipindai taruh di bagian atas.</p>}
              <div
                className={reordering ? 'product-grid reordering' : 'product-grid'}
                ref={productGridRef}
                onDragOver={(event) => { if (!dragId) return; event.preventDefault(); dragPointerY.current = event.clientY }}
              >
                {filteredProducts.map((product) => reordering ? (
                  <div
                    key={product.id}
                    data-product-id={product.id}
                    className={`product-tile reordering${dragId === product.id ? ' dragging' : ''}${dragOverId === product.id && dragId !== product.id ? ' drag-over' : ''}`}
                    draggable
                    onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; setDragId(product.id) }}
                    onDragOver={(event) => { event.preventDefault(); setDragOverId(product.id) }}
                    onDrop={(event) => { event.preventDefault(); if (dragId && dragId !== product.id) moveProductAndShow(dragId, { onto: product.id }); setDragId(null); setDragOverId(null) }}
                    onDragEnd={() => { setDragId(null); setDragOverId(null) }}
                  >
                    <div className="product-image" style={{ backgroundImage: `url(${getProductImage(product)})` }}>
                      <span className="stock-chip">{product.stock}</span>
                    </div>
                    <div className="product-tile-copy">
                      <div><strong>{product.name}</strong></div>
                      <b>{formatRupiah(product.price)}</b>
                    </div>
                    <div className="reorder-controls">
                      <button type="button" onClick={() => moveProductAndShow(product.id, 'first')} aria-label={`Pindahkan ${product.name} ke paling awal`} title="Ke paling awal"><CaretLineLeft size={16} /></button>
                      <button type="button" onClick={() => moveProductAndShow(product.id, 'earlier')} aria-label={`Geser ${product.name} maju`} title="Geser maju"><CaretLeft size={16} /></button>
                      <button type="button" onClick={() => moveProductAndShow(product.id, 'later')} aria-label={`Geser ${product.name} mundur`} title="Geser mundur"><CaretRight size={16} /></button>
                      <button type="button" onClick={() => moveProductAndShow(product.id, 'last')} aria-label={`Pindahkan ${product.name} ke paling akhir`} title="Ke paling akhir"><CaretLineRight size={16} /></button>
                    </div>
                  </div>
                ) : (
                  <button key={product.id} className="product-tile" onClick={() => addToCart(product)}>
                    <div className="product-image" style={{ backgroundImage: `url(${getProductImage(product)})` }}>
                      <span className="stock-chip">{product.stock}</span>
                    </div>
                    <div className="product-tile-copy">
                      <div><strong>{product.name}</strong></div>
                      <div className="product-tile-foot">
                        <b>{formatRupiah(product.price)}</b>
                        <span className="tile-add" aria-hidden="true"><Plus size={16} weight="bold" /></span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              {filteredProducts.length === 0 && <div className="inline-empty"><SearchEmpty /> Tidak ada produk yang cocok.</div>}
            </div>
          </section>

          <aside className="cart-panel">
            <div className="cart-header">
              <h2>Keranjang Belanja</h2>
              {cartCount > 0 && <span className="cart-count">{cartCount}</span>}
            </div>

            {cart.length === 0 ? (
              <div className="cart-empty">
                <div className="cart-empty-icon"><ShoppingBag size={25} /></div>
                <strong>Keranjang masih kosong</strong>
                <span>Scan barcode atau pilih produk untuk memulai transaksi.</span>
              </div>
            ) : (
              <div className="cart-lines">
                {cart.map((item) => {
                  const product = productById(item.productId)
                  if (!product) return null
                  return (
                    <div className="cart-line" key={item.productId}>
                      <div className="cart-line-image" style={{ backgroundImage: `url(${getProductImage(product)})` }} />
                      <div className="cart-line-copy">
                        <strong>{product.name}</strong>
                        <span>{formatRupiah(item.price)}</span>
                        <div className="quantity-control">
                          <button onClick={() => updateQuantity(product.id, item.quantity - 1)} aria-label={`Kurangi ${product.name}`}><Minus size={14} /></button>
                          <b>{item.quantity}</b>
                          <button onClick={() => updateQuantity(product.id, item.quantity + 1)} aria-label={`Tambah ${product.name}`}><Plus size={14} /></button>
                        </div>
                      </div>
                      <div className="cart-line-total"><strong>{formatRupiah(item.price * item.quantity)}</strong><button onClick={() => removeFromCart(product.id)} aria-label={`Hapus ${product.name}`}><Trash size={16} /></button></div>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="cart-summary">
              <div><span>Total transaksi</span><strong>{formatRupiah(cartTotal)}</strong></div>
              <div className="payment-label"><span>Metode pembayaran</span><span>{paymentMethod}</span></div>
              <div className="payment-options">
                <button
                  className={paymentMethod === 'Tunai' ? 'payment-option active' : 'payment-option'}
                  onClick={() => setPaymentMethod('Tunai')}
                  title={`Pilih metode pembayaran Tunai (Hotkey [${paymentHotkeys.tunai}])`}
                >
                  <Wallet size={17} /> Tunai <kbd className="hotkey-badge">{paymentHotkeys.tunai}</kbd>
                </button>
                <button
                  className={paymentMethod === 'QRIS' ? 'payment-option active' : 'payment-option'}
                  onClick={() => setPaymentMethod('QRIS')}
                  title={`Pilih metode pembayaran QRIS (Hotkey [${paymentHotkeys.qris}])`}
                >
                  <Barcode size={17} /> QRIS <kbd className="hotkey-badge">{paymentHotkeys.qris}</kbd>
                </button>
              </div>
              <button className="complete-sale-button" onClick={requestPayment} disabled={cart.length === 0} title="Tekan Enter untuk membayar"><Check size={19} weight="bold" /> Bayar {formatRupiah(cartTotal)} <kbd className="hotkey-badge hotkey-badge-enter">Enter</kbd></button>
              <span className="cart-footnote">Klik nota di bawah untuk melihat rincian atau membatalkan item.</span>
            </div>
          </aside>

          <PosNotesPanel
            sales={sales}
            products={products}
            onCancelSaleItem={handleCancelSaleItem}
          />
            </>
          )}

          {view === 'products' && (
            <section className="catalog-page">
              <div className="page-intro-row">
                <div>
                  <h2>Katalog Produk & Persediaan</h2>
                  <p>Pindai produk baru, perbarui harga jual, atau sesuaikan stok fisik toko.</p>
                </div>
                <div className="page-intro-actions">
                  <button type="button" className="secondary-button" onClick={() => setShowBarcodePrint(true)}><Printer size={16} /> Cetak barcode</button>
                  <button className="primary-action" onClick={openAddProduct}><Plus size={18} weight="bold" /> Tambah Produk</button>
                </div>
              </div>

              <div className="catalog-stats">
                <div className="catalog-stat"><span>Total Jenis Produk</span><strong>{products.length}</strong><small>Item terdaftar</small></div>
                <div className="catalog-stat"><span>Total Stok Fisik</span><strong>{products.reduce((sum, product) => sum + product.stock, 0)}</strong><small>Item tersedia di toko</small></div>
                <div className="catalog-stat"><span>Nilai Persediaan</span><strong>{formatRupiah(inventoryValue)}</strong><small>Estimasi harga perolehan</small></div>
              </div>

              <div className="catalog-toolbar">
                <div className="catalog-search"><MagnifyingGlass size={18} /><input value={catalogQuery} onChange={(event) => setCatalogQuery(event.target.value)} placeholder="Cari nama atau barcode" aria-label="Cari produk katalog" /></div>
                <div className="catalog-filter"><span className="filter-dot" /> Menampilkan {catalogProducts.length} produk</div>
                <select className="catalog-sort" aria-label="Urutkan produk" value={catalogSort} onChange={(event) => handleSetCatalogSort(event.target.value as CatalogSort)}>
                  {CATALOG_SORTS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
                <div className="segmented" role="group" aria-label="Tampilan katalog">
                  <button type="button" className={catalogMode === 'cards' ? 'active' : ''} aria-pressed={catalogMode === 'cards'} onClick={() => handleSetCatalogMode('cards')}><SquaresFour size={16} /> Kartu</button>
                  <button type="button" className={catalogMode === 'table' ? 'active' : ''} aria-pressed={catalogMode === 'table'} onClick={() => handleSetCatalogMode('table')}><TableIcon size={16} /> Tabel</button>
                </div>
              </div>

              {catalogMode === 'cards' && (
              <div className="catalog-boxes-grid" role="region" aria-label="Daftar produk persediaan">
                {catalogProducts.map((product) => (
                    <article
                      className={`catalog-box-card ${product.active ? '' : 'inactive'}`}
                      key={product.id}
                    >
                      <div className="catalog-box-image-wrap">
                        <div
                          className="catalog-box-image"
                          style={{ backgroundImage: `url(${getProductImage(product)})` }}
                          role="img"
                          aria-label={product.name}
                        />
                        <div className="catalog-box-badges">
                          {!product.active && <span className="status-pill paused inactive-prominent-badge"><Prohibit size={11} weight="bold" /> Nonaktif</span>}
                        </div>
                      </div>

                      <div className="catalog-box-body">
                        {!product.active && (
                          <div className="catalog-card-inactive-banner">
                            <Prohibit size={13} weight="bold" /> NONAKTIF (OFF KASIR)
                          </div>
                        )}
                        <div className="catalog-box-title-row">
                          <h3 className="catalog-box-title">{product.name}</h3>
                          <strong className="box-price-val">{formatRupiah(product.price)}</strong>
                        </div>

                        <div className="catalog-box-meta">
                          <code className="catalog-box-barcode">{product.barcode}</code>
                        </div>

                        <div className="catalog-box-stock">
                          <div className="box-stock-header">
                            <div className="box-stock-amount">
                              <span>Stok</span>
                              <strong>{product.stock}</strong>
                            </div>
                          </div>
                        </div>

                        <div className="catalog-box-actions">
                          {productActions(product)}
                        </div>
                      </div>
                    </article>
                  ))}
                {catalogProducts.length === 0 && (
                  <div className="table-empty">
                    <SearchEmpty /> Tidak ada produk yang sesuai dengan pencarian.
                  </div>
                )}
              </div>
              )}

              {catalogMode === 'table' && (
              <div className="catalog-table-wrap" role="region" aria-label="Tabel produk persediaan">
                <table className="catalog-table">
                  <thead>
                    <tr>
                      <th>Produk</th>
                      <th>Barcode</th>
                      <th className="num">Harga</th>
                      <th className="num">Stok</th>
                      <th>Status</th>
                      <th><span className="sr-only">Aksi</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {catalogProducts.map((product) => (
                        <tr key={product.id} className={product.active ? '' : 'inactive'}>
                          <td>
                            <div className="catalog-table-product">
                              <div className="catalog-table-thumb" style={{ backgroundImage: `url(${getProductImage(product)})` }} role="img" aria-label={product.name} />
                              <strong>{product.name}</strong>
                            </div>
                          </td>
                          <td><code className="catalog-box-barcode">{product.barcode}</code></td>
                          <td className="num price">{formatRupiah(product.price)}</td>
                          <td className="num stock">{product.stock}</td>
                          <td>
                            {!product.active && <span className="status-pill paused inactive-prominent-badge"><Prohibit size={12} weight="bold" /> Nonaktif</span>}
                          </td>
                          <td><div className="catalog-table-actions">{productActions(product)}</div></td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {catalogProducts.length === 0 && (
                  <div className="table-empty">
                    <SearchEmpty /> Tidak ada produk yang sesuai dengan pencarian.
                  </div>
                )}
              </div>
              )}
            </section>
          )}

          {view === 'finance' && (
            <FinanceView
              products={products}
              sales={sales}
              expenses={expenses}
              profile={profile}
              hasSampleData={hasSampleData}
              onClearSampleData={clearSampleData}
              onAddExpense={handleAddExpense}
              onDeleteExpense={handleDeleteExpense}
              onNotify={notify}
              tab={financeTab}
              onTabChange={setFinanceTab}
            />
          )}

          {view === 'ai' && (
            <AiView variant="page"
              profile={profile}
              products={products}
              sales={sales}
              expenses={expenses}
              groqEnabled={groqEnabled}
              messages={aiMessages}
              paymentHotkeys={paymentHotkeys}
              onUpdatePaymentHotkeys={handleAiUpdateHotkeys}
              onUpdateMessages={setAiMessages}
              onCommitMessages={handleCommitAiMessages}
              onReplaceMessages={handleReplaceAiMessages}
              onAdjustStock={handleAiAdjustStock}
              onRecordSale={handleAiRecordSale}
              onUpdateSale={handleAiUpdateSale}
              onCancelSaleItem={handleAiCancelSaleItem}
              onRecordExpense={handleAiRecordExpense}
              onUpdateExpense={handleAiUpdateExpense}
              onDeleteExpense={handleAiDeleteExpense}
              onUpdatePrice={handleAiUpdatePrice}
              onAddProduct={handleAiAddProduct}
              onUpdateProduct={handleAiUpdateProduct}
              onToggleProductActive={handleAiToggleProductActive}
              onDeleteProduct={handleAiDeleteProduct}
              onUpdateProfile={handleAiUpdateProfile}
              onRunBackup={handleAiRunBackup}
              onClearSampleData={handleAiClearSampleData}
              onResetAllStock={handleAiResetAllStock}
              onResetFinance={handleAiResetFinance}
              deletedProductIds={deletedProductIds}
              onOpenSettings={() => {
                setView('settings')
                setOpenAdvancedSeq((n) => n + 1)
              }}
            />
          )}

          {view === 'settings' && (
            <SettingsView
              onExportBackup={exportBackup}
              profile={profile}
              productCount={products.length}
              onResetAllStock={() => setConfirmResetAllStock(true)}
              onResetFinance={() => setConfirmResetFinance(true)}
              salesCount={sales.length}
              expenseCount={expenses.length}
              zoomFactor={zoomFactor}
              onSetZoom={setZoomFactor}
              openAdvancedSignal={openAdvancedSeq}
              onConsumeOpenAdvanced={() => setOpenAdvancedSeq(0)}
              onProfileSaved={(next) => {
                setProfile(next)
                if (serverOnlineRef.current) {
                  apiUpdateMeta({ profile: next }).then((res) => {
                    if (res.ok) noteRev(res.rev)
                    else {
                      notify(res.error || 'Gagal menyimpan pengaturan ke server')
                      void refreshFromServer()
                    }
                  })
                }
                notify('Pengaturan unit usaha disimpan')
              }}
              onGroqKeySaved={(configured) => {
                setGroqEnabled(configured)
                notify(configured ? 'Kunci API Groq berhasil disimpan' : 'Kunci API Groq dihapus')
              }}
            />
          )}
        </main>
      </div>

      {showProductForm && (
        <div className="modal-backdrop-globaliti" role="presentation" onClick={() => setShowProductForm(false)}>
          <form className="form-modal wide-modal" role="dialog" aria-modal="true" onSubmit={submitProduct} onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div><h2>{editingProduct ? 'Perbarui produk' : 'Tambah produk'}</h2></div>
              <button type="button" className="modal-close" onClick={() => setShowProductForm(false)} aria-label="Tutup"><X size={18} /></button>
            </div>
            <div className="form-grid">
              <div className="product-form-top">
                <div className="field">
                  <span>Gambar produk</span>
                  <div className="image-field">
                    <div className="image-field-preview" role="img" aria-label="Pratinjau gambar produk" style={{ backgroundImage: `url(${productFormImage})` }} />
                    <div className="image-field-actions">
                      <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={chooseProductImage} aria-label="Berkas gambar produk" />
                      <button type="button" className="secondary-button" onClick={() => imageInputRef.current?.click()}>{hasCustomImage ? 'Ganti gambar' : 'Pilih gambar'}</button>
                      {hasCustomImage && <button type="button" className="secondary-button" onClick={() => setProductForm((current) => ({ ...current, image: undefined }))}>Hapus gambar</button>}
                    </div>
                    <small>PNG, JPG, atau WebP. Diperkecil otomatis.</small>
                  </div>
                </div>
                <div className="product-form-top-fields">
                  <div className="field">
                    <label htmlFor="product-barcode"><span>Barcode produk</span></label>
                    <div className="barcode-row">
                      <div className="field-with-icon"><Scan size={17} /><input id="product-barcode" name="barcode" value={productForm.barcode} onChange={updateProductForm} placeholder="Scan barcode di sini" /></div>
                      <button type="button" className="secondary-button" onClick={generateBarcode}>Buat barcode</button>
                      <button type="button" className="secondary-button" disabled={!isValidEan13(productForm.barcode)} title={isValidEan13(productForm.barcode) ? undefined : 'Hanya kode EAN-13 yang valid yang bisa ditampilkan'} onClick={() => setShowBarcodePreview(true)}>Tampilkan</button>
                    </div>
                    <small>Wajib diisi dan harus unik. Untuk produk tanpa barcode, buat barcode lalu cetak labelnya.</small>
                  </div>
                  <label className="field"><span>Nama produk</span><input name="name" value={productForm.name} onChange={updateProductForm} placeholder="Contoh: Matcha Cup" /></label>
                </div>
              </div>
              <div className="field-row">
                <label className="field"><span>Harga jual</span><input name="price" type="number" min="0" value={productForm.price} onChange={updateProductForm} /></label>
                <label className="field"><span>Stok awal</span><input name="stock" type="number" min="0" value={productForm.stock} onChange={updateProductForm} /></label>
              </div>
            </div>
            <div className="modal-footer"><button type="button" className="secondary-button" onClick={() => setShowProductForm(false)}>Batal</button><button className="modal-primary" type="submit"><Check size={17} weight="bold" /> Simpan produk</button></div>
          </form>
        </div>
      )}

      {showBarcodePreview && isValidEan13(productForm.barcode) && (
        <div className="modal-backdrop-globaliti barcode-preview-backdrop" role="presentation" onClick={() => setShowBarcodePreview(false)}>
          <div className="form-modal barcode-preview-modal" role="dialog" aria-modal="true" aria-label="Pratinjau barcode" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div><h2>{productForm.name.trim() || 'Barcode produk'}</h2></div>
              <button type="button" className="modal-close" onClick={() => setShowBarcodePreview(false)} aria-label="Tutup pratinjau"><X size={18} /></button>
            </div>
            <BarcodeImage code={productForm.barcode} className="barcode-preview" />
          </div>
        </div>
      )}

      {showBarcodePrint && <BarcodePrintDialog products={products} onClose={() => setShowBarcodePrint(false)} />}

      {productToDelete && (
        <div className="modal-backdrop-globaliti" role="presentation" onClick={() => setProductToDelete(null)}>
          <div className="form-modal" role="dialog" aria-modal="true" aria-label={`Hapus produk ${productToDelete.name}`} onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Hapus {productToDelete.name}?</h2>
                <p className="modal-sub">Produk dihapus dari katalog dan kasir beserta stoknya ({productToDelete.stock}). Riwayat penjualan tetap tersimpan dan menampilkannya sebagai "Produk dihapus". Tindakan ini tidak bisa dibatalkan. Untuk menyembunyikan sementara, pakai tombol nonaktifkan.</p>
              </div>
              <button type="button" className="modal-close" onClick={() => setProductToDelete(null)} aria-label="Tutup"><X size={18} /></button>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-button" onClick={() => setProductToDelete(null)}>Batal</button>
              <button type="button" className="primary-action danger-action" onClick={() => deleteProduct(productToDelete)}>Hapus produk</button>
            </div>
          </div>
        </div>
      )}

      {stockProduct && (() => {
        const meta = stockReasonMeta[stockReason]
        const isCorrection = stockReason === 'Koreksi stok'
        const isOut = stockReason === 'Stok keluar' || stockReason === 'Rusak atau hilang'
        const raw = stockDelta.trim()
        const parsed = raw === '' ? null : Number(raw)
        const valid =
          parsed !== null &&
          Number.isInteger(parsed) &&
          (isCorrection ? parsed >= 0 : parsed > 0)
        const delta = !valid ? 0 : isCorrection ? parsed - stockProduct.stock : isOut ? -parsed : parsed
        const nextStock = stockProduct.stock + delta
        const added = delta > 0 ? delta : 0
        const removed = delta < 0 ? Math.abs(delta) : 0
        const isNegative = nextStock < 0
        const canSubmit = valid && delta !== 0 && !isNegative
        const thumbSrc = stockProduct.image || getProductImage(stockProduct.id)
        const stepQuantity = (direction: -1 | 1) => {
          if (raw === '' || parsed === null || !Number.isInteger(parsed)) {
            if (isCorrection) {
              setStockDelta(String(Math.max(0, stockProduct.stock + direction)))
            } else {
              setStockDelta(direction > 0 ? '1' : '')
            }
            return
          }
          const nextValue = parsed + direction
          if (isCorrection) {
            setStockDelta(String(Math.max(0, nextValue)))
          } else {
            setStockDelta(nextValue >= 1 ? String(nextValue) : '')
          }
        }
        return (
          <div className="modal-backdrop-globaliti" role="presentation" onClick={() => setStockProduct(null)}>
            <form className="form-modal stock-modal" role="dialog" aria-modal="true" aria-label={`Penyesuaian Stok ${stockProduct.name}`} onSubmit={submitStockAdjustment} onClick={(event) => event.stopPropagation()}>
              <div className="modal-header stock-modal-header">
                <div className="stock-modal-product">
                  <div
                    className="stock-modal-thumb"
                    style={thumbSrc ? { backgroundImage: `url(${thumbSrc})` } : undefined}
                    aria-hidden="true"
                  >
                    {!thumbSrc && <Package size={18} />}
                  </div>
                  <div className="stock-modal-title-group">
                    <h2>{stockProduct.name}</h2>
                    <p className="stock-modal-meta">
                      <span className="stock-modal-barcode">{stockProduct.barcode}</span>
                      <span aria-hidden="true">·</span>
                      <span>Stok {stockProduct.stock}</span>
                    </p>
                  </div>
                </div>
                <button type="button" className="modal-close" onClick={() => setStockProduct(null)} aria-label="Tutup"><X size={18} /></button>
              </div>

              <div className="stock-modal-body">
                <fieldset className="stock-reason-fieldset">
                  <legend>Alasan</legend>
                  <div className="stock-reason-grid" role="radiogroup" aria-label="Alasan">
                    {(
                      [
                        { value: 'Stok masuk', icon: Plus, tone: 'positive' },
                        { value: 'Stok keluar', icon: Minus, tone: 'danger' },
                        { value: 'Rusak atau hilang', icon: Prohibit, tone: 'danger' },
                        { value: 'Koreksi stok', icon: ArrowsDownUp, tone: 'signature' },
                      ] as const
                    ).map(({ value, icon: Icon, tone }) => {
                      const active = stockReason === value
                      return (
                        <label
                          key={value}
                          className={`stock-reason-option is-${tone}${active ? ' is-selected' : ''}`}
                        >
                          <input
                            type="radio"
                            name="stock-reason"
                            value={value}
                            checked={active}
                            onChange={() => setStockReason(value)}
                          />
                          <Icon size={15} weight="bold" aria-hidden="true" />
                          <span>{value}</span>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>

                <div className="stock-qty-group">
                  <div className="stock-qty-label-row">
                    <label htmlFor="stock-qty-input">{meta.label}</label>
                    <span className="stock-qty-hint">{meta.hint}</span>
                  </div>
                  <div className="stock-qty-control">
                    <button
                      type="button"
                      className="stock-qty-step"
                      onClick={() => stepQuantity(-1)}
                      disabled={isCorrection && valid && parsed === 0}
                      aria-label="Kurangi jumlah"
                    >
                      <Minus size={16} weight="bold" />
                    </button>
                    <input
                      id="stock-qty-input"
                      type="number"
                      step="1"
                      min={meta.min}
                      value={stockDelta}
                      onChange={(event) => setStockDelta(event.target.value)}
                      placeholder={meta.placeholder}
                    />
                    <button
                      type="button"
                      className="stock-qty-step"
                      onClick={() => stepQuantity(1)}
                      aria-label="Tambah jumlah"
                    >
                      <Plus size={16} weight="bold" />
                    </button>
                  </div>
                </div>

                <div className={`stock-next stock-summary${isNegative ? ' is-negative' : ''}`}>
                  <div className="stock-summary-main">
                    <span className="stock-summary-label">Stok setelah disimpan</span>
                    <div className="stock-summary-equation">
                      <span className="stock-summary-before">{stockProduct.stock}</span>
                      <span className="stock-summary-arrow" aria-hidden="true">→</span>
                      <strong className="stock-summary-after">{nextStock}</strong>
                    </div>
                  </div>
                  <span
                    className="stock-diff"
                    aria-label={delta > 0 ? `Bertambah ${added}` : delta < 0 ? `Berkurang ${removed}` : 'Tidak berubah'}
                  >
                    <span className={`stock-diff-add${added > 0 ? ' is-active' : ''}`}>+{added}</span>
                    <span className={`stock-diff-remove${removed > 0 ? ' is-active' : ''}`}>-{removed}</span>
                  </span>
                </div>
                {isNegative && (
                  <p className="stock-summary-error" role="alert">
                    Melebihi stok saat ini ({stockProduct.stock}).
                  </p>
                )}
              </div>

              <div className="modal-footer stock-modal-footer">
                <button type="button" className="secondary-button" onClick={() => setStockProduct(null)}>Batal</button>
                <button className="modal-primary" type="submit" disabled={!canSubmit}><Check size={16} weight="bold" /> Simpan stok</button>
              </div>
            </form>
          </div>
        )
      })()}

      {confirmResetAllStock && (
        <div className="modal-backdrop-globaliti" role="presentation" onClick={() => setConfirmResetAllStock(false)}>
          <div className="form-modal" role="dialog" aria-modal="true" aria-label="Nolkan semua stok produk" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Nolkan semua stok produk?</h2>
                <p className="modal-sub">Seluruh stok produk ({products.length} item) akan diatur menjadi 0 untuk persiapan stok opname atau pencatatan fisik dari awal. Tindakan ini tidak dapat dibatalkan.</p>
              </div>
              <button type="button" className="modal-close" onClick={() => setConfirmResetAllStock(false)} aria-label="Tutup"><X size={18} /></button>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-button" onClick={() => setConfirmResetAllStock(false)}>Batal</button>
              <button
                type="button"
                className="primary-action danger-action"
                onClick={async () => {
                  if (serverOnlineRef.current) {
                    const res = await apiResetAllStock()
                    if (!res.ok) {
                      notify(res.error || 'Gagal menolkan stok produk')
                      return
                    }
                    noteRev(res.rev)
                  }
                  setProducts((current) => current.map((p) => ({ ...p, stock: 0 })))
                  notify('Semua stok produk berhasil diatur menjadi 0')
                  setConfirmResetAllStock(false)
                }}
              >
                Nolkan semua stok
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmResetFinance && (
        <div className="modal-backdrop-globaliti" role="presentation" onClick={() => setConfirmResetFinance(false)}>
          <div className="form-modal" role="dialog" aria-modal="true" aria-label="Reset seluruh data keuangan" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Reset seluruh data keuangan?</h2>
                <p className="modal-sub">Riwayat penjualan ({sales.length} nota) dan beban operasional ({expenses.length} catatan) akan dihapus.</p>
              </div>
              <button type="button" className="modal-close" onClick={() => setConfirmResetFinance(false)} aria-label="Tutup"><X size={18} /></button>
            </div>

            <div className="modal-radio-group">
              <label className={`modal-radio-option${resetFinanceRestoreStock ? ' selected' : ''}`}>
                <input
                  type="radio"
                  name="reset_finance_mode"
                  checked={resetFinanceRestoreStock}
                  onChange={() => setResetFinanceRestoreStock(true)}
                />
                <div className="modal-radio-copy">
                  <strong>Kembalikan stok produk ke awal</strong>
                  <span>Unit yang sudah terjual ditambahkan kembali ke katalog sebelum riwayat keuangan dihapus.</span>
                </div>
              </label>

              <label className={`modal-radio-option${!resetFinanceRestoreStock ? ' selected' : ''}`}>
                <input
                  type="radio"
                  name="reset_finance_mode"
                  checked={!resetFinanceRestoreStock}
                  onChange={() => setResetFinanceRestoreStock(false)}
                />
                <div className="modal-radio-copy">
                  <strong>Pertahankan stok sekarang</strong>
                  <span>Hanya menghapus riwayat penjualan dan beban toko. Jumlah stok katalog tidak berubah.</span>
                </div>
              </label>
            </div>

            <div className="modal-footer">
              <button type="button" className="secondary-button" onClick={() => setConfirmResetFinance(false)}>Batal</button>
              <button
                type="button"
                className="primary-action danger-action"
                onClick={async () => {
                  if (serverOnlineRef.current) {
                    const res = await apiResetFinance(resetFinanceRestoreStock)
                    if (!res.ok) {
                      notify(res.error || 'Gagal mereset data keuangan')
                      return
                    }
                    noteRev(res.rev)
                    await refreshFromServer()
                    notify(
                      resetFinanceRestoreStock
                        ? 'Seluruh data keuangan berhasil direset dan stok produk dikembalikan ke awal'
                        : 'Seluruh data keuangan (penjualan dan beban) berhasil direset'
                    )
                    setConfirmResetFinance(false)
                    return
                  }
                  if (resetFinanceRestoreStock) {
                    const soldMap: Record<string, number> = {}
                    sales.forEach((s) => {
                      s.items.forEach((it) => {
                        soldMap[it.productId] = (soldMap[it.productId] || 0) + it.quantity
                      })
                    })
                    setProducts((prev) =>
                      prev.map((p) => {
                        const sold = soldMap[p.id] || 0
                        return sold > 0 ? { ...p, stock: p.stock + sold } : p
                      })
                    )
                  }
                  setSales([])
                  setExpenses([])
                  notify(
                    resetFinanceRestoreStock
                      ? 'Seluruh data keuangan berhasil direset dan stok produk dikembalikan ke awal'
                      : 'Seluruh data keuangan (penjualan dan beban) berhasil direset'
                  )
                  setConfirmResetFinance(false)
                }}
              >
                Reset Data Keuangan
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmingPayment && (
        <div className="modal-backdrop-globaliti" role="presentation" onClick={() => setConfirmingPayment(false)}>
          <div className="sale-modal" role="dialog" aria-modal="true" aria-label="Konfirmasi pembayaran" onClick={(event) => event.stopPropagation()}>
            <div className="sale-modal-head">
              <div>
                <h2>Konfirmasi pembayaran</h2>
                <p>Periksa pesanan sebelum menyelesaikan pembayaran.</p>
              </div>
              <button type="button" className="modal-close" onClick={() => setConfirmingPayment(false)} aria-label="Tutup"><X size={18} /></button>
            </div>
            <div className="sale-receipt">
              <div><span>Jumlah barang</span><strong>{cartCount}</strong></div>
              <div><span>Metode</span><strong>{paymentMethod}</strong></div>
              <div><span>Total dibayar</span><strong className="sale-receipt-total">{formatRupiah(cartTotal)}</strong></div>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-button" onClick={() => setConfirmingPayment(false)}>Kembali</button>
              <button type="button" className="modal-primary" onClick={confirmPayment}><Check size={17} weight="bold" /> Bayar {formatRupiah(cartTotal)} <kbd className="hotkey-badge">Enter</kbd></button>
            </div>
          </div>
        </div>
      )}

      {saleComplete && (
        <div className="modal-backdrop-globaliti" role="presentation" onClick={startNewSale}>
          <div className="sale-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="sale-modal-head">
              <div>
                <div className="success-mark"><Check size={22} weight="bold" /></div>
              </div>
              <button type="button" className="modal-close" onClick={startNewSale} aria-label="Tutup"><X size={18} /></button>
            </div>
            <div>
              <h2>Pembayaran berhasil</h2>
              <p>
                {serverOnlineRef.current
                  ? 'Stok telah diperbarui dan transaksi masuk ke riwayat hari ini.'
                  : 'Mode lokal: transaksi disimpan di browser ini dan tidak dikirim ke server.'}
              </p>
            </div>
            <div className="sale-receipt">
              <div><span>ID transaksi</span><strong className="sale-receipt-id">{saleComplete.id}</strong></div>
              <div><span>Total dibayar</span><strong className="sale-receipt-total">{formatRupiah(saleComplete.total)}</strong></div>
              <div><span>Metode</span><strong>{saleComplete.payment}</strong></div>
            </div>
            <button className="modal-primary" onClick={startNewSale}>Transaksi baru <kbd className="hotkey-badge">Enter</kbd> <CaretRight size={17} /></button>
          </div>
        </div>
      )}

      {notice && (() => {
        const lower = notice.toLowerCase()
        const isError = /(gagal|tidak valid|tidak ditemukan|tidak dapat|tidak boleh|wajib|harus|sudah digunakan|sudah dihapus)/.test(lower)
        const isWarning = !isError && /(tidak mencukupi|tersisa|dihapus|direset|dinonaktifkan|tidak ada perubahan|belum diatur|putus)/.test(lower)
        const isSuccess = !isError && !isWarning && /(berhasil|disimpan|ditambahkan|diperbarui|dicatat|selesai)/.test(lower)
        const tone = isError ? 'error' : isWarning ? 'warning' : isSuccess ? 'success' : 'info'
        const title = isError ? 'Terjadi Kesalahan' : isWarning ? 'Perhatian' : isSuccess ? 'Berhasil' : 'Pemberitahuan'
        const Icon = isError ? WarningCircle : isWarning ? Warning : isSuccess ? CheckCircle : Info
        return (
          <div
            className="notice-modal-backdrop"
            role="presentation"
            onClick={() => setNotice('')}
          >
            <div
              className={`notice-modal-dialog notice-toast is-${tone}`}
              role={isError || isWarning ? 'alertdialog' : 'status'}
              aria-live={isError || isWarning ? 'assertive' : 'polite'}
              aria-label={title}
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className="notice-modal-close-icon"
                aria-label="Tutup pemberitahuan"
                onClick={() => setNotice('')}
              >
                <X size={16} weight="bold" />
              </button>
              <div className="notice-modal-body">
                <div className={`notice-icon-circle is-${tone}`}>
                  <Icon size={22} weight="bold" aria-hidden="true" />
                </div>
                <div className="notice-modal-text-group">
                  <h3 className="notice-modal-title">{title}</h3>
                  <div className="notice-modal-content">
                    {notice}
                  </div>
                </div>
              </div>
              <div className="notice-modal-footer">
                <button
                  type="button"
                  className="primary-action notice-modal-btn"
                  onClick={() => setNotice('')}
                  autoFocus
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}

function SearchEmpty() {
  return <MagnifyingGlass size={19} />
}

export default GlobalitiApp

