import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  DownloadSimple,
  FileText,
  MagnifyingGlass,
  Plus,
  Printer,
  Trash,
  X,
} from '@phosphor-icons/react'
import type { Expense, Product, Sale } from '../types'
import FormalFinancialReport from './FormalFinancialReport'
import DailySales from './DailySales'
import PrintFrame from './PrintFrame'
import { estimateCost } from '../lib/hpp'
import { costRatio, reportPeriod, type BusinessProfile } from '../lib/business'
import { formatLongDate, localDateKey } from '../lib/dailySales'

export type FinanceTab = 'laba_rugi' | 'neraca' | 'penjualan' | 'beban'

type FinanceViewProps = {
  products: Product[]
  sales: Sale[]
  expenses: Expense[]
  profile: BusinessProfile
  hasSampleData: boolean
  onClearSampleData: () => void
  onAddExpense: (expense: Omit<Expense, 'id'>) => void
  onDeleteExpense?: (expenseId: string) => void
  onNotify?: (message: string) => void
  tab?: FinanceTab
  onTabChange?: (tab: FinanceTab) => void
}

const formatRupiah = (value: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value)

export default function FinanceView({
  products,
  sales,
  expenses,
  profile,
  hasSampleData,
  onClearSampleData,
  onAddExpense,
  onDeleteExpense,
  onNotify,
  tab = 'laba_rugi',
}: FinanceViewProps) {
  const [showExpenseModal, setShowExpenseModal] = useState(false)
  const [showPreviewModal, setShowPreviewModal] = useState(false)
  const [confirmClearSample, setConfirmClearSample] = useState(false)
  const [expenseToDeleteId, setExpenseToDeleteId] = useState<string | null>(null)
  const expenseToDelete = useMemo(
    () => (expenseToDeleteId ? expenses.find((exp) => exp.id === expenseToDeleteId) ?? null : null),
    [expenseToDeleteId, expenses]
  )

  useEffect(() => {
    if (expenseToDeleteId && !expenseToDelete) {
      setExpenseToDeleteId(null)
    }
  }, [expenseToDeleteId, expenseToDelete])
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false)
  const [expenseQuery, setExpenseQuery] = useState('')
  const [expenseForm, setExpenseForm] = useState({
    label: '',
    amount: 50000,
    date: localDateKey(),
  })

  // Escape menutup pratinjau dokumen dan kunci scroll latar agar tidak muncul dua scrollbar
  useEffect(() => {
    if (!showPreviewModal) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPreviewModal(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [showPreviewModal])

  const ratio = costRatio(profile)
  const period = useMemo(() => reportPeriod(sales, expenses), [sales, expenses])

  // Perhitungan Pendapatan
  const iceCreamRevenue = useMemo(
    () => sales.reduce((sum, s) => sum + s.total, 0),
    [sales]
  )

  const totalRevenue = iceCreamRevenue

  // Perhitungan Beban Pokok Penjualan (HPP Es Krim) berdasarkan harga riil pada saat nota terjadi
  const cogsIceCream = useMemo(() => {
    let totalCogs = 0
    sales.forEach((sale) => {
      sale.items.forEach((item) => {
        const cost = estimateCost(item.price, ratio)
        totalCogs += cost * item.quantity
      })
    })
    return totalCogs
  }, [sales, ratio])

  // Total Beban Operasional
  const totalExpenses = useMemo(
    () => expenses.reduce((sum, e) => sum + e.amount, 0),
    [expenses]
  )

  // Laba rugi satu langkah: seluruh pendapatan dikurangi seluruh beban (HPP + beban operasional)
  const totalOperatingOutflow = cogsIceCream + totalExpenses
  const netIncome = totalRevenue - totalOperatingOutflow
  const breakdownScale = Math.max(totalRevenue, totalOperatingOutflow, 1)
  const cogsShare = totalRevenue > 0 ? Math.round((cogsIceCream / totalRevenue) * 1000) / 10 : 0
  const expenseShare = totalRevenue > 0 ? Math.round((totalExpenses / totalRevenue) * 1000) / 10 : 0
  const netMargin = totalRevenue > 0 ? Math.round((netIncome / totalRevenue) * 1000) / 10 : 0

  const filteredExpenses = useMemo(() => {
    const q = expenseQuery.trim().toLowerCase()
    if (!q) return expenses
    return expenses.filter(
      (exp) => exp.label.toLowerCase().includes(q) || exp.date.toLowerCase().includes(q)
    )
  }, [expenses, expenseQuery])

  const filteredExpensesTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + e.amount, 0),
    [filteredExpenses]
  )

  // Neraca / Posisi Keuangan
  const inventoryValue = useMemo(
    () => products.reduce((sum, p) => sum + p.stock * estimateCost(p.price, ratio), 0),
    [products, ratio]
  )

  // Kas = modal kas awal + penerimaan penjualan - beban operasional (HPP tidak mengeluarkan kas)
  const cashInHand = profile.openingCash + totalRevenue - totalExpenses

  const totalAssets = cashInHand + inventoryValue
  const totalLiabilities = 0
  // Saldo laba berjalan sama dengan laba bersih pada laporan laba rugi; sisanya adalah modal awal
  // (kas awal ditambah persediaan awal), sehingga neraca seimbang tanpa selisih yang disembunyikan.
  const retainedEarnings = netIncome
  const initialEquity = totalAssets - totalLiabilities - retainedEarnings

  const handleCreateExpense = (e: React.FormEvent) => {
    e.preventDefault()
    if (!expenseForm.label.trim() || expenseForm.amount <= 0) return
    onAddExpense(expenseForm)
    setShowExpenseModal(false)
    setExpenseForm({
      label: '',
      amount: 50000,
      date: localDateKey(),
    })
  }

  const handleDownloadPdf = async () => {
    if (window.electronAPI?.downloadPdf) {
      setIsDownloadingPdf(true)
      try {
        const defaultFilename = `Laporan-Keuangan-${period.start}-${period.end}.pdf`
        const res = await window.electronAPI.downloadPdf({ filename: defaultFilename })
        if (res.success && res.filename) {
          onNotify?.(`Laporan keuangan berhasil disimpan: ${res.filename}`)
        } else if (res.error) {
          onNotify?.(`Gagal menyimpan PDF: ${res.error}`)
        }
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Gagal mengekspor dokumen PDF')
      } finally {
        setIsDownloadingPdf(false)
      }
    } else {
      // Di peramban web (tanpa lingkungan desktop Electron), gunakan dialog cetak browser
      window.print()
    }
  }

  return (
    <section className="finance-page">
      <div className="finance-header">
        <div>
          <h2>Laporan Keuangan</h2>
          <p className="finance-sub">
            Unit Usaha {profile.unitName} - Periode {formatLongDate(period.start)} s.d. {formatLongDate(period.end)}
          </p>
        </div>
        <div className="finance-actions">
          <button
            className="secondary-button"
            onClick={() => setShowExpenseModal(true)}
          >
            <Plus size={16} weight="bold" /> Catat Beban
          </button>
          <button
            className="primary-action"
            onClick={() => setShowPreviewModal(true)}
            title="Buka pratinjau, unduh PDF, dan cetak laporan keuangan"
          >
            <Printer size={16} /> Cetak Laporan Keuangan
          </button>
        </div>
      </div>

      {hasSampleData && (
        <div className="sample-banner" role="status">
          <span>Laporan ini masih memuat nota dan beban contoh bawaan aplikasi.</span>
          <button type="button" className="secondary-button" onClick={() => setConfirmClearSample(true)}>Hapus data contoh</button>
        </div>
      )}

      {/* TAB 1: Laba Rugi */}
      {tab === 'laba_rugi' && (
        <div className="income-layout">
          <div className="finance-kpi-strip" aria-label="Ringkasan laba rugi">
            <div className="finance-kpi-cell">
              <span>Pendapatan Usaha</span>
              <strong className="num">{formatRupiah(totalRevenue)}</strong>
            </div>
            <div className="finance-kpi-cell">
              <span>Total Beban Usaha</span>
              <strong className="num">{formatRupiah(totalOperatingOutflow)}</strong>
              <small>{expenses.length} beban operasional + HPP</small>
            </div>
            <div className="finance-kpi-cell">
              <span>{netIncome >= 0 ? 'Laba Bersih Usaha' : 'Rugi Bersih Usaha'}</span>
              <strong className={`num ${netIncome >= 0 ? 'text-profit' : 'text-loss'}`}>
                {formatRupiah(netIncome)}
              </strong>
              <small>
                {totalRevenue > 0 ? `${netMargin}% dari pendapatan` : 'Belum ada pendapatan'}
              </small>
            </div>
          </div>

          <div className="income-grid">
            <div className="finance-card statement-card">
              <div className="statement-head">
                <h3>Laporan Laba Rugi</h3>
                <span>Pendapatan & Beban</span>
              </div>

              <div className="statement-table">
                <div className="statement-section-title">1. Pendapatan Usaha</div>
                <div className="statement-row">
                  <span className="statement-label">Penjualan Es Krim</span>
                  <strong className="statement-amount">{formatRupiah(iceCreamRevenue)}</strong>
                </div>
                <div className="statement-row subtotal">
                  <strong className="statement-label">Total Pendapatan Usaha</strong>
                  <strong className="statement-amount">{formatRupiah(totalRevenue)}</strong>
                </div>

                <div className="statement-section-title statement-section-split">
                  <span>2. Beban Usaha</span>
                  <span className="statement-count">{expenses.length} catatan beban</span>
                </div>
                <div className="statement-row">
                  <span className="statement-label">HPP Es Krim Terjual (estimasi)</span>
                  <span className="statement-amount">({formatRupiah(cogsIceCream)})</span>
                </div>

                {expenses.length > 0 && (
                  <div className="statement-expenses-scroll">
                    {expenses.map((exp) => (
                      <div className="statement-row statement-row-expense" key={exp.id}>
                        <span className="statement-label" title={exp.label}>{exp.label}</span>
                        <span className="statement-amount">({formatRupiah(exp.amount)})</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="statement-row subtotal">
                  <strong className="statement-label">Total Beban Usaha</strong>
                  <span className="statement-amount">({formatRupiah(totalOperatingOutflow)})</span>
                </div>

                <div className="statement-row grand-total">
                  <div>
                    <strong>Laba Bersih Usaha</strong>
                    <small>Setelah HPP dan beban operasional</small>
                  </div>
                  <strong className={`statement-amount ${netIncome >= 0 ? 'text-profit' : 'text-loss'}`}>
                    {formatRupiah(netIncome)}
                  </strong>
                </div>
              </div>
            </div>

            <aside className="income-breakdown-card" aria-label="Proporsi pendapatan dan beban">
              <div className="statement-head">
                <h3>Proporsi Biaya</h3>
                <span>Terhadap omzet</span>
              </div>
              <div className="income-breakdown-body">
                {totalRevenue > 0 || totalOperatingOutflow > 0 ? (
                  <>
                    <div className="proportion-bar" role="img" aria-label={`HPP ${cogsShare}%, Beban Operasional ${expenseShare}%, ${netIncome >= 0 ? 'Laba Bersih' : 'Rugi Bersih'} ${netMargin}%`}>
                      {cogsIceCream > 0 && (
                        <span
                          className="proportion-seg seg-cogs"
                          style={{ width: `${(cogsIceCream / breakdownScale) * 100}%` }}
                        />
                      )}
                      {totalExpenses > 0 && (
                        <span
                          className="proportion-seg seg-expense"
                          style={{ width: `${(totalExpenses / breakdownScale) * 100}%` }}
                        />
                      )}
                      {netIncome > 0 && (
                        <span
                          className="proportion-seg seg-profit"
                          style={{ width: `${(netIncome / breakdownScale) * 100}%` }}
                        />
                      )}
                    </div>
                    <dl className="breakdown-list">
                      <div>
                        <dt><i className="legend-swatch seg-cogs" aria-hidden="true" />HPP Es Krim</dt>
                        <dd>
                          <strong>{formatRupiah(cogsIceCream)}</strong>
                          {totalRevenue > 0 && <span>{cogsShare}%</span>}
                        </dd>
                      </div>
                      <div>
                        <dt><i className="legend-swatch seg-expense" aria-hidden="true" />Beban Operasional</dt>
                        <dd>
                          <strong>{formatRupiah(totalExpenses)}</strong>
                          {totalRevenue > 0 && <span>{expenseShare}%</span>}
                        </dd>
                      </div>
                      <div className="breakdown-net">
                        <dt>
                          <i
                            className={`legend-swatch ${netIncome >= 0 ? 'seg-profit' : 'seg-loss'}`}
                            aria-hidden="true"
                          />
                          {netIncome >= 0 ? 'Laba Bersih' : 'Rugi Bersih'}
                        </dt>
                        <dd>
                          <strong className={netIncome >= 0 ? 'text-profit' : 'text-loss'}>
                            {formatRupiah(netIncome)}
                          </strong>
                          {totalRevenue > 0 && <span>{netMargin}%</span>}
                        </dd>
                      </div>
                    </dl>
                  </>
                ) : (
                  <p className="income-empty-note">Belum ada penjualan atau beban pada periode ini.</p>
                )}
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* TAB 2: Posisi Keuangan (Neraca) */}
      {tab === 'neraca' && (
        <div className="finance-grid-neraca">
          <div className="finance-card">
            <div className="statement-head">
              <h3>Aset</h3>
              <span>Posisi Lancar & Tetap</span>
            </div>
            <div className="statement-table">
              <div className="statement-section-title">Aset Lancar</div>
              <div className="statement-row">
                <span>Kas dan Setara Kas</span>
                <strong>{formatRupiah(cashInHand)}</strong>
              </div>
              <div className="statement-row">
                <span>Persediaan Barang Dagang (Stok Es Krim)</span>
                <strong>{formatRupiah(inventoryValue)}</strong>
              </div>
              <div className="statement-row grand-total">
                <strong>Jumlah Aset</strong>
                <strong>{formatRupiah(totalAssets)}</strong>
              </div>
            </div>
          </div>

          <div className="finance-card">
            <div className="statement-head">
              <h3>Liabilitas & Ekuitas</h3>
              <span>Kewajiban dan Modal</span>
            </div>
            <div className="statement-table">
              <div className="statement-section-title">Liabilitas</div>
              <div className="statement-row">
                <span>Kewajiban Jangka Pendek</span>
                <strong>Rp 0</strong>
              </div>
              <div className="statement-row subtotal">
                <span>Total Liabilitas</span>
                <strong>Rp 0</strong>
              </div>

              <div className="statement-section-title">Ekuitas</div>
              <div className="statement-row">
                <span>Modal Awal Unit Usaha</span>
                <strong>{formatRupiah(initialEquity)}</strong>
              </div>
              <div className="statement-row">
                <span>Saldo Laba Berjalan</span>
                <strong>{formatRupiah(retainedEarnings)}</strong>
              </div>
              <div className="statement-row grand-total">
                <strong>Jumlah Liabilitas & Ekuitas</strong>
                <strong>{formatRupiah(totalAssets)}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Penjualan Harian */}
      {tab === 'penjualan' && (
        <DailySales
          sales={sales}
          products={products}
          costRatio={ratio}
          profile={profile}
          onNotify={onNotify}
        />
      )}

      {/* TAB 4: Beban Operasional */}
      {tab === 'beban' && (
        <div className="expenses-layout">
          <div className="finance-kpi-strip expenses-kpi-strip" aria-label="Ringkasan beban operasional">
            <div className="finance-kpi-cell">
              <span>{expenseQuery.trim() ? 'Total (Terfilter)' : 'Total Beban'}</span>
              <strong className="num">{formatRupiah(filteredExpensesTotal)}</strong>
            </div>
            <div className="finance-kpi-cell">
              <span>Jumlah Catatan</span>
              <strong className="num">
                {expenseQuery.trim()
                  ? `${filteredExpenses.length} / ${expenses.length}`
                  : `${expenses.length} catatan`}
              </strong>
            </div>
          </div>

          <div className="finance-card">
            <div className="statement-head expenses-head">
              <div>
                <h3>Daftar Beban Pengeluaran</h3>
              </div>
              <label className="expenses-search" aria-label="Cari beban operasional">
                <MagnifyingGlass size={15} aria-hidden="true" />
                <input
                  type="search"
                  value={expenseQuery}
                  onChange={(e) => setExpenseQuery(e.target.value)}
                  placeholder="Cari keperluan atau tanggal..."
                />
              </label>
            </div>
            <div
              className="finance-table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Tabel daftar beban operasional"
            >
              <table className="finance-simple-table expenses-table">
                <colgroup>
                  <col className="col-date" />
                  <col className="col-label" />
                  <col className="col-amount" />
                  {onDeleteExpense && <col className="col-action" />}
                </colgroup>
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Keperluan</th>
                    <th className="text-right">Nominal</th>
                    {onDeleteExpense && <th className="text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredExpenses.length > 0 ? (
                    filteredExpenses.map((exp) => (
                      <tr key={exp.id}>
                        <td className="expense-date">{exp.date}</td>
                        <td className="expense-label-cell">
                          <span className="expense-label" title={exp.label}>{exp.label}</span>
                        </td>
                        <td className="text-right font-bold expense-amount">
                          {formatRupiah(exp.amount)}
                        </td>
                        {onDeleteExpense && (
                          <td className="text-right expense-action">
                            <button
                              type="button"
                              className="expense-delete-btn"
                              aria-label={`Hapus beban ${exp.label}`}
                              onClick={() => setExpenseToDeleteId(exp.id)}
                            >
                              <Trash size={14} weight="bold" aria-hidden="true" /> Hapus
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={onDeleteExpense ? 4 : 3} className="expenses-empty-cell">
                        {expenseQuery.trim()
                          ? 'Tidak ada catatan beban yang cocok.'
                          : 'Belum ada beban operasional tercatat.'}
                      </td>
                    </tr>
                  )}
                </tbody>
                {filteredExpenses.length > 0 && (
                  <tfoot>
                    <tr>
                      <td colSpan={2} className="expense-total-label">
                        Total ({filteredExpenses.length} catatan)
                      </td>
                      <td className="text-right font-bold expense-amount">
                        {formatRupiah(filteredExpensesTotal)}
                      </td>
                      {onDeleteExpense && <td />}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {expenseToDelete && onDeleteExpense && createPortal(
        <div className="modal-backdrop-globaliti" role="presentation" onClick={() => setExpenseToDeleteId(null)}>
          <div className="form-modal" role="dialog" aria-modal="true" aria-label="Hapus catatan beban" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Hapus catatan beban?</h2>
                <p className="modal-sub">
                  Beban <strong>{expenseToDelete.label}</strong> ({formatRupiah(expenseToDelete.amount)}, {expenseToDelete.date}) akan dihapus dari laporan keuangan. Tindakan ini tidak bisa dibatalkan.
                </p>
              </div>
              <button type="button" className="modal-close" onClick={() => setExpenseToDeleteId(null)} aria-label="Tutup">
                <X size={18} />
              </button>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-button" onClick={() => setExpenseToDeleteId(null)}>Batal</button>
              <button
                type="button"
                className="primary-action danger-action"
                onClick={() => {
                  onDeleteExpense(expenseToDelete.id)
                  setExpenseToDeleteId(null)
                }}
              >
                Hapus beban
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {confirmClearSample && createPortal(
        <div className="modal-backdrop-globaliti" role="presentation" onClick={() => setConfirmClearSample(false)}>
          <div className="form-modal" role="dialog" aria-modal="true" aria-label="Hapus data contoh" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Hapus data contoh?</h2>
                <p className="modal-sub">Semua nota dan beban contoh dihapus dari pembukuan. Catatan yang Anda buat sendiri tidak ikut terhapus. Tindakan ini tidak bisa dibatalkan.</p>
              </div>
              <button type="button" className="modal-close" onClick={() => setConfirmClearSample(false)} aria-label="Tutup">
                <X size={18} />
              </button>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-button" onClick={() => setConfirmClearSample(false)}>Batal</button>
              <button
                type="button"
                className="primary-action danger-action"
                onClick={() => {
                  onClearSampleData()
                  setConfirmClearSample(false)
                }}
              >
                Hapus data contoh
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Catat Beban */}
      {showExpenseModal && createPortal(
        <div
          className="modal-backdrop-globaliti"
          role="presentation"
          onClick={() => setShowExpenseModal(false)}
        >
          <form
            className="form-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Catat Pengeluaran"
            onSubmit={handleCreateExpense}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>Catat Pengeluaran</h2>
                <p className="modal-sub">Input beban operasional toko sekolah.</p>
              </div>
              <button type="button" className="modal-close" onClick={() => setShowExpenseModal(false)} aria-label="Tutup">
                <X size={18} />
              </button>
            </div>
            <div className="modal-fields">
              <label className="field">
                <span>Keperluan Beban</span>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Pembelian Kertas HVS A4 1 Rim"
                  value={expenseForm.label}
                  onChange={(e) =>
                    setExpenseForm({ ...expenseForm, label: e.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Nominal (Rp)</span>
                <input
                  type="number"
                  min="1000"
                  step="500"
                  value={expenseForm.amount}
                  onChange={(e) =>
                    setExpenseForm({ ...expenseForm, amount: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setShowExpenseModal(false)}
              >
                Batal
              </button>
              <button type="submit" className="primary-action">
                <Check size={16} weight="bold" /> Simpan Beban
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}
      {/* Target Cetak Dokumen Formal (Aktif saat window.print() / @media print) */}
      <div className="formal-report-print-target">
        <PrintFrame>
          <FormalFinancialReport
            expenses={expenses}
            iceCreamRevenue={iceCreamRevenue}
            totalRevenue={totalRevenue}
            cogsIceCream={cogsIceCream}
            totalExpenses={totalExpenses}
            netIncome={netIncome}
            inventoryValue={inventoryValue}
            cashInHand={cashInHand}
            totalAssets={totalAssets}
            totalLiabilities={totalLiabilities}
            initialEquity={initialEquity}
            retainedEarnings={retainedEarnings}
            profile={profile}
            periodStart={period.start}
            periodEnd={period.end}
            includesSampleData={hasSampleData}
          />
        </PrintFrame>
      </div>

      {/* Modal Pratinjau Dokumen Formal */}
      {showPreviewModal && createPortal(
        <div
          className="preview-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Dokumen Laporan Keuangan"
          onClick={() => setShowPreviewModal(false)}
        >
          <div
            className="preview-modal-shell"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="preview-modal-bar">
              <div className="preview-bar-title">
                <FileText size={20} weight="bold" />
                <div>
                  <strong>Pratinjau Dokumen Laporan Keuangan</strong>
                  <span>Format Pertanggungjawaban Sekolah</span>
                </div>
              </div>
              <div className="preview-bar-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setShowPreviewModal(false)}
                >
                  <X size={16} /> Tutup
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleDownloadPdf}
                  disabled={isDownloadingPdf}
                  title="Unduh laporan keuangan langsung sebagai berkas PDF resmi"
                >
                  <DownloadSimple size={16} weight="bold" /> {isDownloadingPdf ? 'Menyimpan PDF...' : 'Unduh (PDF)'}
                </button>
                <button
                  type="button"
                  className="primary-action"
                  onClick={() => window.print()}
                  title="Cetak langsung dokumen ke mesin printer fisik"
                >
                  <Printer size={16} /> Cetak Dokumen
                </button>
              </div>
            </div>
            <div className="preview-paper-container">
              <FormalFinancialReport
                      expenses={expenses}
                iceCreamRevenue={iceCreamRevenue}
                      totalRevenue={totalRevenue}
                cogsIceCream={cogsIceCream}
                      totalExpenses={totalExpenses}
                netIncome={netIncome}
                inventoryValue={inventoryValue}
                      cashInHand={cashInHand}
                totalAssets={totalAssets}
                totalLiabilities={totalLiabilities}
                initialEquity={initialEquity}
                retainedEarnings={retainedEarnings}
                profile={profile}
                periodStart={period.start}
                periodEnd={period.end}
                includesSampleData={hasSampleData}
              />
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  )
}
