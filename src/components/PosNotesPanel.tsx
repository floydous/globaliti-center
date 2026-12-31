import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { CaretRight, MagnifyingGlass, Trash, X } from '@phosphor-icons/react'
import type { Product, Sale } from '../types'
import { safeProductImage } from '../lib/productImage'
import { localDateKey } from '../lib/dailySales'

const INITIAL_VISIBLE_COUNT = 5

const formatRupiah = (value: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(value)

const formatShortDate = (isoDate: string) => {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
}

export default function PosNotesPanel({
  sales,
  products,
  onCancelSaleItem,
}: {
  sales: Sale[]
  products: Product[]
  onCancelSaleItem: (saleId: string, productId: string, cancelQty: number) => void
}) {
  const [expandedSales, setExpandedSales] = useState<Set<string>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const [query, setQuery] = useState('')
  const [itemToCancel, setItemToCancel] = useState<{
    saleId: string
    productId: string
    qty: number
  } | null>(null)

  const activeCancel = useMemo(() => {
    if (!itemToCancel) return null
    const sale = sales.find((s) => s.id === itemToCancel.saleId)
    if (!sale) return null
    const item = sale.items.find((it) => it.productId === itemToCancel.productId)
    if (!item) return null
    const qty = Math.min(item.quantity, Math.max(1, itemToCancel.qty))
    return { sale, item, qty }
  }, [itemToCancel, sales])

  useEffect(() => {
    if (itemToCancel && !activeCancel) {
      setItemToCancel(null)
    }
  }, [itemToCancel, activeCancel])

  const productById = (id: string) => products.find((product) => product.id === id)
  const productName = (id: string) => productById(id)?.name ?? 'Produk dihapus'

  const toggleSaleExpand = (saleId: string) => {
    setExpandedSales((current) => {
      const next = new Set(current)
      if (next.has(saleId)) next.delete(saleId)
      else next.add(saleId)
      return next
    })
  }

  const filteredSales = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return sales
    return sales.filter((sale) => {
      if (sale.id.toLowerCase().includes(q)) return true
      if (sale.payment.toLowerCase().includes(q)) return true
      if (sale.date?.toLowerCase().includes(q)) return true
      return sale.items.some((item) => {
        const name = products.find((product) => product.id === item.productId)?.name ?? 'Produk dihapus'
        return name.toLowerCase().includes(q)
      })
    })
  }, [sales, products, query])

  const visibleSales = showAll || query.trim() ? filteredSales : filteredSales.slice(0, INITIAL_VISIBLE_COUNT)

  return (
    <div className="recent-sales pos-notes-panel">
      <div className="pos-notes-header">
        <div className="pos-notes-title">
          <h2>Nota</h2>
          <span className="pos-notes-count">{sales.length} transaksi</span>
        </div>
        {sales.length > 3 && (
          <label className="pos-notes-search">
            <MagnifyingGlass size={14} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nota atau produk"
              aria-label="Cari nota atau produk"
            />
          </label>
        )}
      </div>

      {sales.length === 0 ? (
        <div className="inline-empty">Belum ada nota transaksi tercatat.</div>
      ) : visibleSales.length === 0 ? (
        <div className="inline-empty">Tidak ada nota yang cocok dengan &ldquo;{query.trim()}&rdquo;.</div>
      ) : (
        <>
          <ul className="pos-notes-list" aria-label="Daftar nota transaksi">
            {visibleSales.map((sale) => {
              const isExpanded = expandedSales.has(sale.id)
              const itemsSummary = sale.items
                .map((item) => `${item.quantity}x ${productName(item.productId)}`)
                .join(', ')
              const today = localDateKey()
              const datePrefix = sale.date && sale.date !== today ? `${formatShortDate(sale.date)} · ` : ''

              return (
                <li
                  key={sale.id}
                  data-sale-id={sale.id}
                  className={`recent-row daily-sale-card pos-note-row ${isExpanded ? 'open' : ''}`}
                >
                  <div
                    className="daily-sale-summary pos-note-head"
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => toggleSaleExpand(sale.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        toggleSaleExpand(sale.id)
                      }
                    }}
                  >
                    <CaretRight size={14} weight="bold" className={`pos-note-caret ${isExpanded ? 'open' : ''}`} />
                    <div className="pos-note-main">
                      <div className="pos-note-title-line">{itemsSummary}</div>
                      <div className="pos-note-meta-line">
                        <span>{datePrefix}{sale.time}</span>
                        <span className="pos-note-sep">·</span>
                        <span>{sale.payment}</span>
                      </div>
                    </div>
                    <b className="pos-note-total">{formatRupiah(sale.total)}</b>
                  </div>

                  {isExpanded && (
                    <div className="pos-note-items">
                      {sale.items.map((item, idx) => {
                        const prod = productById(item.productId)
                        const name = prod?.name ?? 'Produk dihapus'
                        return (
                          <div
                            key={`${item.productId}-${idx}`}
                            className="daily-sale-item-entry pos-note-item"
                          >
                            <div
                              className="pos-note-item-thumb"
                              style={{ backgroundImage: `url(${safeProductImage(prod?.image) ?? '/products/default-icecream.svg'})` }}
                              role="img"
                              aria-label={name}
                            />
                            <div className="pos-note-item-copy">
                              <span className="pos-note-item-name">{name}</span>
                              <span className="pos-note-item-unit">{item.quantity} × {formatRupiah(item.price)}</span>
                            </div>
                            <span className="pos-note-item-subtotal">{formatRupiah(item.price * item.quantity)}</span>
                            <button
                              type="button"
                              className="daily-sale-cancel-btn pos-note-cancel"
                              title={`Batalkan pembelian ${name}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                setItemToCancel({
                                  saleId: sale.id,
                                  productId: item.productId,
                                  qty: 1,
                                })
                              }}
                            >
                              Batalkan
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          {!query.trim() && filteredSales.length > INITIAL_VISIBLE_COUNT && (
            <button
              type="button"
              className="pos-notes-toggle"
              onClick={() => setShowAll((current) => !current)}
            >
              {showAll ? 'Tampilkan lebih sedikit' : `Lihat semua ${filteredSales.length} nota`}
            </button>
          )}
        </>
      )}

      {activeCancel && createPortal(
        <div
          className="modal-backdrop-globaliti"
          role="presentation"
          onClick={() => setItemToCancel(null)}
        >
          <div
            className="form-modal cancel-sale-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Batalkan Pembelian Barang"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>Batalkan Pembelian Barang</h2>
                <p className="modal-sub">
                  Retur / pengembalian produk dari nota <code>{activeCancel.sale.id}</code>
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setItemToCancel(null)}
                aria-label="Tutup"
              >
                <X size={18} />
              </button>
            </div>

            <div className="cancel-sale-body">
              <div className="cancel-sale-product-card">
                <div className="cancel-sale-product-name">
                  {productName(activeCancel.item.productId)}
                </div>
                <div className="cancel-sale-product-details">
                  Harga satuan: <strong>{formatRupiah(activeCancel.item.price)}</strong> · Terbeli di nota: {activeCancel.item.quantity} unit
                </div>
              </div>

              {activeCancel.item.quantity > 1 && (
                <div className="cancel-qty-selector">
                  <label htmlFor="cancel-qty-input">Jumlah barang yang dikembalikan:</label>
                  <div className="cancel-qty-controls">
                    <div className="cancel-qty-stepper">
                      <button
                        type="button"
                        aria-label="Kurangi jumlah"
                        disabled={activeCancel.qty <= 1}
                        onClick={() =>
                          setItemToCancel((curr) =>
                            curr ? { ...curr, qty: Math.max(1, curr.qty - 1) } : null
                          )
                        }
                      >
                        −
                      </button>
                      <input
                        id="cancel-qty-input"
                        type="number"
                        min={1}
                        max={activeCancel.item.quantity}
                        value={activeCancel.qty}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10)
                          if (!isNaN(val)) {
                            const bounded = Math.max(1, Math.min(activeCancel.item.quantity, val))
                            setItemToCancel((curr) => (curr ? { ...curr, qty: bounded } : null))
                          }
                        }}
                        className="cancel-qty-field"
                      />
                      <button
                        type="button"
                        aria-label="Tambah jumlah"
                        disabled={activeCancel.qty >= activeCancel.item.quantity}
                        onClick={() =>
                          setItemToCancel((curr) =>
                            curr
                              ? {
                                  ...curr,
                                  qty: Math.min(activeCancel.item.quantity, curr.qty + 1),
                                }
                              : null
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                    <span className="cancel-qty-max">dari {activeCancel.item.quantity} unit</span>
                  </div>
                </div>
              )}

              <div className="cancel-impact-box">
                <div className="cancel-impact-title">Dampak pembatalan</div>
                <ul className="cancel-impact-list">
                  <li>
                    Stok <strong>{productName(activeCancel.item.productId)}</strong> akan bertambah:{' '}
                    <span className="impact-positive">+{activeCancel.qty} unit</span>
                  </li>
                  <li>
                    Kas toko / pendapatan berkurang:{' '}
                    <span className="impact-negative">
                      -{formatRupiah(activeCancel.item.price * activeCancel.qty)}
                    </span>
                  </li>
                  {activeCancel.sale.items.length === 1 &&
                    activeCancel.qty === activeCancel.item.quantity && (
                      <li>
                        Nota <code>{activeCancel.sale.id}</code> akan dihapus karena seluruh item
                        dibatalkan.
                      </li>
                    )}
                </ul>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setItemToCancel(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="primary-action danger-action"
                onClick={() => {
                  onCancelSaleItem(
                    activeCancel.sale.id,
                    activeCancel.item.productId,
                    activeCancel.qty
                  )
                  setItemToCancel(null)
                }}
              >
                <Trash size={15} weight="bold" />
                Konfirmasi Batalkan
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
