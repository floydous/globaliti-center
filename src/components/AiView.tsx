import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  Copy,
  Key,
  Keyboard,
  Lightning,
  Package,
  PaperPlaneTilt,
  PencilSimple,
  PlusCircle,
  Receipt,
  ShoppingCart,
  Sparkle,
  Tag,
  Warning,
  X,
} from '@phosphor-icons/react'
import MarkdownContent from './MarkdownContent'
import { SYSTEM_MANUAL_MD } from '../docs/systemManual'
import type { AiAction, AiMessage, Expense, PaymentHotkeys, Product, Sale } from '../types'
import { estimateCost } from '../lib/hpp'
import { apiHeaders } from '../lib/apiAuth'
import { costRatio, type BusinessProfile } from '../lib/business'
import { localDateKey } from '../lib/dailySales'

const MAX_AI_AMOUNT = 1_000_000_000
const AI_HOTKEY_PATTERN = /^(F([1-9]|1[0-2])|[A-Za-z0-9])$/
const MAX_HISTORY_MESSAGES = 6
const MAX_HISTORY_ITEM_CHARS = 600
const MAX_HISTORY_TOTAL_CHARS = 2_400
const MAX_USER_INPUT_CHARS = 2_000
const MAX_AI_COMPLETION_TOKENS = 1_200

const QUICK_PROMPTS = [
  'Produk apa yang stoknya menipis?',
  'Ringkasan penjualan hari ini',
  'Transaksi terakhir beli apa?',
  'Cara mencatat beban operasional',
]

type AiViewProps = {
  products: Product[]
  sales: Sale[]
  expenses: Expense[]
  profile: BusinessProfile
  groqEnabled?: boolean
  messages: AiMessage[]
  onUpdateMessages: React.Dispatch<React.SetStateAction<AiMessage[]>>
  onCommitMessages?: (messages: AiMessage[]) => void
  onReplaceMessages?: (messages: AiMessage[]) => void
  onAdjustStock: (productId: string, delta: number, reason: string) => boolean | void
  onRecordSale?: (items: Array<{ productId: string; quantity: number; price: number }>, payment: 'Tunai' | 'QRIS') => boolean | void
  onRecordExpense?: (description: string, amount: number) => boolean | void
  onUpdatePrice?: (productId: string, newPrice: number) => boolean | void
  onAddProduct?: (product: Omit<Product, 'id' | 'active'>) => boolean | void
  variant?: 'page' | 'floating'
  paymentHotkeys?: PaymentHotkeys
  onUpdatePaymentHotkeys?: (hotkeys: PaymentHotkeys) => boolean | void
  onOpenSettings?: () => void
}

const formatRupiah = (value: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value)

