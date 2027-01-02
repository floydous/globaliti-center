export type Product = {
  id: string
  barcode: string
  // Barcode dibuat aplikasi (EAN-13 internal) untuk produk tanpa barcode pabrik
  barcodeGenerated?: boolean
  name: string
  price: number
  stock: number
  active: boolean
  image?: string
}

export type SaleItem = {
  productId: string
  quantity: number
  price: number
  // Stok produk setelah nota ini; dipakai riwayat penjualan harian. Nota lama tidak punya.
  stockAfter?: number
}

export type Sale = {
  id: string
  // Tanggal lokal YYYY-MM-DD. Nota lama tidak punya.
  date?: string
  // Nota contoh bawaan aplikasi; bisa dihapus dari Laporan Keuangan
  sample?: boolean
  time: string
  items: SaleItem[]
  total: number
  payment: 'Tunai' | 'QRIS'
}

export type Expense = {
  id: string
  // Beban contoh bawaan aplikasi; bisa dihapus dari Laporan Keuangan
  sample?: boolean
  label: string
  amount: number
  date: string
}

export type PaymentHotkeys = {
  tunai: string
  qris: string
}

export type AiActionType =
  | 'adjust_stock'
  | 'record_sale'
  | 'update_sale'
  | 'cancel_sale_item'
  | 'record_expense'
  | 'update_expense'
  | 'delete_expense'
  | 'add_product'
  | 'update_product'
  | 'toggle_product_active'
  | 'delete_product'
  | 'update_price'
  | 'update_payment_hotkeys'
  | 'update_profile'
  | 'run_backup'
  | 'clear_sample_data'
  | 'reset_all_stock'
  | 'reset_finance'

export type AiAction = {
  id: string
  action: AiActionType
  description: string
  params: Record<string, any>
  status: 'pending' | 'applied' | 'rejected'
}

export type AiMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  time: string
  action?: AiAction
  actions?: AiAction[]
  streaming?: boolean
}

export type NetworkMode = 'local' | 'host' | 'client'

export type NetworkConfig = {
  mode: NetworkMode
  remoteUrl: string
}

export type ServerNetworkStatus = {
  ok: boolean
  isLocalClient: boolean
  hostEnabled: boolean
  tailscaleInstalled: boolean
  tailscaleRunning: boolean
  tailscaleIp: string
  tailscaleIps: string[]
  magicDns: string
  port: number
  tailscaleUrl: string
  magicDnsUrl: string
}

export type NetworkActionResult = {
  ok: boolean
  error?: string
  url?: string
  rev?: number
  config?: NetworkConfig
  serverStatus?: ServerNetworkStatus | null
  lastRemoteError?: string
}

export interface AppUpdateState {
  status: 'idle' | 'checking' | 'available' | 'up-to-date' | 'downloading' | 'verifying' | 'installing' | 'error'
  progress: number
  downloadedBytes: number
  totalBytes: number
  label: string
  tagName: string
  assetName: string
  size: number
  commitSha: string
  htmlUrl: string
  error: string
  currentVersion: string
}

declare global {
  interface Window {
    electronAPI?: {
      isElectron?: boolean
      downloadPdf?: (options?: { filename?: string }) => Promise<{
        success: boolean
        canceled?: boolean
        filePath?: string
        filename?: string
        error?: string
      }>
      network?: {
        getConfig: () => Promise<NetworkActionResult>
        setHostEnabled: (enabled: boolean) => Promise<NetworkActionResult>
        testRemote: (rawUrl: string) => Promise<NetworkActionResult>
        connectRemote: (rawUrl: string) => Promise<NetworkActionResult>
        switchToLocal: () => Promise<NetworkActionResult>
        retryRemote: () => Promise<NetworkActionResult>
      }
      updater?: {
        getState: () => Promise<AppUpdateState | null>
        check: () => Promise<{ ok: boolean; state?: AppUpdateState; error?: string }>
        downloadAndInstall: () => Promise<{ ok: boolean; error?: string }>
        onStateChange: (listener: (state: AppUpdateState) => void) => () => void
      }
    }
  }
}