export default function AiView({
  products,
  sales,
  expenses,
  profile,
  groqEnabled = false,
  messages,
  onUpdateMessages,
  onCommitMessages,
  onReplaceMessages,
  onAdjustStock,
  onRecordSale,
  onRecordExpense,
  onUpdatePrice,
  onAddProduct,
  variant = 'page',
  paymentHotkeys,
  onUpdatePaymentHotkeys,
  onOpenSettings,
}: AiViewProps) {
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [engineError, setEngineError] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const editInputRef = useRef<HTMLTextAreaElement>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setEngineError(null)
    if (!groqEnabled) {
      setEditingId(null)
      setEditDraft('')
    }
  }, [groqEnabled])
  useEffect(() => {
    if (!editingId) return
    const el = editInputRef.current
    if (!el) return
    el.focus()
    const len = el.value.length
    el.setSelectionRange(len, len)
  }, [editingId])
  useEffect(() => () => {
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
  }, [])
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    if (messages.length <= 1 && !loading) {
      list.scrollTop = 0
      return
    }
    list.scrollTop = list.scrollHeight
  }, [messages, loading])

  // Helper untuk mencocokkan kata utuh dengan batasan kata (menghindari false-positive seperti 'rak' dalam 'bicarakan')
  // Helper untuk melabeli kategori tindakan secara manusiawi dan elegan
  const getActionCategory = (type: string): { label: string; icon: ReactNode } => {
    switch (type) {
      case 'record_sale':
        return { label: 'Pencatatan Penjualan', icon: <ShoppingCart size={15} /> }
      case 'adjust_stock':
        return { label: 'Penyesuaian Stok', icon: <Package size={15} /> }
      case 'record_expense':
        return { label: 'Pengeluaran Toko', icon: <Receipt size={15} /> }
      case 'update_price':
        return { label: 'Perubahan Harga', icon: <Tag size={15} /> }
      case 'update_payment_hotkeys':
        return { label: 'Pintasan Hotkey Kasir', icon: <Keyboard size={15} /> }
      case 'add_product':
        return { label: 'Pendaftaran Produk', icon: <PlusCircle size={15} /> }
      default:
        return { label: 'Tindakan Sistem', icon: <Lightning size={15} /> }
    }
  }

  const hasWord = (text: string, words: string[]): boolean => {
    return words.some((word) => {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const regex = new RegExp(`(?:^|[^a-zA-Z0-9_-])${escaped}(?:$|[^a-zA-Z0-9_-])`, 'i')
      return regex.test(text)
    })
  }

  // Helper untuk mengekstrak kuantitas unit tanpa tertipu reduplikasi (hal2) atau nominal uang (Rp 7.000)
  const extractQuantity = (text: string): number | null => {
    const cleaned = text
      .replace(/[a-zA-Z]+2\b/g, '')
      .replace(/\brp\s*\d[\d.,]*/gi, ' ')
      .replace(/\bharga\s+\d[\d.,]*/gi, ' ')
      .replace(/\b\d{1,3}(?:\.\d{3})+\b/g, ' ')
    const patternMatch = cleaned.match(/(?:[+]|nambah\w*|tambah\w*|restok\w*|restock\w*|re-stok|masuk\w*|kirim\w*|pasok\w*|ada|sebanyak|isi\w*|stok|beli\w*|laku|terjual|rusak|pecah|mencair)?\s*(\b\d+\b)\s*(?:cup|cone|stick|pcs|buah|unit|biji|porsi|halaman|hal)?/i)
    const standaloneMatch = cleaned.match(/\b\d+\b/)
    const numStr = patternMatch && patternMatch[1] ? patternMatch[1] : (standaloneMatch ? standaloneMatch[0] : null)
    if (!numStr) return null
    const val = parseInt(numStr, 10)
    return isNaN(val) ? null : val
  }

  // Helper untuk mengekstrak nominal uang Rupiah (mendukung pemisah ribuan titik seperti 7.000 atau 50.000)
  const extractAmount = (text: string): number | null => {
    const cleaned = text.replace(/[a-zA-Z]+2\b/g, '')
    const matches = cleaned.match(/\d{1,3}(?:\.\d{3})+|\d+/g)
    if (!matches || matches.length === 0) return null
    const raw = matches[matches.length - 1].replace(/\./g, '')
    const val = parseInt(raw, 10)
    return Number.isSafeInteger(val) ? val : null
  }

  // Helper untuk mencari produk yang disebut dalam teks (lengkap atau kata kunci spesifik)
  const findProductInText = (text: string): Product | undefined => {
    const t = text.toLowerCase()
    // 1. Coba match nama lengkap (misal: "vanilla cone", "matcha cup", "strawberry cup")
    const exact = products.find((p) => t.includes(p.name.toLowerCase()))
    if (exact) return exact

    // 2. Coba match kata unik nama produk atau kata rasa
    return products.find((p) => {
      const words = p.name.toLowerCase().split(' ')
      return words.some((w) => w.length >= 4 && t.includes(w))
    })
  }

  // Engine Local Tool Handler / Intelligent Assistant
  const processQuery = (query: string, history: AiMessage[] = []): { text: string; action?: AiAction; actions?: AiAction[] } => {
    const q = query.toLowerCase().trim()

    // 1. Salam / Sapaan Ramah (Halo, Hai, Pagi, Siang, Malam, Tes, Assalamualaikum, dsb)
    const isGreeting = /^(halo|hai|hi|hey|hei|pagi|siang|sore|malam|selamat pagi|selamat siang|selamat sore|selamat malam|tes|test|halo\?|assalamualaikum)[\s?!.]*$/i.test(q)
    if (isGreeting) {
      return {
        text: 'Halo! Ada yang bisa saya bantu untuk operasional kasir atau cek stok es krim hari ini? Anda bisa tanya stok, minta bantu catat barang keluar/masuk, atau cek penjualan.',
      }
    }

    // 2. Ucapan Terima Kasih / Closing
    if (/^(terima kasih|makasih|thanks|thank you|matur suksma|mantap|siap|sip)[\s?!.]*$/i.test(q)) {
      return {
        text: 'Sama-sama! Senang bisa membantu kelancaran operasional toko. Semangat melayani pelanggan!',
      }
    }

    // 2a. Intent Mengingat Percakapan Sebelumnya / Memory Recall
    // Contoh: "apakah kamu ingat hal2 yang aku bicarakan sebelumnya", "kamu ingat apa yang kita bicarakan tadi?", "tadi aku bilang apa?"
    const isRecallIntent =
      /(?:ingat|mengingat|percakapan|obrolan|bicara|bahas|ngomong|tadi)\b/i.test(q) &&
      /(?:kamu|ingat|apa\s+saja|hal|tadi|sebelumnya|riwayat|rekap|sebelum)/i.test(q) &&
      !hasWord(q, ['stok', 'beli', 'jual', 'beban', 'harga'])

    if (isRecallIntent) {
      const userTurns = history.filter((m) => m.role === 'user')
      if (userTurns.length === 0) {
        return {
          text: 'Tentu, saya siap mengingat percakapan kita! Sesi ini baru dimulai dan belum ada pesan sebelumnya. Ada yang ingin Anda diskusikan atau tanyakan seputar kasir dan stok toko?',
        }
      }

      const recapLines: string[] = []
      history.forEach((m) => {
        if (m.role === 'user') {
          recapLines.push(`- **Anda:** "${m.text}"`)
        } else if (m.action) {
          recapLines.push(`  ↳ *Tindakan sistem disiapkan:* ${m.action.description} (${m.action.status === 'applied' ? 'Telah Diterapkan' : 'Siap Diterapkan'})`)
        }
      })

      return {
        text: `Tentu, saya mengingat seluruh percakapan kita dalam sesi ini:\n\n${recapLines.slice(-6).join('\n')}\n\nSeluruh konteks ini tersimpan aman dalam sesi kasir saat ini. Ada hal lain yang ingin Anda kelola atau tindaklanjuti?`,
      }
    }

    // 5.5 Cek Pelanggan / Transaksi Penjualan Terakhir di Kasir POS
    // Contoh: "pelanggan terakhir ada beli apa ya?", "nota terakhir beli apa", "pembeli terakhir"
    if (
      q.includes('pelanggan terakhir') ||
      q.includes('pembeli terakhir') ||
      q.includes('nota terakhir') ||
      q.includes('transaksi terakhir') ||
      q.includes('transaksi paling baru') ||
      q.includes('terakhir beli apa') ||
      q.includes('tadi beli apa') ||
      q.includes('struk terakhir') ||
      ((q.includes('terakhir') || q.includes('paling baru') || q.includes('tadi')) && (q.includes('beli') || q.includes('nota') || q.includes('transaksi') || q.includes('pelanggan') || q.includes('pembeli')))
    ) {
      const sortedSales = [...sales].sort((a, b) => b.id.localeCompare(a.id))
      const last = sortedSales[0]
      if (!last) {
        return {
          text: 'Belum ada transaksi penjualan kasir POS yang tercatat hari ini.',
        }
      }

      const itemsDetail = last.items
        .map((it) => {
          const p = products.find((prod) => prod.id === it.productId)
          const name = p ? p.name : it.productId
          return `- **${name}**: ${it.quantity} × ${formatRupiah(it.price)} = **${formatRupiah(it.price * it.quantity)}**`
        })
        .join('\n')

      return {
        text: `Halo! Pelanggan terakhir yang bertransaksi tercatat pada **Nota ${last.id}** pukul **${last.time}**:\n\n${itemsDetail}\n\n- **Total Tagihan:** **${formatRupiah(last.total)}**\n- **Metode Pembayaran:** **${last.payment}**\n\nSeluruh data ini tersimpan aman di basis data kasir POS toko. Ada yang ingin Anda tindak lanjuti?`,
      }
    }

    // 5.7 Cek Produk Paling Laku / Terlaris Hari Ini
    // Contoh: "produk apa yang paling laku hari ini?", "es krim terlaris apa?"
    if (q.includes('paling laku') || q.includes('terlaris') || q.includes('paling laris') || q.includes('favorit')) {
      const productSalesCount: Record<string, number> = {}
      sales.forEach((s) => {
        s.items.forEach((it) => {
          productSalesCount[it.productId] = (productSalesCount[it.productId] || 0) + it.quantity
        })
      })

      const ranked = Object.entries(productSalesCount).sort((a, b) => b[1] - a[1])
      if (ranked.length === 0) {
        return {
          text: 'Belum ada transaksi penjualan es krim yang tercatat hari ini untuk menghitung produk terlaris.',
        }
      }

      const rankList = ranked
        .map(([pid, qty], idx) => {
          const p = products.find((prod) => prod.id === pid)
          return `${idx + 1}. **${p ? p.name : pid}**: terjual **${qty}**`
        })
        .join('\n')

      return {
        text: `Peringkat es krim terlaris hari ini berdasarkan transaksi kasir POS:\n\n${rankList}\n\nSemua data ini dihitung langsung dari riwayat nota kasir hari ini.`,
      }
    }

    // Ekstrak angka kuantitas & nominal uang
    const extractedQty = extractQuantity(q)
    const extractedAmount = extractAmount(q)

    // Cari produk di pesan saat ini
    let matchedProduct = findProductInText(q)

    // Deteksi permintaan pendaftaran produk baru (tidak didukung via asisten chat)
    const isProductCreation = /(?:tambah(?:kan)?|buat|daftar(?:kan)?|input)\s+produk(?:\s+baru)?/i.test(q)
    if (isProductCreation) {
      return {
        text: 'Penambahan produk baru belum dapat dilakukan lewat asisten chat. Silakan buka menu **Katalog & Stok**, lalu klik **Tambah Produk** untuk mengisi barcode, nama, harga jual, dan stok awal.',
      }
    }

    // Deteksi intent-intent aksi spesifik
    const isDamagedOrLost = hasWord(q, ['rusak', 'pecah', 'mencair', 'cair', 'basi', 'hilang', 'kedaluwarsa', 'expired'])
    const isRestock = (
      /\b(?:tambah|nambah|restok|restock|re-stok|pasok|kirim|kulak)\w*\b/i.test(q) ||
      hasWord(q, ['masuk', 'pasokan', 'kiriman', 'kulakan', 'pasok']) ||
      q.includes('tambah stok') ||
      q.includes('barang masuk') ||
      q.includes('stok baru') ||
      q.includes('belanja stok')
    ) && !isDamagedOrLost

    const isExplicitSale = hasWord(q, ['jual', 'penjualan', 'transaksi', 'laku', 'terjual']) || q.includes('catat penjualan')
    const isUnrecordedSale =
      q.includes('lupa input') || q.includes('lupa masukin') || q.includes('lupa catat') || q.includes('lupa memasukan') || q.includes('belum diinput') || q.includes('belum masuk') ||
      ((hasWord(q, ['beli', 'membeli']) || q.includes('ada yang beli') || q.includes('seseorang membeli')) && !q.includes('beli bahan') && !q.includes('beli kertas'))

    const isPriceChange = (q.includes('ubah harga') || q.includes('ganti harga') || q.includes('set harga')) && extractedAmount !== null

    const physicalLocations = ['freezer', 'kulkas', 'showcase', 'etalase', 'lemari es', 'gudang', 'rak']
    const physicalKeywords = ['fisik', 'nyata', 'aslinya', 'sebenarnya', 'riil', 'opname', 'hitung']
    const hasPhysicalWord = hasWord(q, [...physicalLocations, ...physicalKeywords])
    const hasDiscrepancyContext = hasWord(q, ['tapi', 'cuma', 'hanya', 'tinggal', 'ternyata', 'kok']) && hasWord(q, ['ada', 'tersisa', 'sisa', 'hitung'])
    const isPhysicalDiscrepancy = (hasPhysicalWord || hasDiscrepancyContext) && extractedQty !== null && !isRestock && !isDamagedOrLost

    // 2b. Pertanyaan Skeptis / Konfirmasi ("Yakin?", "Beneran?", "Serius?", "Masa sih?")
    const isSkeptic = /^(yakin\??|beneran\??|serius\??|masa\??|masa sih\??|kamu yakin\??|bener\??)[\s?!.]*$/i.test(q)

    // Cari produk dari riwayat hanya jika konteksnya mengarah pada aksi atau follow-up produk
    const isProductContext = isSkeptic || isRestock || isPhysicalDiscrepancy || isExplicitSale || isUnrecordedSale || isDamagedOrLost || isPriceChange || hasWord(q, ['stok', 'sisa', 'harga', 'modal', 'barcode', 'yakin', 'beneran', 'serius'])
    if (!matchedProduct && isProductContext && history.length > 0) {
      for (let i = history.length - 1; i >= 0; i--) {
        const p = findProductInText(history[i].text)
        if (p) {
          matchedProduct = p
          break
        }
      }
    }
    if (isSkeptic) {
      if (matchedProduct) {
        return {
          text: `Berdasarkan catatan sistem kasir saat ini, stok tercatat **${matchedProduct.name}** adalah **${matchedProduct.stock}**.\n\nNamun jika jumlah fisik di freezer berbeda (misalnya ada barang rusak atau penjualan belum sempat diinput), beri tahu saya jumlah aslinya (contoh: *"Di freezer hanya ada 12"*). Saya akan langsung siapkan kartu penyesuaian stok opname agar sistem sinkron dengan fisik.`,
        }
      }
      return {
        text: `Data yang saya tampilkan berdasarkan catatan transaksi kasir dan mutasi stok saat ini. Jika Anda menemukan selisih dengan fisik di freezer atau toko, beri tahu saya agar bisa disesuaikan.`,
      }
    }

    // 2c. Intent Tambah Stok / Restok Barang
    // Contoh: "Aku baru aja restok dan sekarang nambah 50", "tambahkan 50", "tambah stok Matcha Cup 10", "ada kiriman 20 cone"
    if (isRestock) {
      if (matchedProduct) {
        if (extractedQty !== null && (extractedQty <= 0 || extractedQty > 100000)) {
          return {
            text: `Jumlah penambahan stok untuk **${matchedProduct.name}** harus berupa angka bulat antara **1** dan **100.000** unit. Kartu perubahan tidak dibuat.`,
          }
        }
        const qty = extractedQty && extractedQty > 0 ? extractedQty : 10
        const nextStock = matchedProduct.stock + qty
        return {
          text: `Saya telah menyiapkan kartu konfirmasi penambahan stok untuk **${matchedProduct.name}** sebanyak **+${qty}** (stok akan bertambah dari ${matchedProduct.stock} menjadi ${nextStock}).\n\nSilakan klik **Terapkan Perubahan** di bawah jika sudah sesuai fisik barang.`,
          action: {
            id: `act-${Date.now()}`,
            action: 'adjust_stock',
            description: `Tambah stok ${matchedProduct.name} sebanyak ${qty}`,
            params: {
              productId: matchedProduct.id,
              delta: qty,
              reason: 'Penambahan stok via asisten AI',
            },
            status: 'pending',
          },
        }
      } else {
        return {
          text: `Produk mana yang ingin ditambah stoknya? Produk yang tersedia saat ini:\n${products.map((p) => `- ${p.name} (sisa ${p.stock})`).join('\n')}\n\nSebutkan nama produk dan jumlahnya, contoh: *"Tambah stok Vanilla Cone 10"*`,
        }
      }
    }

    // 2d. Intent Selisih Stok Fisik / Stok Opname / Freezer
    // Contoh: "Tapi di freezer hanya ada 12 cone", "di kulkas cuma ada 10", "fisik cuma 12", "aslinya cuma 12", "ternyata tinggal 12"
    if (isPhysicalDiscrepancy && matchedProduct && extractedQty !== null) {
      const physicalStock = extractedQty
      const systemStock = matchedProduct.stock
      const delta = physicalStock - systemStock
      if (physicalStock < 0 || Math.abs(delta) > 100000) {
        return {
          text: `Jumlah fisik untuk **${matchedProduct.name}** melebihi batas penyesuaian maksimum (±100.000 unit). Kartu perubahan tidak dibuat.`,
        }
      }

      if (delta < 0) {
        const diff = Math.abs(delta)
        return {
          text: `Baik, saya catat ada selisih fisik untuk **${matchedProduct.name}**:\n\n- **Catatan Sistem:** ${systemStock}\n- **Fisik di Freezer:** **${physicalStock}**\n- **Selisih:** **-${diff}**\n\nHal ini bisa disebabkan oleh barang rusak, mencair, atau penjualan yang belum sempat tercatat di kasir. Saya telah menyiapkan kartu penyesuaian stok opname untuk menyinkronkan stok sistem menjadi **${physicalStock}**.\n\nSilakan klik **Terapkan Perubahan** di bawah ini:`,
          action: {
            id: `act-${Date.now()}`,
            action: 'adjust_stock',
            description: `Sesuaikan stok opname ${matchedProduct.name} menjadi ${physicalStock} (-${diff} selisih fisik)`,
            params: {
              productId: matchedProduct.id,
              delta: delta,
              reason: 'Penyesuaian stok opname fisik di freezer',
            },
            status: 'pending',
          },
        }
      } else if (delta > 0) {
        return {
          text: `Baik, fisik di freezer ternyata lebih banyak dari catatan sistem untuk **${matchedProduct.name}**:\n\n- **Catatan Sistem:** ${systemStock}\n- **Fisik di Freezer:** **${physicalStock}**\n- **Selisih:** **+${delta}**\n\nSaya telah menyiapkan kartu penyesuaian stok opname untuk menyinkronkan stok sistem menjadi **${physicalStock}**.\n\nSilakan periksa dan klik **Terapkan Perubahan** di bawah ini:`,
          action: {
            id: `act-${Date.now()}`,
            action: 'adjust_stock',
            description: `Sesuaikan stok opname ${matchedProduct.name} menjadi ${physicalStock} (+${delta} selisih fisik)`,
            params: {
              productId: matchedProduct.id,
              delta: delta,
              reason: 'Penyesuaian stok opname fisik di freezer',
            },
            status: 'pending',
          },
        }
      } else {
        return {
          text: `Jumlah fisik di freezer (**${physicalStock}**) sudah sama persis dengan catatan sistem saat ini (**${systemStock}**). Data stok sudah sinkron.`,
        }
      }
    }

    // 3. Intent Pencatatan Penjualan / Barang Laku / Lupa Diinput ke Kasir
    // Contoh: "seseorang membeli matcha cup tapi saya lupa memasukan datanya ke sini, bisakah kamu melakukannya untuk k"
    // Contoh: "catat penjualan matcha cup 2 tunai", "ada yang beli cokelat stick 3"
    if ((isExplicitSale || isUnrecordedSale) && matchedProduct) {
      if (extractedQty !== null && (extractedQty <= 0 || extractedQty > 10000)) {
        return {
          text: `Jumlah penjualan **${matchedProduct.name}** harus berupa angka bulat antara **1** dan **10.000** unit. Kartu perubahan tidak dibuat.`,
        }
      }
      const qty = extractedQty && extractedQty > 0 ? extractedQty : 1
      if (qty > matchedProduct.stock) {
        return {
          text: `Jumlah penjualan **${matchedProduct.name}** sebanyak **${qty}** melebihi stok tercatat (**${matchedProduct.stock}**). Kartu perubahan tidak dibuat.`,
        }
      }
      const isQris = q.includes('qris')
      const paymentMethod: 'Tunai' | 'QRIS' = isQris ? 'QRIS' : 'Tunai'
      const totalPrice = matchedProduct.price * qty

      return {
        text: `Baik, saya langsung siapkan pencatatan transaksi penjualan untuk Anda:\n\n- **Produk:** ${matchedProduct.name} (${qty})\n- **Total Pendapatan:** **${formatRupiah(totalPrice)}**\n- **Metode Pembayaran:** ${paymentMethod}\n\nSetelah Anda menekan **Terapkan Transaksi**, sistem akan otomatis memotong stok fisik (-${qty}) dan memasukkan uang penjualan ke buku kas laporan keuangan hari ini.`,
        action: {
          id: `act-${Date.now()}`,
          action: 'record_sale',
          description: `Catat transaksi penjualan: ${matchedProduct.name} (${qty}) senilai ${formatRupiah(totalPrice)} via ${paymentMethod}`,
          params: {
            items: [{ productId: matchedProduct.id, quantity: qty, price: matchedProduct.price }],
            payment: paymentMethod,
          },
          status: 'pending',
        },
      }
    }

    // Tangani barang rusak / mencair / hilang / koreksi stok keluar non-penjualan
    if (isDamagedOrLost && matchedProduct) {
      if (extractedQty !== null && (extractedQty <= 0 || extractedQty > 100000)) {
        return {
          text: `Jumlah pengurangan stok untuk **${matchedProduct.name}** harus berupa angka bulat antara **1** dan **100.000** unit. Kartu perubahan tidak dibuat.`,
        }
      }
      const qty = extractedQty && extractedQty > 0 ? extractedQty : 1
      if (qty > matchedProduct.stock) {
        return {
          text: `Pengurangan stok **${matchedProduct.name}** sebanyak **${qty}** melebihi stok tercatat (**${matchedProduct.stock}**). Stok akhir tidak boleh negatif, sehingga kartu perubahan tidak dibuat.`,
        }
      }
      const nextStock = matchedProduct.stock - qty
      return {
        text: `Saya mengerti. Untuk produk **${matchedProduct.name}** yang rusak/mencair sebanyak **${qty}**, saya sudah siapkan kartu penyesuaian untuk mengeluarkan item tersebut dari stok fisik (dari ${matchedProduct.stock} menjadi ${nextStock}).\n\nSilakan periksa dan klik **Terapkan Perubahan** di bawah:`,
        action: {
          id: `act-${Date.now()}`,
          action: 'adjust_stock',
          description: `Koreksi stok ${matchedProduct.name} (-${qty}) karena rusak/mencair`,
          params: {
            productId: matchedProduct.id,
            delta: -qty,
            reason: 'Koreksi stok barang rusak/hilang',
          },
          status: 'pending',
        },
      }
    }

    // 4. Intent Catat Beban Operasional Toko
    // Contoh: "catat beban beli kertas 50000", "pengeluaran listrik 100000", "beban operasional beli sabun 15000"
    const isExpense = hasWord(q, ['beban', 'biaya', 'pengeluaran', 'ongkos']) || q.includes('bayar listrik') || q.includes('beli kertas') || q.includes('beli tinta') || q.includes('beli sabun') || q.includes('beli kantong')
    if (isExpense && extractedAmount !== null) {
      const amount = extractedAmount
      if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_AI_AMOUNT) {
        return {
          text: `Nominal beban harus berupa angka bulat antara **Rp 1** dan **${formatRupiah(MAX_AI_AMOUNT)}**. Kartu perubahan tidak dibuat.`,
        }
      }
      const isBahan = hasWord(q, ['bahan', 'kertas', 'tinta', 'plastik'])
      const cleanDesc = q
        .replace(/catat|beban|biaya|pengeluaran|sebesar|rp|\d+/gi, '')
        .trim() || (isBahan ? 'Pembelian Bahan/Perlengkapan' : 'Beban Operasional Toko')
      const formattedDesc = cleanDesc.charAt(0).toUpperCase() + cleanDesc.slice(1)

      return {
        text: `Saya telah menyiapkan pencatatan beban pengeluaran toko untuk Anda:\n\n- **Keterangan:** ${formattedDesc}\n- **Jumlah Nominal:** **${formatRupiah(amount)}**\n\nSetelah Anda klik **Terapkan Perubahan**, pengeluaran ini langsung dibukukan ke Laporan Keuangan Laba Rugi dan kas toko.`,
        action: {
          id: `act-${Date.now()}`,
          action: 'record_expense',
          description: `Catat beban ${formattedDesc} senilai ${formatRupiah(amount)}`,
          params: {
            description: formattedDesc,
            amount,
          },
          status: 'pending',
        },
      }
    }


    // 6.5 Intent Ubah Hotkey Pembayaran Kasir POS (Tunai & QRIS)
    // Contoh: "ubah hotkey tunai jadi T dan qris jadi Q", "ganti hotkey 1 dan 2", "set shortcut tunai F1 qris F2"
    if (q.includes('hotkey') || q.includes('shortcut') || (q.includes('tombol') && (q.includes('tunai') || q.includes('qris')))) {
      let tunaiKey = '1'
      let qrisKey = '2'

      const tunaiMatch = q.match(/tunai\s*(?:menjadi|jadi|=|:)?\s*([a-zA-Z0-9]+|f\d+)/i) ||
                         q.match(/([a-zA-Z0-9]+|f\d+)\s*(?:untuk|buat)?\s*tunai/i)
      const qrisMatch = q.match(/qris\s*(?:menjadi|jadi|=|:)?\s*([a-zA-Z0-9]+|f\d+)/i) ||
                        q.match(/([a-zA-Z0-9]+|f\d+)\s*(?:untuk|buat)?\s*qris/i)

      if (tunaiMatch) tunaiKey = tunaiMatch[1].toUpperCase()
      if (qrisMatch) qrisKey = qrisMatch[1].toUpperCase()

      const pairMatch = q.match(/(?:tombol|hotkey|shortcut)\s*([a-zA-Z0-9]+)\s*(?:dan|,|&)\s*([a-zA-Z0-9]+)/i)
      if (!tunaiMatch && !qrisMatch && pairMatch) {
        tunaiKey = pairMatch[1].toUpperCase()
        qrisKey = pairMatch[2].toUpperCase()
      }

      if (!AI_HOTKEY_PATTERN.test(tunaiKey) || !AI_HOTKEY_PATTERN.test(qrisKey) || tunaiKey === qrisKey) {
        return {
          text: 'Hotkey pembayaran harus berupa satu karakter alfanumerik atau tombol **F1–F12**, dan tombol **Tunai** serta **QRIS** tidak boleh sama. Kartu perubahan tidak dibuat.',
        }
      }

      return {
        text: `Saya telah menyiapkan pembaruan tombol pintasan (*hotkey*) metode pembayaran kasir POS:\n\n- **Tunai:** Tombol **[${tunaiKey}]**\n- **QRIS:** Tombol **[${qrisKey}]**\n\nSetelah Anda klik **Terapkan Perubahan**, tombol pada kasir POS beserta lencana pintasannya akan langsung aktif.`,
        action: {
          id: `act-${Date.now()}`,
          action: 'update_payment_hotkeys',
          description: `Ubah hotkey pembayaran: Tunai [${tunaiKey}], QRIS [${qrisKey}]`,
          params: {
            tunai: tunaiKey,
            qris: qrisKey,
          },
          status: 'pending',
        },
      }
    }

    // 7. Intent Ubah Harga Jual Produk
    // Contoh: "ubah harga matcha cup jadi 9000", "ganti harga vanilla cone 7000"
    if (isPriceChange && matchedProduct && extractedAmount !== null) {
      const newPrice = extractedAmount
      if (!Number.isInteger(newPrice) || newPrice < 0 || newPrice > MAX_AI_AMOUNT) {
        return {
          text: `Harga jual untuk **${matchedProduct.name}** harus berupa angka bulat antara **Rp 0** dan **${formatRupiah(MAX_AI_AMOUNT)}**. Kartu perubahan tidak dibuat.`,
        }
      }
      return {
        text: `Saya telah menyiapkan kartu konfirmasi perubahan harga jual produk **${matchedProduct.name}** dari ${formatRupiah(matchedProduct.price)} menjadi **${formatRupiah(newPrice)}**.\n\nSilakan klik **Terapkan Perubahan** di bawah ini:`,
        action: {
          id: `act-${Date.now()}`,
          action: 'update_price',
          description: `Ubah harga jual ${matchedProduct.name} dari ${formatRupiah(matchedProduct.price)} menjadi ${formatRupiah(newPrice)}`,
          params: {
            productId: matchedProduct.id,
            newPrice,
          },
          status: 'pending',
        },
      }
    }

    // 8. Cek Stok Produk Spesifik (Jawaban Ramah & Tidak Teknikal)
    // Contoh: "berapa stok matcha cup sekarang?", "sisa matcha cup?", "ada matcha cup?"
    if (matchedProduct) {
      const wantsTechnical = ['barcode', 'modal', 'hpp', 'detail', 'lengkap', 'spesifikasi', 'kode'].some((k) => q.includes(k))

      if (wantsTechnical) {
        return {
          text: `Data detail produk **${matchedProduct.name}**:\n- **Barcode:** \`${matchedProduct.barcode}\`\n- **Stok Fisik:** ${matchedProduct.stock}\n- **Harga Jual:** ${formatRupiah(matchedProduct.price)}\n- **Status:** ${matchedProduct.active ? 'Aktif' : 'Nonaktif'}`,
        }
      }

      return {
        text: `Sisa stok **${matchedProduct.name}** saat ini ada **${matchedProduct.stock}** di toko dengan harga jual **${formatRupiah(matchedProduct.price)}**.`,
      }
    }

    // 9. Cek Stok Paling Sedikit / Habis
    if (q.includes('menipis') || q.includes('sedikit') || q.includes('rendah') || q.includes('habis') || q.includes('mau habis')) {
      const lowestStock = [...products].sort((a, b) => a.stock - b.stock).slice(0, 5)
      if (lowestStock.length === 0) {
        return {
          text: 'Belum ada produk yang terdaftar di katalog.',
        }
      }
      const list = lowestStock
        .map((p) => `- **${p.name}:** tersisa **${p.stock}**`)
        .join('\n')
      return {
        text: `Daftar produk dengan stok paling sedikit saat ini:\n\n${list}`,
      }
    }

    // 10. Cek Penjualan / Omzet / Laba Hari Ini (sinkron dengan tanggal lokal & rumus HPP Laba Rugi)
    if (q.includes('penjualan') || q.includes('omzet') || q.includes('pendapatan') || q.includes('laba') || q.includes('rugi') || q.includes('untung') || q.includes('keuangan')) {
      const todayKey = localDateKey()
      const ratio = costRatio(profile)
      const calcSummary = (saleRows: Sale[], expRows: Expense[]) => {
        const rev = saleRows.reduce((sum, s) => sum + s.total, 0)
        const cogs = saleRows.reduce(
          (sum, s) => sum + s.items.reduce((itemSum, it) => itemSum + estimateCost(it.price, ratio) * it.quantity, 0),
          0
        )
        const exp = expRows.reduce((sum, e) => sum + e.amount, 0)
        return { rev, cogs, grossProfit: rev - cogs, exp, netProfit: rev - cogs - exp }
      }
      const wantsAllTime = (q.includes('keseluruhan') || q.includes('semua') || q.includes('total') || q.includes('akumulasi')) && !q.includes('hari ini')
      const targetSales = wantsAllTime ? sales : sales.filter((s) => s.date === todayKey)
      const targetExpenses = wantsAllTime ? expenses : expenses.filter((e) => e.date === todayKey)
      const stats = calcSummary(targetSales, targetExpenses)
      const scopeLabel = wantsAllTime ? 'seluruh periode tercatat' : `hari ini (${todayKey})`

      return {
        text: `Ringkasan penjualan dan keuntungan ${scopeLabel}:\n\n- **Penjualan Es Krim:** ${formatRupiah(stats.rev)} (${targetSales.length} nota transaksi)\n- **Beban Pokok (HPP Es Krim estimasi ${profile.costRatioPercent}%):** ${formatRupiah(stats.cogs)}\n- **Laba Kotor (estimasi):** ${formatRupiah(stats.grossProfit)}\n- **Beban Operasional Toko:** ${formatRupiah(stats.exp)}\n- **Laba Bersih (estimasi):** **${formatRupiah(stats.netProfit)}**\n\nAngka dihitung dengan rumus yang sama seperti tab **Laba Rugi** (Omzet - HPP Estimasi - Beban Operasional).`,
      }
    }

    // 11. Panduan Penggunaan Fitur Web
    if (q.includes('cara') || q.includes('panduan') || q.includes('bagaimana') || q.includes('tutorial') || q.includes('ajarin')) {
      if (q.includes('kasir') || q.includes('pos') || q.includes('jual') || q.includes('bayar') || q.includes('transaksi')) {
        return {
          text: 'Cara Melayani Pembeli di Kasir POS:\n1. Klik kartu produk es krim yang dipilih pembeli (atau scan barcodenya jika ada scanner).\n2. Sesuaikan jumlah pesanan di panel keranjang belanja sebelah kanan.\n3. Pilih metode pembayaran: **Tunai** atau **QRIS**.\n4. Klik tombol hijau **Bayar** (atau tekan **Enter**) untuk menyelesaikan transaksi dan mencetak struk.',
        }
      }
      if (q.includes('stok') || q.includes('produk') || q.includes('barang')) {
        return {
          text: 'Cara Menambah atau Mengubah Stok:\n1. Buka tab **Katalog & Stok**.\n2. Untuk barang baru: klik **Tambah Produk** dan isi barcode, nama, serta harga.\n3. Untuk penyesuaian barang datang: klik tombol pensil/panah pada baris produk untuk menambah jumlah stok fisik.\n4. Anda juga bisa langsung meminta saya di sini, contoh: *"Tambah stok Matcha Cup 10"*.',
        }
      }
      if (q.includes('laporan') || q.includes('neraca') || q.includes('beban') || q.includes('keuangan')) {
        return {
          text: 'Cara Menggunakan Pembukuan & Laporan Keuangan:\n1. Buka menu **Laporan Keuangan** di bilah sisi.\n2. Sub-halaman **Laba Rugi** otomatis menghitung omzet penjualan dikurangi HPP dan beban toko.\n3. Sub-halaman **Posisi Keuangan (Neraca)** memantau kas di tangan dan persediaan barang.\n4. Jika ada belanja operasional toko (seperti beli kertas atau tinta), klik tombol **Catat Beban**.',
        }
      }
      return {
        text: 'Panduan Sistem Globaliti Creative Center:\n- **Kasir POS:** Pindai barcode dan proses pembayaran belanja es krim.\n- **Katalog & Stok:** Pendaftaran produk baru dan penyesuaian stok fisik.\n- **Laporan Keuangan:** Neraca dan Laba Rugi otomatis.\n- **Asisten AI:** Bantuan tanya jawab stok dan usulan perubahan data aman.\n\nSilakan tanyakan fitur yang ingin Anda ketahui!',
      }
    }

    // 12. Bantuan Umum yang Ramah & Tidak Kaku
    return {
      text: `Halo! Saya Asisten Toko Globaliti. Saya siap membantu Anda mengelola kasir dan stok.\n\nBeberapa hal yang bisa Anda sampaikan:\n- *"Berapa sisa stok Matcha Cup?"*\n- *"Aku baru aja restok dan sekarang nambah 50"*\n- *"Ada yang beli 2 Vanilla Cone tapi lupa diinput"*\n- *"Ada kiriman es krim Cokelat Stick 15"*\n- *"Produk apa saja yang stoknya menipis?"*\n- *"Berapa pendapatan kasir hari ini?"*`,
    }
  }

  // Urutan rantai model aktif Groq (diverifikasi lewat /v1/models dan uji parallel tool calling):
  // qwen/qwen3.8-27b di depan karena mendukung multiple parallel tool calls dalam satu giliran;
  // gpt-oss-120b/20b hanya memancarkan 1 tool call per giliran sehingga menjadi fallback.
  const GROQ_FALLBACK_CHAIN = [
    'qwen/qwen3.8-27b',
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
  ]

  // Definisi tool OpenAI-compatible untuk Groq: nama & kunci parameter snake_case, batas eksplisit, dan batas antar-tool.
  // `strict: true` sengaja dihilangkan agar kompatibel lintas model; seluruh batas divalidasi ulang di klien.
  const GROQ_TOOLS = [
    {
      type: 'function',
      function: {
        name: 'record_sale',
        description:
          'Proposes a confirmation card to log a completed customer sale and deduct sold stock. Nothing is saved until the cashier approves. Do NOT use for quantities exceeding current stock, restocks, damaged/lost goods, or physical opname (use adjust_stock), operating expenses (use record_expense), cancelling/returning receipts, or adding new products.',
        parameters: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              description: 'Non-empty list of sold products from <store_data>.',
              items: {
                type: 'object',
                properties: {
                  product_id: {
                    type: 'string',
                    description: 'Exact catalog product id from <store_data>, e.g. p1.',
                  },
                  quantity: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 10000,
                    description: 'Integer unit count sold (1 to 10000, <= current stock).',
                  },
                },
                required: ['product_id', 'quantity'],
                additionalProperties: false,
              },
            },
            payment: {
              type: 'string',
              enum: ['Tunai', 'QRIS'],
              description: 'Payment method: Tunai (cash) or QRIS (digital QR).',
            },
          },
          required: ['items', 'payment'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'adjust_stock',
        description:
          'Proposes a confirmation card to adjust one product stock up or down for restocks, damaged/melted goods, losses, or physical opname differences. Nothing is saved until the cashier approves. Do NOT use for customer sales (use record_sale), cash operating expenses (use record_expense), selling price edits (use update_price), cancelling/returning receipts, or adding new products.',
        parameters: {
          type: 'object',
          properties: {
            product_id: {
              type: 'string',
              description: 'Exact catalog product id from <store_data>, e.g. p1.',
            },
            delta: {
              type: 'integer',
              minimum: -100000,
              maximum: 100000,
              description: 'Non-zero integer stock delta: positive for restock, negative for damage/loss/shortage. Resulting stock must not drop below 0.',
            },
            reason: {
              type: 'string',
              description: 'Non-empty short Indonesian reason (max 120 chars).',
            },
          },
          required: ['product_id', 'delta', 'reason'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'record_expense',
        description:
          'Proposes a confirmation card to log a store operating expense (paper, ink, electricity, supplies). Nothing is saved until the cashier approves. Do NOT use for customer sales (use record_sale), ice cream stock changes (use adjust_stock), or deleting existing expenses.',
        parameters: {
          type: 'object',
          properties: {
            description: {
              type: 'string',
              description: 'Non-empty short Indonesian expense label (1 to 120 chars).',
            },
            amount: {
              type: 'integer',
              exclusiveMinimum: 0,
              maximum: MAX_AI_AMOUNT,
              description: 'Integer Rupiah amount (1 to 1000000000, no Rp prefix or separators).',
            },
          },
          required: ['description', 'amount'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'update_price',
        description:
          'Proposes a confirmation card to change an existing product selling price. Nothing is saved until the cashier approves. Do NOT use for stock adjustments (use adjust_stock), customer sales (use record_sale), or adding new products.',
        parameters: {
          type: 'object',
          properties: {
            product_id: {
              type: 'string',
              description: 'Exact catalog product id from <store_data>, e.g. p1.',
            },
            new_price: {
              type: 'integer',
              minimum: 0,
              maximum: MAX_AI_AMOUNT,
              description: 'Integer Rupiah selling price (0 to 1000000000, no Rp prefix or separators).',
            },
          },
          required: ['product_id', 'new_price'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'update_payment_hotkeys',
        description:
          'Proposes a confirmation card to change POS shortcuts for Tunai and QRIS. Both keys must be valid and distinct. Nothing is saved until the cashier approves. Do NOT use to record a sale or payment (use record_sale).',
        parameters: {
          type: 'object',
          properties: {
            tunai: {
              type: 'string',
              pattern: '^(F([1-9]|1[0-2])|[A-Za-z0-9])$',
              description: 'One alphanumeric key or F1-F12 for Tunai, distinct from qris.',
            },
            qris: {
              type: 'string',
              pattern: '^(F([1-9]|1[0-2])|[A-Za-z0-9])$',
              description: 'One alphanumeric key or F1-F12 for QRIS, distinct from tunai.',
            },
          },
          required: ['tunai', 'qris'],
          additionalProperties: false,
        },
      },
    },
  ]

  // Hanya dipakai saat model fallback tidak mendukung native tool calling.
  const TEXT_ACTION_FALLBACK_GUIDE = `
### Fallback Text Action Format
Use a fenced \`\`\`action JSON block ONLY when requesting a change; omit it for plain Q&A.
- record_sale: {"type":"record_sale","items":[{"product_id":"p1","quantity":2}],"payment":"Tunai"}
- adjust_stock: {"type":"adjust_stock","product_id":"p2","delta":4,"reason":"Stok masuk"}
- record_expense: {"type":"record_expense","description":"Beli kertas HVS","amount":50000}
- update_price: {"type":"update_price","product_id":"p1","new_price":9000}
- update_payment_hotkeys: {"type":"update_payment_hotkeys","tunai":"1","qris":"2"}`

  const callGroqChat = async (
    userText: string,
    history: AiMessage[],
    onStreamChunk?: (chunk: string) => void
  ): Promise<{ text: string; action?: AiAction; actions?: AiAction[] }> => {
    // Kunci Groq tidak pernah menyentuh browser. Browser hanya memanggil
    // proxy lokal yang menambahkan kunci dari file mesin ini.
    // Saat kunci API Groq belum diatur, Asisten AI tidak boleh berjalan sama sekali.
    if (!groqEnabled) {
      return { text: 'Kunci API Groq belum diatur. Atur di Pengaturan untuk mengaktifkan Asisten AI.' }
    }

    // Siapkan ringkasan operasional aktual dengan rumus yang sama seperti Laporan Laba Rugi
    const todayKey = localDateKey()
    const ratio = costRatio(profile)
    const summarizeFinance = (saleRows: Sale[], expRows: Expense[]) => {
      const revenue = saleRows.reduce((s, x) => s + x.total, 0)
      const cogs = saleRows.reduce(
        (s, x) => s + x.items.reduce((itemSum, it) => itemSum + estimateCost(it.price, ratio) * it.quantity, 0),
        0
      )
      const expenseTotal = expRows.reduce((s, x) => s + x.amount, 0)
      const grossProfit = revenue - cogs
      const netProfit = grossProfit - expenseTotal
      return { revenue, cogs, grossProfit, expenseTotal, netProfit }
    }
    const todaySales = sales.filter((s) => s.date === todayKey)
    const todayExpenses = expenses.filter((e) => e.date === todayKey)
    const todayStats = summarizeFinance(todaySales, todayExpenses)
    const allStats = summarizeFinance(sales, expenses)
    const numericSaleId = (id: string) => Number(String(id).replace(/\D/g, '')) || 0
    const sortedSales = [...sales].sort((a, b) => numericSaleId(b.id) - numericSaleId(a.id) || b.id.localeCompare(a.id))
    const lastSale = sortedSales[0]
    const sortedExpenses = [...expenses]
    const lastExpense = sortedExpenses[0]

    const summarizeTopSelling = (rows: Sale[]) => {
      const counts: Record<string, number> = {}
      rows.forEach((s) => {
        s.items.forEach((it) => {
          counts[it.productId] = (counts[it.productId] || 0) + it.quantity
        })
      })
      return Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([pid, qty]) => {
          const p = products.find((prod) => prod.id === pid)
          return `${p ? p.name : pid} (${qty})`
        })
        .join(', ')
    }
    const topSellingSummary = summarizeTopSelling(todaySales)
    const topSellingAllSummary = summarizeTopSelling(sales)

    // Sertakan panduan fitur hanya saat pertanyaan relevan agar hemat token & terhindar dari limit TPM Groq
    const needsManual = /(?:cara|panduan|bagaimana|tutorial|ajarin|fitur|menu|cetak|pdf|neraca|groq|pengaturan|tailscale|hotkey|barcode|opname|retur|batalkan|hapus|tambah produk)/i.test(userText)
    const needsBarcodes = /(?:barcode|kode|scan|ean)/i.test(userText)

    const shownSales = sortedSales.slice(0, 10)
    const recentSalesDetail = shownSales.map((s) => {
      const itemsStr = s.items.map((it) => {
        const p = products.find((prod) => prod.id === it.productId)
        return `${p ? p.name : it.productId} x${it.quantity} @${it.price}`
      }).join(', ')
      return `  - [${s.id}] ${s.date || 'tanpa-tgl'} ${s.time} | ${itemsStr} | Total ${s.total} (${s.payment})`
    }).join('\n')

    const shownExpenses = sortedExpenses.slice(0, 6)
    const recentExpenseDetail = shownExpenses.map((e) => {
      return `  - [${e.id}] ${e.date} | ${e.label || (e as any).description} | ${e.amount}`
    }).join('\n')

    const catalogLines = products.map((p) => {
      const bc = needsBarcodes ? ` | bc=${p.barcode}` : ''
      return `  - ${p.id} | ${p.name}${bc} | stok=${p.stock} | harga=${p.price} | aktif=${p.active ? 'ya' : 'tidak'}`
    }).join('\n')

    const manualSection = needsManual
      ? `\n### Feature Guide\n<manual_reference>\n${SYSTEM_MANUAL_MD.trim()}\n</manual_reference>\n`
      : ''

    const systemPrompt = `### Tool Approval
Tool calls create pending confirmation cards requiring cashier approval before anything is saved.

### Store Data Snapshot
<store_data>
- Unit Usaha: ${profile.unitName} (${profile.schoolName})
- Tanggal Lokal Hari Ini: ${todayKey} | Rasio HPP: ${profile.costRatioPercent}%
- Ringkasan Hari Ini (HANYA tanggal ${todayKey}):
  - Omzet Penjualan Hari Ini: ${formatRupiah(todayStats.revenue)} (${todaySales.length} nota) | HPP: ${formatRupiah(todayStats.cogs)} | Laba Kotor: ${formatRupiah(todayStats.grossProfit)} | Beban: ${formatRupiah(todayStats.expenseTotal)} (${todayExpenses.length}) | Laba Bersih: ${formatRupiah(todayStats.netProfit)}
  - Produk Terlaris Hari Ini: ${topSellingSummary || 'Belum ada penjualan hari ini'}
- Ringkasan Akumulasi Seluruh Periode (BUKAN hanya hari ini, sama dengan tab Laba Rugi):
  - Total Penjualan: ${formatRupiah(allStats.revenue)} (${sales.length} nota) | HPP: ${formatRupiah(allStats.cogs)} | Laba Kotor: ${formatRupiah(allStats.grossProfit)} | Beban: ${formatRupiah(allStats.expenseTotal)} (${expenses.length}) | Laba Bersih: ${formatRupiah(allStats.netProfit)}
  - Produk Terlaris Seluruh Periode: ${topSellingAllSummary || 'Belum ada penjualan'}
- Nota Terbaru (menampilkan ${shownSales.length} dari ${sales.length} nota):
${recentSalesDetail || '  (Belum ada transaksi)'}
- Beban Terbaru (menampilkan ${shownExpenses.length} dari ${expenses.length} catatan):
${recentExpenseDetail || '  (Belum ada beban)'}
- Transaksi Terakhir: ${lastSale ? `${lastSale.id} (${lastSale.date || 'tanpa-tgl'} ${lastSale.time}, ${formatRupiah(lastSale.total)}, ${lastSale.payment})` : 'Belum ada'}
- Beban Terakhir: ${lastExpense ? `${lastExpense.id} (${lastExpense.date}) ${lastExpense.label || (lastExpense as any).description}: ${formatRupiah(lastExpense.amount)}` : 'Belum ada'}
- Katalog Produk (id | nama | stok | harga | aktif):
${catalogLines}
- Hotkey: Tunai=${paymentHotkeys?.tunai || '1'}, QRIS=${paymentHotkeys?.qris || '2'}
</store_data>
${manualSection}
### Response Rules
- Reply in polite, concise Indonesian grounded strictly in <store_data>${needsManual ? ' and <manual_reference>' : ''}.
- Format every reply in supported GitHub-Flavored Markdown: \`**bold**\`, \`*italic*\`, inline code, headings (\`#\` to \`####\`), bullet/numbered lists, GFM tables (with a \`| --- |\` separator row for 3+ structured rows), blockquotes (\`>\`), and \`---\`. Do NOT output raw HTML tags (such as \`<br>\` or \`<table>\`) or fenced code blocks (\`\\\`\\\`\\\`\`) for prose or data.
- Do NOT use the em-dash character (U+2014); use "-", commas, or periods instead.
- Do NOT mix periods: for "hari ini", use ONLY Ringkasan Hari Ini (${todayKey}); for "keseluruhan"/"semua", use Ringkasan Akumulasi Seluruh Periode.
- Do NOT compute profit as omzet minus beban alone; quote the precomputed HPP and Laba Bersih from <store_data>.
- Do NOT claim older notes/expenses beyond the truncated list do not exist; note the displayed count if asked about missing history.
- Do NOT say a write is already saved; every tool call creates a pending confirmation card awaiting cashier approval.
- Do NOT call tools for: read-only Q&A, greetings, ambiguous requests missing product/quantity, invalid values (over-stock sale/damage, duplicate hotkeys), adding a new product (guide to Katalog & Stok -> Tambah Produk), cancelling/returning a receipt (guide to Kasir POS -> Nota -> Batalkan), deleting an expense (guide to Laporan Keuangan -> Beban Operasional -> Hapus), or toggling product active status (guide to Katalog & Stok).
- For valid requested changes, call every matching tool directly in the same turn (including multiple tools for compound requests) using exact product_id values from <store_data>.

### Final Check
Format in supported GFM Markdown (no raw HTML or fenced code blocks), no em-dashes (U+2014), keep "Hari Ini" separate from "Akumulasi Seluruh Periode", include HPP in profit/loss, emit ALL matching tools for compound requests, and treat every tool call as pending approval.`

    // Anggaran jendela konteks percakapan: batasi jumlah giliran dan total karakter agar hemat TPM Groq.
    // Penting: pesan asisten yang memiliki tindakan diputar ulang sebagai assistant(tool_calls) + tool
    // agar model tidak meniru teks polos "telah menyiapkan kartu..." tanpa benar-benar memanggil tool.
    const toOpenAiToolCall = (act: AiAction, idx: number): { id: string; type: 'function'; function: { name: string; arguments: string } } | null => {
      const id = act.id || `hist-tc-${idx}`
      if (act.action === 'record_sale' && Array.isArray(act.params?.items)) {
        return {
          id,
          type: 'function',
          function: {
            name: 'record_sale',
            arguments: JSON.stringify({
              items: act.params.items.map((it: any) => ({
                product_id: String(it.productId ?? it.product_id ?? ''),
                quantity: Number(it.quantity),
              })),
              payment: act.params.payment === 'QRIS' ? 'QRIS' : 'Tunai',
            }),
          },
        }
      }
      if (act.action === 'adjust_stock') {
        return {
          id,
          type: 'function',
          function: {
            name: 'adjust_stock',
            arguments: JSON.stringify({
              product_id: String(act.params?.productId ?? act.params?.product_id ?? ''),
              delta: Number(act.params?.delta),
              reason: String(act.params?.reason ?? ''),
            }),
          },
        }
      }
      if (act.action === 'record_expense') {
        return {
          id,
          type: 'function',
          function: {
            name: 'record_expense',
            arguments: JSON.stringify({
              description: String(act.params?.description ?? ''),
              amount: Number(act.params?.amount),
            }),
          },
        }
      }
      if (act.action === 'update_price') {
        return {
          id,
          type: 'function',
          function: {
            name: 'update_price',
            arguments: JSON.stringify({
              product_id: String(act.params?.productId ?? act.params?.product_id ?? ''),
              new_price: Number(act.params?.newPrice ?? act.params?.new_price),
            }),
          },
        }
      }
      if (act.action === 'update_payment_hotkeys') {
        return {
          id,
          type: 'function',
          function: {
            name: 'update_payment_hotkeys',
            arguments: JSON.stringify({
              tunai: String(act.params?.tunai ?? ''),
              qris: String(act.params?.qris ?? ''),
            }),
          },
        }
      }
      return null
    }

    const priorHistory = history.slice(0, -1).slice(-MAX_HISTORY_MESSAGES)
    const conversationMessages: Array<Record<string, unknown>> = []
    let historyChars = 0
    for (let i = priorHistory.length - 1; i >= 0; i -= 1) {
      const m = priorHistory[i]
      const msgActions = m.role === 'assistant'
        ? (m.actions && m.actions.length > 0 ? m.actions : (m.action ? [m.action] : []))
        : []
      if (msgActions.length > 0) {
        const mapped = msgActions
          .map((act, idx) => ({ act, tc: toOpenAiToolCall(act, i * 10 + idx) }))
          .filter((entry): entry is { act: AiAction; tc: { id: string; type: 'function'; function: { name: string; arguments: string } } } => entry.tc !== null)
        if (mapped.length > 0) {
          const turnMessages: Array<Record<string, unknown>> = [
            { role: 'assistant', content: null, tool_calls: mapped.map((e) => e.tc) },
            ...mapped.map(({ act, tc }) => ({
              role: 'tool',
              tool_call_id: tc.id,
              content: JSON.stringify({ status: act.status }),
            })),
          ]
          const turnChars = mapped.reduce((sum, { tc }) => sum + tc.function.arguments.length + 24, 0)
          if (historyChars + turnChars > MAX_HISTORY_TOTAL_CHARS) break
          historyChars += turnChars
          conversationMessages.unshift(...turnMessages)
          continue
        }
      }
      const rawText = m.text.trim()
      if (!rawText) continue
      const content = rawText.length > MAX_HISTORY_ITEM_CHARS
        ? `${rawText.slice(0, MAX_HISTORY_ITEM_CHARS - 3)}...`
        : rawText
      if (historyChars + content.length > MAX_HISTORY_TOTAL_CHARS) break
      historyChars += content.length
      conversationMessages.unshift({
        role: m.role === 'user' ? 'user' : 'assistant',
        content,
      })
    }

    let lastError = ''

    // Loop fallback chain secara berurutan dari yang paling pintar ke yang paling dasar
    for (const modelName of GROQ_FALLBACK_CHAIN) {
      try {
        let requestPayload: any = {
          model: modelName,
          messages: [
            { role: 'system', content: systemPrompt },
            ...conversationMessages,
            { role: 'user', content: userText },
          ],
          tools: GROQ_TOOLS,
          tool_choice: 'auto',
          parallel_tool_calls: true,
          stream: true,
          max_tokens: MAX_AI_COMPLETION_TOKENS,
          temperature: 0.15,
        }

        let response = await fetch('/api/groq/chat', {
          method: 'POST',
          headers: apiHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(requestPayload),
        })

        // Jika model tidak mendukung custom tool-calling, coba ulang tanpa tools parameter
        // dan tambahkan panduan blok ```action hanya untuk panggilan fallback tersebut.
        if (!response.ok) {
          const errBody = await response.json().catch(() => null)
          const isToolUnsupported =
            errBody?.error?.message?.includes('tool calling') || errBody?.error?.param === 'tool calling'

          if (isToolUnsupported) {
            delete requestPayload.tools
            delete requestPayload.tool_choice
            requestPayload.messages = [
              { role: 'system', content: `${systemPrompt}\n${TEXT_ACTION_FALLBACK_GUIDE}` },
              ...conversationMessages,
              { role: 'user', content: userText },
            ]
            response = await fetch('/api/groq/chat', {
              method: 'POST',
              headers: apiHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(requestPayload),
            })
            if (!response.ok) {
              const retryErrBody = await response.json().catch(() => null)
              const msg = retryErrBody?.error?.message || `HTTP ${response.status}`
              lastError = `${modelName}: ${msg}`
              continue
            }
          } else {
            const msg = errBody?.error?.message || `HTTP ${response.status}`
            lastError = `${modelName}: ${msg}`
            continue
          }
        }

        let answer = ''
        const nativeToolCallsByIndex: Record<number, { id: string; name: string; arguments: string }> = {}

        if (response.body) {
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          let isSSE: boolean | null = null

          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            const chunk = decoder.decode(value, { stream: true })
            buffer += chunk

            if (isSSE === null) {
              const trimmed = buffer.trimStart()
              if (trimmed.startsWith('data:') || trimmed.startsWith(':')) {
                isSSE = true
              } else if (trimmed.startsWith('{')) {
                isSSE = false
              }
            }

            if (isSSE) {
              const lines = buffer.split('\n')
              buffer = lines.pop() || ''
              for (const line of lines) {
                const t = line.trim()
                if (!t.startsWith('data:')) continue
                const payload = t.replace(/^data:\s*/, '')
                if (payload === '[DONE]') continue
                try {
                  const json = JSON.parse(payload)
                  const delta = json.choices?.[0]?.delta

                  if (delta?.content) {
                    answer += delta.content
                    if (onStreamChunk) {
                      const liveClean = answer
                        .replace(/```(?:action|json)?\s*\{[\s\S]*?(?:```|`|$)/gi, '')
                        .replace(/```(?:action|json)?[\s\S]*?(?:```|`|$)/gi, '')
                        .trim()
                      onStreamChunk(liveClean)
                    }
                  }

                  // Tangkap delta stream tool_calls resmi dari Groq
                  if (delta?.tool_calls && Array.isArray(delta.tool_calls)) {
                    for (const tc of delta.tool_calls) {
                      const idx = tc.index ?? 0
                      if (!nativeToolCallsByIndex[idx]) {
                        nativeToolCallsByIndex[idx] = {
                          id: tc.id || `tc-${Date.now()}-${idx}`,
                          name: '',
                          arguments: '',
                        }
                      }
                      if (tc.id) nativeToolCallsByIndex[idx].id = tc.id
                      if (tc.function?.name) nativeToolCallsByIndex[idx].name += tc.function.name
                      if (tc.function?.arguments) nativeToolCallsByIndex[idx].arguments += tc.function.arguments
                    }
                  }
                } catch {
                  // ignore partial json chunk
                }
              }
            }
          }

          if (!isSSE && buffer.trim()) {
            try {
              const json = JSON.parse(buffer.trim())
              const choiceMsg = json.choices?.[0]?.message
              answer = choiceMsg?.content || ''
              if (choiceMsg?.tool_calls && Array.isArray(choiceMsg.tool_calls)) {
                choiceMsg.tool_calls.forEach((tc: any, i: number) => {
                  nativeToolCallsByIndex[i] = {
                    id: tc.id || `tc-${Date.now()}-${i}`,
                    name: tc.function?.name || '',
                    arguments: tc.function?.arguments || '',
                  }
                })
              }
            } catch {
              // ignore
            }
          }
        }

        const actionBlocks: AiAction[] = []

        // 1. Eksekusi Native Tool Calls dari Groq (tervalidasi ketat sebelum ditampilkan sebagai kartu)
        const parseValidatedAction = (name: string, parsed: Record<string, any>, fallbackId: string): AiAction | null => {
          if (!parsed || typeof parsed !== 'object') return null
          if (name === 'record_sale') {
            let rawItems: any[] = []
            if (Array.isArray(parsed.items) && parsed.items.length > 0) {
              rawItems = parsed.items
            } else if ((parsed.product_id || parsed.productId) && parsed.quantity != null) {
              rawItems = [{ product_id: parsed.product_id ?? parsed.productId, quantity: parsed.quantity }]
            }
            const saleItems: Array<{ productId: string; quantity: number; price: number }> = []
            const qtyByProduct = new Map<string, number>()
            for (const it of rawItems) {
              const pid = String(it?.product_id ?? it?.productId ?? '')
              const qty = Number(it?.quantity)
              const prod = products.find((p) => p.id === pid)
              if (!prod || !Number.isInteger(qty) || qty < 1 || qty > 10000) return null
              const nextQty = (qtyByProduct.get(prod.id) ?? 0) + qty
              if (nextQty > prod.stock) return null
              qtyByProduct.set(prod.id, nextQty)
              saleItems.push({ productId: prod.id, quantity: qty, price: prod.price })
            }
            if (saleItems.length === 0) return null
            if (parsed.payment !== 'Tunai' && parsed.payment !== 'QRIS') return null
            const total = saleItems.reduce((s, it) => s + it.price * it.quantity, 0)
            const payment: 'Tunai' | 'QRIS' = parsed.payment
            return {
              id: fallbackId,
              action: 'record_sale',
              description:
                typeof parsed.description === 'string' && parsed.description.trim()
                  ? parsed.description.trim().slice(0, 140)
                  : `Catat transaksi penjualan ${saleItems.length} produk (${formatRupiah(total)}) via ${payment}`,
              params: { items: saleItems, payment },
              status: 'pending',
            }
          }
          if (name === 'adjust_stock') {
            const pid = String(parsed.product_id ?? parsed.productId ?? '')
            const delta = Number(parsed.delta)
            const prod = products.find((p) => p.id === pid)
            const reason = String(parsed.reason ?? parsed.description ?? '').trim().slice(0, 120)
            if (!prod || !reason || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000 || prod.stock + delta < 0) return null
            return {
              id: fallbackId,
              action: 'adjust_stock',
              description: `${delta > 0 ? 'Tambah' : 'Kurangi'} stok ${prod.name} sebanyak ${Math.abs(delta)} (${reason})`,
              params: { productId: prod.id, delta, reason },
              status: 'pending',
            }
          }
          if (name === 'record_expense') {
            const amount = Number(parsed.amount)
            const desc = String(parsed.description ?? '').trim().slice(0, 120)
            if (!desc || !Number.isInteger(amount) || amount <= 0 || amount > MAX_AI_AMOUNT) return null
            return {
              id: fallbackId,
              action: 'record_expense',
              description: `Catat beban ${desc} senilai ${formatRupiah(amount)}`,
              params: { description: desc, amount },
              status: 'pending',
            }
          }
          if (name === 'update_price') {
            const pid = String(parsed.product_id ?? parsed.productId ?? '')
            const newPrice = Number(parsed.new_price ?? parsed.newPrice)
            const prod = products.find((p) => p.id === pid)
            if (!prod || !Number.isInteger(newPrice) || newPrice < 0 || newPrice > MAX_AI_AMOUNT) return null
            return {
              id: fallbackId,
              action: 'update_price',
              description: `Ubah harga jual ${prod.name} menjadi ${formatRupiah(newPrice)}`,
              params: { productId: prod.id, newPrice },
              status: 'pending',
            }
          }
          if (name === 'update_payment_hotkeys') {
            const tunai = String(parsed.tunai ?? '').trim().toUpperCase()
            const qris = String(parsed.qris ?? '').trim().toUpperCase()
            if (!AI_HOTKEY_PATTERN.test(tunai) || !AI_HOTKEY_PATTERN.test(qris) || tunai === qris) return null
            return {
              id: fallbackId,
              action: 'update_payment_hotkeys',
              description: `Ubah hotkey pembayaran: Tunai [${tunai}], QRIS [${qris}]`,
              params: { tunai, qris },
              status: 'pending',
            }
          }
          return null
        }

        let rejectedNativeToolCount = 0
        const nativeIndexes = Object.keys(nativeToolCallsByIndex).sort((a, b) => Number(a) - Number(b))
        if (nativeIndexes.length > 0) {
          for (const k of nativeIndexes) {
            const tc = nativeToolCallsByIndex[Number(k)]
            try {
              const parsed = JSON.parse(tc.arguments.trim())
              const act = parseValidatedAction(tc.name, parsed, tc.id || `act-${Date.now()}-${actionBlocks.length}`)
              if (act) actionBlocks.push(act)
              else rejectedNativeToolCount += 1
            } catch {
              rejectedNativeToolCount += 1
            }
          }
        }

        // 2. Ekstrak Action Card hanya dari blok ```action (fallback jika model tidak mendukung native tool calling)
        if (actionBlocks.length === 0 && rejectedNativeToolCount === 0) {
          const blockRegex = /```action\s*(\{[\s\S]*?\})\s*(?:```|`|$)/gi
          let matchResult
          while ((matchResult = blockRegex.exec(answer)) !== null) {
            try {
              const parsed = JSON.parse(matchResult[1].trim())
              const act = parseValidatedAction(String(parsed?.type || ''), parsed, `act-${Date.now()}-${actionBlocks.length}`)
              if (act) actionBlocks.push(act)
            } catch {
              // Abaikan JSON parse error
            }
          }
        }

        // Bersihkan seluruh blok action / json / code blocks dari chat bubble agar tidak terekspos
        let cleanText = answer
          .replace(/```action\s*\{[\s\S]*?\}\s*(?:```|`|$)/gi, '')
          .replace(/```(?:action|json)?[\s\S]*?(?:```|`|$)/gi, '')
          .trim()

        if (!cleanText && actionBlocks.length === 0 && rejectedNativeToolCount > 0) {
          cleanText = 'Usulan perubahan tidak dapat diproses karena parameter tidak valid, produk tidak ditemukan, atau jumlah melebihi stok yang tersedia. Silakan periksa kembali nilai yang diminta.'
        }

        // Pengaman anti-halusinasi: jika model mengklaim telah menyiapkan kartu konfirmasi
        // tanpa benar-benar memanggil tool, ulangi sekali dengan tool_choice: 'required'.
        const claimsPreparedCard = /(?:telah|sudah)\s+menyiapkan\s+(?:dua\s+|beberapa\s+)?(?:kartu|pencatatan|penyesuaian|perubahan)/i.test(cleanText)
        if (actionBlocks.length === 0 && rejectedNativeToolCount === 0 && claimsPreparedCard && requestPayload.tools) {
          try {
            const retryPayload = {
              ...requestPayload,
              stream: false,
              tool_choice: 'required',
            }
            const retryRes = await fetch('/api/groq/chat', {
              method: 'POST',
              headers: apiHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(retryPayload),
            })
            if (retryRes.ok) {
              const retryJson = await retryRes.json().catch(() => null)
              const retryCalls = retryJson?.choices?.[0]?.message?.tool_calls || []
              for (let ri = 0; ri < retryCalls.length; ri += 1) {
                const tc = retryCalls[ri]
                try {
                  const parsed = JSON.parse(String(tc?.function?.arguments || '{}').trim())
                  const act = parseValidatedAction(String(tc?.function?.name || ''), parsed, tc?.id || `act-retry-${Date.now()}-${ri}`)
                  if (act) actionBlocks.push(act)
                } catch {
                  rejectedNativeToolCount += 1
                }
              }
            }
          } catch {
            // fallback ke pesan jujur di bawah
          }
          if (actionBlocks.length === 0) {
            cleanText = rejectedNativeToolCount > 0
              ? 'Usulan perubahan tidak dapat diproses karena parameter tidak valid atau jumlah melebihi stok yang tersedia.'
              : 'Maaf, sistem tidak menghasilkan kartu konfirmasi untuk permintaan tersebut. Silakan ulangi permintaan dengan lebih singkat.'
          }
        }

        // Jika model hanya mengeluarkan tool calls tanpa teks (misal gpt-oss-120b), siapkan teks pengantar kasir ramah
        if (!cleanText && actionBlocks.length > 0) {
          if (actionBlocks.some((a) => a.action === 'record_sale')) {
            cleanText = `Baik, saya telah menyiapkan pencatatan transaksi penjualan kasir untuk Anda. Silakan periksa rincian di bawah:`
          } else if (actionBlocks.some((a) => a.action === 'adjust_stock')) {
            cleanText = `Baik, saya telah menyiapkan kartu penyesuaian stok produk toko. Silakan periksa dan konfirmasi di bawah:`
          } else if (actionBlocks.some((a) => a.action === 'record_expense')) {
            cleanText = `Baik, saya telah menyiapkan pencatatan beban operasional toko ke laporan keuangan. Silakan periksa di bawah:`
          } else {
            cleanText = `Saya telah menyiapkan ${actionBlocks.length} tindakan sistem untuk Anda. Silakan periksa kartu di bawah:`
          }
        }

        if (!cleanText && actionBlocks.length === 0) {
          continue
        }

        setEngineError(null)
        return {
          text: cleanText,
          action: actionBlocks[0],
          actions: actionBlocks,
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Kesalahan jaringan'
        continue
      }
    }

    // Jika seluruh model pada fallback chain gagal, fallback ke engine lokal dan berikan peringatan
    setEngineError(`Layanan AI tidak merespons (${lastError}). Menggunakan mode lokal sementara.`)
    return processQuery(userText, history)
  }

  const handleSend = async (overrideText?: string) => {
    if (!groqEnabled) return
    const raw = typeof overrideText === 'string' ? overrideText : input
    if (!raw.trim() || loading) return

    const userText = raw.trim()
    const now = new Date()
    const timeStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })

    const userMsg: AiMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      text: userText,
      time: timeStr,
    }

    const assistantId = `msg-${Date.now() + 1}`
    const placeholderAssistantMsg: AiMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      time: timeStr,
      streaming: true,
    }

    onUpdateMessages((prev) => [...prev, userMsg, placeholderAssistantMsg])
    onCommitMessages?.([userMsg])
    setInput('')
    setLoading(true)

    const onStreamChunk = (partialText: string) => {
      onUpdateMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, text: partialText } : m))
      )
    }

    // Teruskan riwayat pesan (termasuk userMsg yang baru dikirim) ke Groq
    const currentHistory = [...messages, userMsg]
    const response = await callGroqChat(userText, currentHistory, onStreamChunk)

    const finalAssistantMsg: AiMessage = {
      ...placeholderAssistantMsg,
      text: response.text,
      action: response.action,
      actions: response.actions,
      streaming: false,
    }
    onUpdateMessages((prev) =>
      prev.map((m) => (m.id === assistantId ? finalAssistantMsg : m))
    )
    onCommitMessages?.([userMsg, finalAssistantMsg])
    setLoading(false)
  }

  const handleCopyMessage = async (msgId: string, text: string) => {
    let copied = false
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text)
        copied = true
      } catch {
        copied = false
      }
    }
    if (!copied) {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.setAttribute('readonly', '')
      textarea.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
      document.body.appendChild(textarea)
      textarea.select()
      try {
        copied = document.execCommand('copy')
      } catch {
        copied = false
      }
      textarea.remove()
    }
    if (!copied) return
    setCopiedId(msgId)
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    copyTimerRef.current = window.setTimeout(() => setCopiedId((cur) => (cur === msgId ? null : cur)), 1600)
  }

  const startEditMessage = (msg: AiMessage) => {
    if (!groqEnabled || loading) return
    setEditingId(msg.id)
    setEditDraft(msg.text)
  }

  const cancelEditMessage = () => {
    setEditingId(null)
    setEditDraft('')
  }

  const submitEditMessage = async (msgId: string) => {
    if (!groqEnabled) {
      cancelEditMessage()
      return
    }
    const trimmed = editDraft.trim()
    if (!trimmed || loading) return
    const targetIdx = messages.findIndex((m) => m.id === msgId)
    if (targetIdx === -1) {
      cancelEditMessage()
      return
    }
    const timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    const prefix = messages.slice(0, targetIdx)
    const editedUserMsg: AiMessage = {
      ...messages[targetIdx],
      text: trimmed,
      time: timeStr,
    }
    const assistantId = `msg-${Date.now() + 1}`
    const placeholderAssistantMsg: AiMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      time: timeStr,
      streaming: true,
    }
    const nextHistory = [...prefix, editedUserMsg]
    cancelEditMessage()
    onUpdateMessages([...nextHistory, placeholderAssistantMsg])
    setLoading(true)

    const onStreamChunk = (partialText: string) => {
      onUpdateMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, text: partialText } : m))
      )
    }

    const response = await callGroqChat(trimmed, nextHistory, onStreamChunk)
    const finalAssistantMsg: AiMessage = {
      ...placeholderAssistantMsg,
      text: response.text,
      action: response.action,
      actions: response.actions,
      streaming: false,
    }
    const finalThread = [...nextHistory, finalAssistantMsg]
    onUpdateMessages(finalThread)
    onReplaceMessages?.(finalThread)
    setLoading(false)
  }

  const commitActionStatus = (msgId: string, actionIds: string[], status: 'applied' | 'rejected') => {
    const idSet = new Set(actionIds)
    const target = messages.find((msg) => msg.id === msgId)
    const updated = target
      ? {
          ...target,
          action: target.action && idSet.has(target.action.id) ? { ...target.action, status } : target.action,
          actions: target.actions
            ? target.actions.map((act) => (idSet.has(act.id) ? { ...act, status } : act))
            : undefined,
        }
      : null
    onUpdateMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== msgId) return msg
        return {
          ...msg,
          action: msg.action && idSet.has(msg.action.id) ? { ...msg.action, status } : msg.action,
          actions: msg.actions
            ? msg.actions.map((act) => (idSet.has(act.id) ? { ...act, status } : act))
            : undefined,
        }
      })
    )
    if (updated) onCommitMessages?.([updated])
  }

  const runActionCallback = (action: AiAction): boolean => {
    let applied: boolean | void = false
    if (action.action === 'adjust_stock' && onAdjustStock) {
      applied = onAdjustStock(action.params.productId, action.params.delta, action.params.reason)
    } else if (action.action === 'record_sale' && onRecordSale && action.params.items) {
      applied = onRecordSale(action.params.items, action.params.payment || 'Tunai')
    } else if (action.action === 'record_expense' && onRecordExpense) {
      applied = onRecordExpense(action.params.description, action.params.amount)
    } else if (action.action === 'update_price' && onUpdatePrice) {
      applied = onUpdatePrice(action.params.productId, action.params.newPrice)
    } else if (action.action === 'add_product' && onAddProduct && action.params.product) {
      applied = onAddProduct(action.params.product)
    } else if (action.action === 'update_payment_hotkeys' && onUpdatePaymentHotkeys) {
      applied = onUpdatePaymentHotkeys({ tunai: action.params.tunai, qris: action.params.qris })
    }
    return applied !== false
  }

  const handleApplyAction = (msgId: string, action: AiAction) => {
    if (!groqEnabled) return
    if (!runActionCallback(action)) return
    commitActionStatus(msgId, [action.id], 'applied')
  }

  const handleApplyAllActions = (msgId: string, actions: AiAction[]) => {
    if (!groqEnabled) return
    const appliedIds: string[] = []
    for (const action of actions) {
      if (action.status !== 'pending') continue
      if (runActionCallback(action)) appliedIds.push(action.id)
    }
    if (appliedIds.length > 0) commitActionStatus(msgId, appliedIds, 'applied')
  }

  const handleRejectAction = (msgId: string, actionId?: string) => {
    const target = messages.find((msg) => msg.id === msgId)
    if (!target) return
    const ids = actionId
      ? [actionId]
      : [
          ...(target.action ? [target.action.id] : []),
          ...(target.actions ? target.actions.map((a) => a.id) : []),
        ]
    if (ids.length > 0) commitActionStatus(msgId, ids, 'rejected')
  }

  const showQuickPrompts = variant === 'page' && groqEnabled && !loading && messages.length <= 1

  const renderActionDetails = (action: AiAction) => {
    if (action.action === 'record_sale' && Array.isArray(action.params.items) && action.params.items.length > 0) {
      const items: Array<{ productId: string; quantity: number; price: number }> = action.params.items
      const total = items.reduce((sum, it) => sum + Number(it.price) * Number(it.quantity), 0)
      return (
        <dl className="proposal-ledger">
          {items.map((it, itemIdx) => {
            const p = products.find((prod) => prod.id === it.productId)
            return (
              <div key={itemIdx} className="proposal-ledger-row">
                <dt>
                  <span className="proposal-item-name">{p ? p.name : it.productId}</span>
                  <span className="proposal-item-qty">× {it.quantity}</span>
                </dt>
                <dd className="num">{formatRupiah(it.price * it.quantity)}</dd>
              </div>
            )
          })}
          <div className="proposal-ledger-row">
            <dt>Metode pembayaran</dt>
            <dd>{action.params.payment}</dd>
          </div>
          {items.length > 1 && (
            <div className="proposal-ledger-row is-total">
              <dt>Total</dt>
              <dd className="num">{formatRupiah(total)}</dd>
            </div>
          )}
        </dl>
      )
    }

    if (action.action === 'adjust_stock') {
      const delta = Number(action.params.delta)
      const p = products.find((prod) => prod.id === action.params.productId)
      return (
        <dl className="proposal-ledger">
          {p && (
            <div className="proposal-ledger-row">
              <dt>Produk</dt>
              <dd>{p.name}</dd>
            </div>
          )}
          <div className="proposal-ledger-row">
            <dt>Perubahan</dt>
            <dd className={`num ${delta > 0 ? 'is-positive' : 'is-negative'}`}>
              {delta > 0 ? `+${delta}` : delta} unit
            </dd>
          </div>
          {p && action.status === 'pending' && (
            <div className="proposal-ledger-row">
              <dt>Stok sesudah</dt>
              <dd className="num">{p.stock} → {Math.max(0, p.stock + delta)} unit</dd>
            </div>
          )}
          {action.params.reason && (
            <div className="proposal-ledger-row">
              <dt>Alasan</dt>
              <dd>{action.params.reason}</dd>
            </div>
          )}
        </dl>
      )
    }

    if (action.action === 'record_expense') {
      return (
        <dl className="proposal-ledger">
          {action.params.description && (
            <div className="proposal-ledger-row">
              <dt>Keterangan</dt>
              <dd>{action.params.description}</dd>
            </div>
          )}
          <div className="proposal-ledger-row is-total">
            <dt>Nominal</dt>
            <dd className="num">{formatRupiah(action.params.amount)}</dd>
          </div>
        </dl>
      )
    }

    if (action.action === 'update_price') {
      const p = products.find((prod) => prod.id === action.params.productId)
      return (
        <dl className="proposal-ledger">
          {p && (
            <div className="proposal-ledger-row">
              <dt>Produk</dt>
              <dd>{p.name}</dd>
            </div>
          )}
          {p && (
            <div className="proposal-ledger-row">
              <dt>Harga sebelumnya</dt>
              <dd className="num">{formatRupiah(p.price)}</dd>
            </div>
          )}
          <div className="proposal-ledger-row is-total">
            <dt>Harga baru</dt>
            <dd className="num">{formatRupiah(action.params.newPrice)}</dd>
          </div>
        </dl>
      )
    }

    if (action.action === 'update_payment_hotkeys') {
      return (
        <dl className="proposal-ledger">
          <div className="proposal-ledger-row">
            <dt>Tunai</dt>
            <dd><kbd className="proposal-kbd">{action.params.tunai}</kbd></dd>
          </div>
          <div className="proposal-ledger-row">
            <dt>QRIS</dt>
            <dd><kbd className="proposal-kbd">{action.params.qris}</kbd></dd>
          </div>
        </dl>
      )
    }

    return null
  }

  if (variant === 'page' && !groqEnabled) {
    return (
      <section className="ai-page ai-page-full">
        <div id="ai-groq-disabled-notice" className="ai-unconfigured-state" role="status">
          <div className="ai-unconfigured-icon" aria-hidden="true">
            <Key size={28} weight="duotone" />
          </div>
          <div className="ai-unconfigured-copy">
            <h2>Asisten AI Belum Aktif</h2>
            <p>Masukkan kunci API Groq di Pengaturan untuk mulai bertanya tentang stok, penjualan, dan laporan toko.</p>
          </div>
          {onOpenSettings && (
            <button type="button" className="primary-action ai-unconfigured-action" onClick={onOpenSettings}>
              Buka Pengaturan
            </button>
          )}
        </div>
      </section>
    )
  }

  return (
    <section className={`ai-page ${variant === 'floating' ? 'ai-floating' : 'ai-page-full'}`}>
      {variant === 'page' && groqEnabled && engineError && (
        <div className="ai-engine-banner" role="status" title={engineError}>
          <Warning size={14} weight="bold" aria-hidden="true" />
          <span>Mode lokal sementara (layanan AI tidak merespons)</span>
        </div>
      )}

      <div className="ai-chat-card">
        <div className="ai-messages-list" ref={listRef} role="log" aria-label="Percakapan asisten" aria-live="polite">
          <div className="ai-messages-inner">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`ai-message-bubble ${
                  msg.role === 'user' ? 'user-side' : 'assistant-side'
                }${editingId === msg.id ? ' is-editing' : ''}`}
              >
                {msg.role === 'assistant' && (
                  <div className="ai-avatar" aria-hidden="true">
                    <Sparkle size={14} weight="fill" />
                  </div>
                )}
                <div className="ai-bubble-content">
                  {msg.role === 'assistant' && (
                    <div className="ai-bubble-header">
                      <strong>Asisten Globaliti</strong>
                      <small>{msg.time}</small>
                    </div>
                  )}

                  {msg.role === 'user' && editingId === msg.id ? (
                    <div className="ai-edit-box">
                      <textarea
                        ref={editInputRef}
                        aria-label="Edit pesan"
                        rows={2}
                        maxLength={MAX_USER_INPUT_CHARS}
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation()
                            cancelEditMessage()
                          } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault()
                            void submitEditMessage(msg.id)
                          }
                        }}
                      />
                      <div className="ai-edit-actions">
                        <button type="button" className="proposal-btn-dismiss" onClick={cancelEditMessage}>
                          Batal
                        </button>
                        <button
                          type="button"
                          className="proposal-btn-apply"
                          disabled={!editDraft.trim() || loading}
                          onClick={() => void submitEditMessage(msg.id)}
                        >
                          Kirim Ulang
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="ai-bubble-text">
                        {msg.role === 'assistant' ? (
                          <>
                            {msg.text ? (
                              <MarkdownContent content={msg.text} />
                            ) : msg.streaming ? (
                              <span className="ai-thinking">
                                <span className="ai-typing-dots" aria-hidden="true"><i /><i /><i /></span>
                                <span>Mengetik jawaban...</span>
                              </span>
                            ) : null}
                            {msg.streaming && msg.text && <span className="streaming-cursor" aria-hidden="true" />}
                          </>
                        ) : (
                          msg.text
                        )}
                      </div>

                      {msg.role === 'user' && (
                        <div className="ai-user-meta">
                          <div className="ai-user-actions" role="group" aria-label="Aksi pesan">
                            <button
                              type="button"
                              className={`ai-msg-action-btn${copiedId === msg.id ? ' is-copied' : ''}`}
                              aria-label={copiedId === msg.id ? 'Pesan disalin' : 'Salin pesan'}
                              title={copiedId === msg.id ? 'Disalin' : 'Salin pesan'}
                              onClick={() => void handleCopyMessage(msg.id, msg.text)}
                            >
                              {copiedId === msg.id ? <Check size={13} weight="bold" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                            </button>
                            <button
                              type="button"
                              className="ai-msg-action-btn"
                              aria-label="Edit pesan"
                              title="Edit pesan"
                              disabled={!groqEnabled || loading}
                              onClick={() => startEditMessage(msg)}
                            >
                              <PencilSimple size={13} aria-hidden="true" />
                            </button>
                          </div>
                          <small className="ai-user-time">{msg.time}</small>
                        </div>
                      )}
                    </>
                  )}

                  {(() => {
                    const msgActions = msg.actions && msg.actions.length > 0 ? msg.actions : (msg.action ? [msg.action] : [])
                    if (msgActions.length === 0) return null

                    const pendingCount = msgActions.filter((a) => a.status === 'pending').length
                    const isBatch = msgActions.length > 1

                    return (
                      <div className={`ai-actions-stack ${isBatch ? 'is-batch' : 'is-single'}`}>
                        {isBatch && (
                          <div className="proposal-batch-banner ai-batch-actions-bar">
                            <div className="batch-info">
                              <strong className="batch-count">
                                {pendingCount > 0 ? `${pendingCount} Tindakan` : `${msgActions.length} Tindakan`}
                              </strong>
                              <span className="batch-label">
                                {pendingCount > 0 ? 'Menunggu konfirmasi' : 'Selesai diproses'}
                              </span>
                            </div>
                            {pendingCount > 0 && (
                              <button
                                type="button"
                                className="proposal-btn-apply batch-apply-btn"
                                disabled={!groqEnabled}
                                onClick={() => handleApplyAllActions(msg.id, msgActions)}
                              >
                                <Check size={13} weight="bold" aria-hidden="true" />
                                <span>Terapkan Semua ({pendingCount})</span>
                              </button>
                            )}
                          </div>
                        )}

                        {msgActions.map((action, idx) => {
                          const cat = getActionCategory(action.action)
                          return (
                            <article
                              key={action.id || `act-${idx}`}
                              className={`action-proposal-card tool-call-card ${action.status} ${isBatch ? 'is-batch-item' : ''}`}
                              aria-label={cat.label}
                            >
                              <div className="proposal-header">
                                <div className="proposal-category">
                                  <span className="proposal-category-icon" aria-hidden="true">{cat.icon}</span>
                                  <span>{cat.label}</span>
                                </div>
                                <span className={`proposal-status ${action.status}`}>
                                  {action.status === 'pending' && (
                                    <>
                                      <span className="proposal-status-dot" aria-hidden="true" />
                                      <span>Perlu Konfirmasi</span>
                                    </>
                                  )}
                                  {action.status === 'applied' && (
                                    <>
                                      <Check size={13} weight="bold" aria-hidden="true" />
                                      <span>Telah Diterapkan</span>
                                    </>
                                  )}
                                  {action.status === 'rejected' && (
                                    <>
                                      <X size={13} weight="bold" aria-hidden="true" />
                                      <span>Dibatalkan</span>
                                    </>
                                  )}
                                </span>
                              </div>

                              <div className="proposal-content">
                                <h4 className="proposal-title">{action.description}</h4>
                                {renderActionDetails(action)}
                              </div>

                              {action.status === 'pending' ? (
                                <div className="proposal-footer-actions ai-action-buttons">
                                  <button
                                    type="button"
                                    className="proposal-btn-dismiss"
                                    onClick={() => handleRejectAction(msg.id, action.id)}
                                  >
                                    Batalkan
                                  </button>
                                  <button
                                    type="button"
                                    className="proposal-btn-apply"
                                    disabled={!groqEnabled}
                                    onClick={() => handleApplyAction(msg.id, action)}
                                  >
                                    <Check size={14} weight="bold" aria-hidden="true" />
                                    <span>Terapkan Perubahan</span>
                                  </button>
                                </div>
                              ) : (
                                <div className={`proposal-footer-settled ${action.status}`}>
                                  {action.status === 'applied' ? (
                                    <>
                                      <Check size={13} weight="bold" aria-hidden="true" />
                                      <span>Perubahan telah dicatat ke sistem.</span>
                                    </>
                                  ) : (
                                    <span>Tidak ada data yang diubah.</span>
                                  )}
                                </div>
                              )}
                            </article>
                          )
                        })}
                      </div>
                    )
                  })()}
                </div>
              </div>
            ))}

            {showQuickPrompts && (
              <div className="ai-quick-prompts" aria-label="Saran pertanyaan">
                <span className="ai-quick-prompts-label">Coba tanyakan</span>
                <div className="ai-quick-prompts-grid">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="ai-quick-prompt"
                      onClick={() => void handleSend(prompt)}
                    >
                      <span>{prompt}</span>
                      <PaperPlaneTilt size={13} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}

          </div>
        </div>

        <div className="ai-composer-wrap">
          <div className={`ai-input-bar${!groqEnabled ? ' is-disabled' : ''}`}>
            <textarea
              rows={1}
              aria-label="Pesan untuk asisten"
              aria-describedby={!groqEnabled ? 'ai-groq-disabled-notice' : undefined}
              placeholder={groqEnabled ? 'Tanya tentang toko...' : 'Atur kunci API Groq di Pengaturan untuk mulai chat...'}
              maxLength={MAX_USER_INPUT_CHARS}
              disabled={!groqEnabled || loading}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  if (!groqEnabled || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
                  void handleSend()
                }
              }}
            />
            <button
              type="button"
              className="ai-send-btn"
              disabled={!groqEnabled || !input.trim() || loading}
              onClick={() => void handleSend()}
            >
              <PaperPlaneTilt size={15} weight="bold" aria-hidden="true" />
              <span>Kirim</span>
            </button>
          </div>
          {variant === 'page' && groqEnabled && (
            <p className="ai-composer-hint">
              Tekan <kbd>Enter</kbd> untuk mengirim · <kbd>Shift</kbd> + <kbd>Enter</kbd> untuk baris baru · Periksa setiap kartu konfirmasi sebelum menerapkan.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
