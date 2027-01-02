import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowsClockwise,
  Check,
  Copy,
  Database,
  GearSix,
  Key,
  Keyboard,
  Lightning,
  NotePencil,
  Package,
  PaperPlaneTilt,
  PencilSimple,
  PlusCircle,
  Receipt,
  ShoppingCart,
  Sparkle,
  Tag,
  Trash,
  Warning,
  X,
} from '@phosphor-icons/react'
import MarkdownContent from './MarkdownContent'
import AiQuotaWidget from './AiQuotaWidget'
import { SYSTEM_MANUAL_MD } from '../docs/systemManual'
import type { AiAction, AiMessage, Expense, PaymentHotkeys, Product, Sale } from '../types'
import { apiHeaders } from '../lib/apiAuth'
import { type BusinessProfile } from '../lib/business'
import { fetchGroqKeyStatus } from '../lib/groqKey'
import {
  CONTEXT_BUDGET_CHARS,
  loadGroqQuotaStore,
  parseGroqRateLimitHeaders,
  saveGroqQuotaSnapshot,
  type ContextWindowEstimate,
  type GroqQuotaStore,
} from '../lib/groqQuota'
import { fetchBackupList, fetchNetworkStatus } from '../lib/store'

import {
  MAX_USER_INPUT_CHARS,
  MAX_AI_COMPLETION_TOKENS,
  MAX_READ_TOOL_ROUNDS,
  GROQ_FALLBACK_CHAIN,
  MODEL_CAPABILITIES,
  GROQ_TOOLS,
  WRITE_ONLY_GROQ_TOOLS,
  TEXT_ACTION_FALLBACK_GUIDE,
  formatRupiah,
  parseValidatedAction as parseValidatedActionStrict,
  actionDedupeKey,
  claimsWriteWithoutTool,
  buildConversationHistory,
  buildSystemPrompt,
  isSimpleGreeting,
  executeReadQuery as executeReadQueryStrict,
} from '../lib/aiHarness'

const QUICK_PROMPTS = [
  'Produk apa yang stoknya menipis?',
  'Ringkasan penjualan hari ini',
  'Transaksi terakhir beli apa?',
  'Cara mencatat beban operasional',
]

type AiActionReturn = Promise<boolean | string> | boolean | string | void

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
  onAdjustStock: (productId: string, delta: number, reason: string) => AiActionReturn
  onRecordSale?: (items: Array<{ productId: string; quantity: number; price: number }>, payment: 'Tunai' | 'QRIS') => AiActionReturn
  onUpdateSale?: (saleId: string, updates: { itemUpdates?: Array<{ productId: string; quantity: number }>; payment?: 'Tunai' | 'QRIS'; date?: string }) => AiActionReturn
  onCancelSaleItem?: (saleId: string, productId: string, quantity: number) => AiActionReturn
  onRecordExpense?: (description: string, amount: number) => AiActionReturn
  onUpdateExpense?: (expenseId: string, updates: { label?: string; amount?: number; date?: string }) => AiActionReturn
  onDeleteExpense?: (expenseId: string) => AiActionReturn
  onUpdatePrice?: (productId: string, newPrice: number) => AiActionReturn
  onAddProduct?: (product: Omit<Product, 'id' | 'active'>) => AiActionReturn
  onUpdateProduct?: (productId: string, updates: Partial<Pick<Product, 'name' | 'barcode' | 'price' | 'stock' | 'barcodeGenerated'>>) => AiActionReturn
  onToggleProductActive?: (productId: string, active: boolean) => AiActionReturn
  onDeleteProduct?: (productId: string) => AiActionReturn
  onUpdateProfile?: (updates: Partial<BusinessProfile>) => AiActionReturn
  onRunBackup?: () => AiActionReturn
  onClearSampleData?: () => AiActionReturn
  onResetAllStock?: () => AiActionReturn
  onResetFinance?: (restoreStock: boolean) => AiActionReturn
  deletedProductIds?: string[]
  variant?: 'page' | 'floating'
  paymentHotkeys?: PaymentHotkeys
  onUpdatePaymentHotkeys?: (hotkeys: PaymentHotkeys) => AiActionReturn
  onOpenSettings?: () => void
}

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
  onUpdateSale,
  onCancelSaleItem,
  onRecordExpense,
  onUpdateExpense,
  onDeleteExpense,
  onUpdatePrice,
  onAddProduct,
  onUpdateProduct,
  onToggleProductActive,
  onDeleteProduct,
  onUpdateProfile,
  onRunBackup,
  onClearSampleData,
  onResetAllStock,
  onResetFinance,
  deletedProductIds = [],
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
  const [applyErrors, setApplyErrors] = useState<Record<string, string>>({})
  const [applyingIds, setApplyingIds] = useState<Record<string, boolean>>({})
  const [quotaStore, setQuotaStore] = useState<GroqQuotaStore>(() => loadGroqQuotaStore())
  const [quotaOpen, setQuotaOpen] = useState(false)
  const [lastContextEstimate, setLastContextEstimate] = useState<ContextWindowEstimate | null>(null)
  const rawComposerId = useId().replace(/:/g, '')
  const composerAnchorName = `--ai-composer-bar-${rawComposerId}`
  const listRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const editInputRef = useRef<HTMLTextAreaElement>(null)
  const copyTimerRef = useRef<number | null>(null)
  const groqEnabledRef = useRef(groqEnabled)
  groqEnabledRef.current = groqEnabled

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
      case 'update_sale':
        return { label: 'Koreksi Nota', icon: <NotePencil size={15} /> }
      case 'cancel_sale_item':
        return { label: 'Retur / Batal Item Nota', icon: <ArrowsClockwise size={15} /> }
      case 'adjust_stock':
        return { label: 'Penyesuaian Stok', icon: <Package size={15} /> }
      case 'record_expense':
        return { label: 'Pengeluaran Toko', icon: <Receipt size={15} /> }
      case 'update_expense':
        return { label: 'Perbarui Beban', icon: <NotePencil size={15} /> }
      case 'delete_expense':
        return { label: 'Hapus Beban', icon: <Trash size={15} /> }
      case 'update_price':
        return { label: 'Perubahan Harga', icon: <Tag size={15} /> }
      case 'update_payment_hotkeys':
        return { label: 'Pintasan Hotkey Kasir', icon: <Keyboard size={15} /> }
      case 'add_product':
        return { label: 'Pendaftaran Produk', icon: <PlusCircle size={15} /> }
      case 'update_product':
        return { label: 'Perbarui Produk', icon: <NotePencil size={15} /> }
      case 'toggle_product_active':
        return { label: 'Status Aktif Produk', icon: <Package size={15} /> }
      case 'delete_product':
        return { label: 'Hapus Produk', icon: <Trash size={15} /> }
      case 'update_profile':
        return { label: 'Profil & Pengaturan Usaha', icon: <GearSix size={15} /> }
      case 'run_backup':
        return { label: 'Cadangan Database', icon: <Database size={15} /> }
      case 'clear_sample_data':
        return { label: 'Hapus Data Contoh', icon: <Trash size={15} /> }
      case 'reset_all_stock':
        return { label: 'Nolkan Semua Stok', icon: <Warning size={15} /> }
      case 'reset_finance':
        return { label: 'Reset Data Keuangan', icon: <Warning size={15} /> }
      default:
        return { label: 'Tindakan Sistem', icon: <Lightning size={15} /> }
    }
  }

  const captureQuotaHeaders = (headers: Headers, modelName: string) => {
    const snap = parseGroqRateLimitHeaders(headers, modelName)
    if (snap) setQuotaStore(saveGroqQuotaSnapshot(snap))
  }

  const toolsJsonChars = useMemo(() => JSON.stringify(GROQ_TOOLS).length, [])

  const contextEstimate = useMemo<ContextWindowEstimate>(() => {
    if (!quotaOpen && lastContextEstimate) return lastContextEstimate
    if (!groqEnabled) {
      return { instructionsChars: 0, conversationChars: 0, budgetChars: CONTEXT_BUDGET_CHARS }
    }
    const probeText = input.trim()
    const { messages: convMsgs, historyChars } = buildConversationHistory([...messages, { id: 'draft', role: 'user', text: probeText, time: '' }])
    const promptStr = buildSystemPrompt({
      userText: probeText,
      products,
      sales,
      expenses,
      profile,
      paymentHotkeys,
      manualMd: SYSTEM_MANUAL_MD,
      historyChars,
    })
    const convChars = convMsgs.reduce((sum, msg) => {
      const contentLen = typeof msg.content === 'string' ? msg.content.length : 0
      const toolCallsLen = Array.isArray(msg.tool_calls)
        ? msg.tool_calls.reduce((s, tc) => s + String(tc?.function?.arguments || '').length, 0)
        : 0
      return sum + contentLen + toolCallsLen
    }, 0) + probeText.length
    const useTools = !probeText || !isSimpleGreeting(probeText)
    return {
      instructionsChars: promptStr.length + (useTools ? toolsJsonChars : 0),
      conversationChars: convChars,
      budgetChars: CONTEXT_BUDGET_CHARS,
    }
  }, [quotaOpen, lastContextEstimate, groqEnabled, input, messages, products, sales, expenses, profile, paymentHotkeys, toolsJsonChars])

  const executeReadQuery = (args: Record<string, unknown>) =>
    executeReadQueryStrict(
      args,
      { products, sales, expenses, profile, paymentHotkeys, deletedProductIds, groqEnabled },
      {
        fetchKeyStatus: () => fetchGroqKeyStatus(),
        fetchBackups: () => fetchBackupList(),
        fetchNetwork: () => fetchNetworkStatus(),
      }
    )

  const callGroqChat = async (
    userText: string,
    history: AiMessage[],
    onStreamChunk?: (chunk: string) => void
  ): Promise<{ ok: true; text: string; action?: AiAction; actions?: AiAction[] } | { ok: false; error: string }> => {
    if (!groqEnabled) {
      return { ok: false, error: 'Kunci API Groq belum diatur. Atur di Pengaturan untuk mengaktifkan Asisten AI.' }
    }

    const { messages: conversationMessages, historyChars } = buildConversationHistory(history)
    const systemPrompt = buildSystemPrompt({
      userText,
      products,
      sales,
      expenses,
      profile,
      paymentHotkeys,
      manualMd: SYSTEM_MANUAL_MD,
      historyChars,
    })
    const sentConvChars = conversationMessages.reduce((sum, msg) => {
      const contentLen = typeof msg.content === 'string' ? msg.content.length : 0
      const toolCallsLen = Array.isArray(msg.tool_calls)
        ? msg.tool_calls.reduce((s, tc) => s + String(tc?.function?.arguments || '').length, 0)
        : 0
      return sum + contentLen + toolCallsLen
    }, 0) + userText.length
    setLastContextEstimate({
      instructionsChars: systemPrompt.length + (!isSimpleGreeting(userText) ? toolsJsonChars : 0),
      conversationChars: sentConvChars,
      budgetChars: CONTEXT_BUDGET_CHARS,
    })

    let lastError = ''

    const collectWriteAction = (
      name: string,
      rawArgs: string,
      fallbackId: string,
      accumulated: AiAction[],
      seenKeys: Set<string>
    ): { ok: true; added: number; duplicate?: boolean } | { ok: false; error: string } => {
      let parsed: unknown
      try {
        parsed = JSON.parse(rawArgs.trim() || '{}')
      } catch {
        return { ok: false, error: 'invalid_json' }
      }
      const res = parseValidatedActionStrict(name, parsed, fallbackId, { products, sales, expenses })
      if (!res.actions || res.actions.length === 0) return { ok: false, error: res.error || 'invalid_action' }
      let added = 0
      for (const act of res.actions) {
        const key = actionDedupeKey(act)
        if (seenKeys.has(key)) continue
        seenKeys.add(key)
        accumulated.push(act)
        added += 1
      }
      return { ok: true, added, ...(added === 0 ? { duplicate: true } : {}) }
    }

    const stripCodeFences = (raw: string) => raw.replace(/```[\s\S]*?(?:```|$)/g, '').trim()

    const readStreamOrJson = async (
      response: Response,
      round: number
    ): Promise<{ answer: string; toolCalls: Array<{ id: string; name: string; arguments: string }> }> => {
      let answer = ''
      const byIndex: Record<number, { id: string; name: string; arguments: string }> = {}
      if (response.body) {
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let isSSE: boolean | null = null

        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })

          if (isSSE === null) {
            const trimmed = buffer.trimStart()
            if (trimmed.startsWith('data:') || trimmed.startsWith(':')) isSSE = true
            else if (trimmed.startsWith('{')) isSSE = false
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
                  if (onStreamChunk) onStreamChunk(stripCodeFences(answer))
                }
                if (Array.isArray(delta?.tool_calls)) {
                  for (const tc of delta.tool_calls) {
                    const idx = tc.index ?? 0
                    if (!byIndex[idx]) {
                      byIndex[idx] = { id: tc.id || `tc-${Date.now()}-${round}-${idx}`, name: '', arguments: '' }
                    }
                    if (tc.id) byIndex[idx].id = tc.id
                    if (tc.function?.name) byIndex[idx].name += tc.function.name
                    if (tc.function?.arguments) byIndex[idx].arguments += tc.function.arguments
                  }
                }
              } catch {
                // ignore partial SSE JSON frame
              }
            }
          }
        }

        if (!isSSE && buffer.trim()) {
          try {
            const json = JSON.parse(buffer.trim())
            const choiceMsg = json.choices?.[0]?.message
            answer = choiceMsg?.content || ''
            if (Array.isArray(choiceMsg?.tool_calls)) {
              choiceMsg.tool_calls.forEach((tc: { id?: string; function?: { name?: string; arguments?: string } }, i: number) => {
                byIndex[i] = {
                  id: tc.id || `tc-${Date.now()}-${round}-${i}`,
                  name: tc.function?.name || '',
                  arguments: tc.function?.arguments || '',
                }
              })
            }
          } catch {
            // ignore malformed JSON
          }
        }
      }
      const toolCalls = Object.keys(byIndex).sort((a, b) => Number(a) - Number(b)).map((k) => byIndex[Number(k)])
      return { answer, toolCalls }
    }

    for (const modelName of GROQ_FALLBACK_CHAIN) {
      const supportsParallel = Boolean(MODEL_CAPABILITIES[modelName]?.parallelToolCalls)
      try {
        const loopMessages: Array<Record<string, unknown>> = [
          { role: 'system', content: systemPrompt },
          ...conversationMessages,
          { role: 'user', content: userText },
        ]
        const accumulatedWriteActions: AiAction[] = []
        const seenActionKeys = new Set<string>()
        const rejectedErrors: string[] = []
        let finalAnswer = ''
        let lastRequestPayload: Record<string, unknown> | null = null
        let modelFailed = false
        const greetingOnly = isSimpleGreeting(userText)
        let useTools = !greetingOnly

        for (let round = 0; round <= MAX_READ_TOOL_ROUNDS; round += 1) {
          const forceSynthesis = round === MAX_READ_TOOL_ROUNDS
          const requestPayload: Record<string, unknown> = {
            model: modelName,
            messages: useTools || greetingOnly
              ? loopMessages
              : [
                  { role: 'system', content: `${systemPrompt}\n${TEXT_ACTION_FALLBACK_GUIDE}` },
                  ...loopMessages.slice(1),
                ],
            stream: true,
            max_tokens: MAX_AI_COMPLETION_TOKENS,
            temperature: 0.15,
          }
          if (useTools) {
            requestPayload.tools = GROQ_TOOLS
            requestPayload.tool_choice = forceSynthesis ? 'none' : 'auto'
            if (supportsParallel && !forceSynthesis) requestPayload.parallel_tool_calls = true
          }
          lastRequestPayload = requestPayload

          let response = await fetch('/api/groq/chat', {
            method: 'POST',
            headers: apiHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(requestPayload),
          })
          captureQuotaHeaders(response.headers, modelName)

          if (!response.ok) {
            const errBody = await response.json().catch(() => null)
            const isToolUnsupported =
              useTools && (errBody?.error?.message?.includes('tool calling') || errBody?.error?.param === 'tool calling')
            if (isToolUnsupported) {
              useTools = false
              delete requestPayload.tools
              delete requestPayload.tool_choice
              delete requestPayload.parallel_tool_calls
              requestPayload.messages = [
                { role: 'system', content: `${systemPrompt}\n${TEXT_ACTION_FALLBACK_GUIDE}` },
                ...loopMessages.slice(1),
              ]
              response = await fetch('/api/groq/chat', {
                method: 'POST',
                headers: apiHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(requestPayload),
              })
              captureQuotaHeaders(response.headers, modelName)
              if (!response.ok) {
                const retryErrBody = await response.json().catch(() => null)
                lastError = `${modelName}: ${retryErrBody?.error?.message || `HTTP ${response.status}`}`
                modelFailed = true
                break
              }
            } else {
              lastError = `${modelName}: ${errBody?.error?.message || `HTTP ${response.status}`}`
              modelFailed = true
              break
            }
          }

          const { answer, toolCalls } = await readStreamOrJson(response, round)
          const readCalls = toolCalls.filter((tc) => tc.name === 'query_store_data')

          if (readCalls.length > 0 && round < MAX_READ_TOOL_ROUNDS && useTools) {
            loopMessages.push({
              role: 'assistant',
              content: answer || null,
              tool_calls: toolCalls.map((tc) => ({
                id: tc.id,
                type: 'function',
                function: { name: tc.name, arguments: tc.arguments },
              })),
            })
            for (const tc of toolCalls) {
              if (tc.name === 'query_store_data') {
                let resultObj: Record<string, unknown>
                try {
                  const args = JSON.parse(tc.arguments.trim() || '{}')
                  resultObj = await executeReadQuery(args)
                } catch {
                  resultObj = { error: 'Invalid query_store_data JSON arguments' }
                }
                loopMessages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  name: tc.name,
                  content: JSON.stringify(resultObj),
                })
              } else {
                const res = collectWriteAction(
                  tc.name,
                  tc.arguments,
                  tc.id || `act-${Date.now()}-${accumulatedWriteActions.length}`,
                  accumulatedWriteActions,
                  seenActionKeys
                )
                if (res.ok) {
                  loopMessages.push({
                    role: 'tool',
                    tool_call_id: tc.id,
                    name: tc.name,
                    content: JSON.stringify(
                      res.duplicate
                        ? { status: 'duplicate_skipped' }
                        : { status: 'pending_confirmation', count: res.added }
                    ),
                  })
                } else {
                  rejectedErrors.push(res.error)
                  loopMessages.push({
                    role: 'tool',
                    tool_call_id: tc.id,
                    name: tc.name,
                    content: JSON.stringify({ error: res.error }),
                  })
                }
              }
            }
            if (onStreamChunk) onStreamChunk('')
            continue
          }

          for (const tc of toolCalls) {
            if (tc.name === 'query_store_data') continue
            const res = collectWriteAction(
              tc.name,
              tc.arguments,
              tc.id || `act-${Date.now()}-${accumulatedWriteActions.length}`,
              accumulatedWriteActions,
              seenActionKeys
            )
            if (!res.ok) rejectedErrors.push(res.error)
          }
          finalAnswer = answer
          break
        }

        if (modelFailed) continue

        const actionBlocks: AiAction[] = [...accumulatedWriteActions]

        // Fallback text ```action block ONLY when no native tool calls succeeded or failed
        if (actionBlocks.length === 0 && rejectedErrors.length === 0) {
          const blockRegex = /```action\s*(\{[\s\S]*?\})\s*(?:```|`|$)/gi
          let matchResult
          while ((matchResult = blockRegex.exec(finalAnswer)) !== null) {
            try {
              const parsed = JSON.parse(matchResult[1].trim())
              collectWriteAction(
                String(parsed?.type || ''),
                JSON.stringify(parsed),
                `act-${Date.now()}-${actionBlocks.length}`,
                actionBlocks,
                seenActionKeys
              )
            } catch {
              // ignore malformed fallback block
            }
          }
        }

        let cleanText = stripCodeFences(finalAnswer)

        if (!cleanText && actionBlocks.length === 0 && rejectedErrors.length > 0) {
          cleanText = `Usulan perubahan tidak dapat diproses karena parameter tidak valid, data tidak ditemukan, atau jumlah melebihi stok yang tersedia. Silakan periksa kembali nilai yang diminta.`
        }

        // Anti-hallucination guard: catch both "kartu sudah disiapkan" and "sudah diubah/disimpan" claims without any write tool call
        if (actionBlocks.length === 0 && rejectedErrors.length === 0 && claimsWriteWithoutTool(cleanText) && useTools && lastRequestPayload) {
          try {
            const retryPayload: Record<string, unknown> = {
              ...lastRequestPayload,
              stream: false,
              tools: WRITE_ONLY_GROQ_TOOLS,
              tool_choice: 'required',
            }
            if (!supportsParallel) delete retryPayload.parallel_tool_calls
            const retryRes = await fetch('/api/groq/chat', {
              method: 'POST',
              headers: apiHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(retryPayload),
            })
            captureQuotaHeaders(retryRes.headers, modelName)
            if (retryRes.ok) {
              const retryJson = await retryRes.json().catch(() => null)
              const retryCalls = retryJson?.choices?.[0]?.message?.tool_calls || []
              for (let ri = 0; ri < retryCalls.length; ri += 1) {
                const tc = retryCalls[ri]
                const res = collectWriteAction(
                  String(tc?.function?.name || ''),
                  String(tc?.function?.arguments || '{}'),
                  tc?.id || `act-retry-${Date.now()}-${ri}`,
                  actionBlocks,
                  seenActionKeys
                )
                if (!res.ok) rejectedErrors.push(res.error)
              }
            }
          } catch {
            // fall through to honest message below
          }
          if (actionBlocks.length === 0) {
            cleanText = rejectedErrors.length > 0
              ? 'Usulan perubahan tidak dapat diproses karena parameter tidak valid atau jumlah melebihi stok yang tersedia.'
              : 'Belum ada perubahan data atau kartu konfirmasi yang dibuat. Silakan ulangi permintaan dengan ID produk/nota dan jumlah yang jelas.'
          }
        }

        if (!cleanText && actionBlocks.length > 0) {
          if (actionBlocks.some((a) => a.action === 'record_sale')) {
            cleanText = 'Baik, saya telah menyiapkan pencatatan transaksi penjualan kasir untuk Anda. Silakan periksa rincian di bawah:'
          } else if (actionBlocks.some((a) => a.action === 'update_sale' || a.action === 'cancel_sale_item')) {
            cleanText = 'Baik, saya telah menyiapkan kartu konfirmasi perubahan nota untuk Anda. Silakan periksa rincian di bawah:'
          } else if (actionBlocks.some((a) => a.action === 'adjust_stock')) {
            cleanText = 'Baik, saya telah menyiapkan kartu penyesuaian stok produk toko. Silakan periksa dan konfirmasi di bawah:'
          } else if (actionBlocks.some((a) => a.action === 'record_expense' || a.action === 'update_expense' || a.action === 'delete_expense')) {
            cleanText = 'Baik, saya telah menyiapkan kartu konfirmasi beban operasional toko. Silakan periksa di bawah:'
          } else {
            cleanText = `Saya telah menyiapkan ${actionBlocks.length} tindakan sistem untuk Anda. Silakan periksa kartu di bawah:`
          }
        }

        if (!cleanText && actionBlocks.length === 0) continue

        setEngineError(null)
        return {
          ok: true,
          text: cleanText,
          action: actionBlocks[0],
          actions: actionBlocks,
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Kesalahan jaringan'
        continue
      }
    }

    const reason = lastError ? ` (${lastError})` : ''
    return {
      ok: false,
      error: `Layanan AI tidak dapat memproses pesan${reason}. Pesan Anda dikembalikan ke kolom input.`,
    }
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

    setEngineError(null)
    onUpdateMessages((prev) => [...prev, userMsg, placeholderAssistantMsg])
    setInput('')
    setLoading(true)

    const onStreamChunk = (partialText: string) => {
      if (!groqEnabledRef.current) return
      onUpdateMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, text: partialText } : m))
      )
    }

    // Teruskan riwayat pesan (termasuk userMsg yang baru dikirim) ke Groq
    const currentHistory = [...messages, userMsg]
    const response = await callGroqChat(userText, currentHistory, onStreamChunk)

    if (!groqEnabledRef.current) {
      onUpdateMessages((prev) => prev.filter((m) => m.id !== userMsg.id && m.id !== assistantId))
      setLoading(false)
      return
    }

    if (!response.ok) {
      onUpdateMessages((prev) => prev.filter((m) => m.id !== userMsg.id && m.id !== assistantId))
      setInput(userText)
      setEngineError(response.error)
      setLoading(false)
      requestAnimationFrame(() => composerRef.current?.focus())
      return
    }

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
    const previousMessages = messages
    const nextHistory = [...prefix, editedUserMsg]
    setEngineError(null)
    cancelEditMessage()
    onUpdateMessages([...nextHistory, placeholderAssistantMsg])
    setLoading(true)

    const onStreamChunk = (partialText: string) => {
      if (!groqEnabledRef.current) return
      onUpdateMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, text: partialText } : m))
      )
    }

    const response = await callGroqChat(trimmed, nextHistory, onStreamChunk)
    if (!groqEnabledRef.current) {
      onUpdateMessages(previousMessages)
      setLoading(false)
      return
    }
    if (!response.ok) {
      onUpdateMessages(previousMessages)
      setEditingId(msgId)
      setEditDraft(trimmed)
      setEngineError(response.error)
      setLoading(false)
      return
    }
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

  const runActionCallback = async (action: AiAction): Promise<{ ok: true } | { ok: false; error: string }> => {
    let applied: boolean | string | void = false
    if (action.action === 'adjust_stock' && onAdjustStock) {
      applied = await onAdjustStock(action.params.productId, action.params.delta, action.params.reason)
    } else if (action.action === 'record_sale' && onRecordSale && action.params.items) {
      applied = await onRecordSale(action.params.items, action.params.payment || 'Tunai')
    } else if (action.action === 'update_sale' && onUpdateSale) {
      applied = await onUpdateSale(action.params.saleId, {
        ...(action.params.itemUpdates ? { itemUpdates: action.params.itemUpdates } : {}),
        ...(action.params.payment ? { payment: action.params.payment } : {}),
        ...(action.params.date ? { date: action.params.date } : {}),
      })
    } else if (action.action === 'cancel_sale_item' && onCancelSaleItem) {
      applied = await onCancelSaleItem(action.params.saleId, action.params.productId, action.params.quantity)
    } else if (action.action === 'record_expense' && onRecordExpense) {
      applied = await onRecordExpense(action.params.description, action.params.amount)
    } else if (action.action === 'update_expense' && onUpdateExpense) {
      applied = await onUpdateExpense(action.params.expenseId, {
        ...(action.params.label !== undefined ? { label: action.params.label } : {}),
        ...(action.params.amount !== undefined ? { amount: action.params.amount } : {}),
        ...(action.params.date !== undefined ? { date: action.params.date } : {}),
      })
    } else if (action.action === 'delete_expense' && onDeleteExpense) {
      applied = await onDeleteExpense(action.params.expenseId)
    } else if (action.action === 'update_price' && onUpdatePrice) {
      applied = await onUpdatePrice(action.params.productId, action.params.newPrice)
    } else if (action.action === 'add_product' && onAddProduct && action.params.product) {
      applied = await onAddProduct(action.params.product)
    } else if (action.action === 'update_product' && onUpdateProduct) {
      applied = await onUpdateProduct(action.params.productId, action.params.updates)
    } else if (action.action === 'toggle_product_active' && onToggleProductActive) {
      applied = await onToggleProductActive(action.params.productId, action.params.active)
    } else if (action.action === 'delete_product' && onDeleteProduct) {
      applied = await onDeleteProduct(action.params.productId)
    } else if (action.action === 'update_payment_hotkeys' && onUpdatePaymentHotkeys) {
      applied = await onUpdatePaymentHotkeys({ tunai: action.params.tunai, qris: action.params.qris })
    } else if (action.action === 'update_profile' && onUpdateProfile) {
      applied = await onUpdateProfile(action.params.updates)
    } else if (action.action === 'run_backup' && onRunBackup) {
      applied = await onRunBackup()
    } else if (action.action === 'clear_sample_data' && onClearSampleData) {
      applied = await onClearSampleData()
    } else if (action.action === 'reset_all_stock' && onResetAllStock) {
      applied = await onResetAllStock()
    } else if (action.action === 'reset_finance' && onResetFinance) {
      applied = await onResetFinance(Boolean(action.params.restoreStock))
    }
    if (typeof applied === 'string') return { ok: false, error: applied }
    if (applied === false) return { ok: false, error: 'Gagal menerapkan perubahan. Periksa stok atau data terbaru lalu coba lagi.' }
    return { ok: true }
  }

  const handleApplyAction = async (msgId: string, action: AiAction) => {
    if (!groqEnabled || applyingIds[action.id]) return
    setApplyingIds((prev) => ({ ...prev, [action.id]: true }))
    setApplyErrors((prev) => {
      if (!prev[action.id]) return prev
      const next = { ...prev }
      delete next[action.id]
      return next
    })
    try {
      const result = await runActionCallback(action)
      if (!result.ok) {
        setApplyErrors((prev) => ({ ...prev, [action.id]: result.error }))
        return
      }
      commitActionStatus(msgId, [action.id], 'applied')
    } catch {
      setApplyErrors((prev) => ({ ...prev, [action.id]: 'Gagal menghubungi server. Perubahan belum diterapkan.' }))
    } finally {
      setApplyingIds((prev) => {
        const next = { ...prev }
        delete next[action.id]
        return next
      })
    }
  }

  const handleApplyAllActions = async (msgId: string, actions: AiAction[]) => {
    if (!groqEnabled) return
    const appliedIds: string[] = []
    for (const action of actions) {
      if (action.status !== 'pending' || applyingIds[action.id]) continue
      setApplyingIds((prev) => ({ ...prev, [action.id]: true }))
      try {
        const result = await runActionCallback(action)
        if (result.ok) {
          appliedIds.push(action.id)
          setApplyErrors((prev) => {
            if (!prev[action.id]) return prev
            const next = { ...prev }
            delete next[action.id]
            return next
          })
        } else {
          setApplyErrors((prev) => ({ ...prev, [action.id]: result.error }))
        }
      } catch {
        setApplyErrors((prev) => ({ ...prev, [action.id]: 'Gagal menghubungi server. Perubahan belum diterapkan.' }))
      } finally {
        setApplyingIds((prev) => {
          const next = { ...prev }
          delete next[action.id]
          return next
        })
      }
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

    if (action.action === 'update_sale') {
      const targetSale = sales.find((s) => s.id === action.params.saleId)
      const firstUpd = Array.isArray(action.params.itemUpdates) ? action.params.itemUpdates[0] : null
      const prod = firstUpd ? products.find((p) => p.id === firstUpd.productId) : undefined
      const existingItem = targetSale && firstUpd ? targetSale.items.find((it) => it.productId === firstUpd.productId) : undefined
      const oldQty = existingItem?.quantity ?? 0
      const newQty = firstUpd ? Number(firstUpd.quantity) : oldQty
      const diff = newQty - oldQty
      const unitPrice = existingItem?.price ?? prod?.price ?? 0
      const projectedTotal = targetSale ? targetSale.total + diff * unitPrice : null
      return (
        <dl className="proposal-ledger">
          <div className="proposal-ledger-row">
            <dt>Nota</dt>
            <dd><code>{action.params.saleId}</code></dd>
          </div>
          {firstUpd && (
            <div className="proposal-ledger-row">
              <dt>{prod ? prod.name : firstUpd.productId}</dt>
              <dd className="num">{oldQty} → {newQty} unit</dd>
            </div>
          )}
          {prod && firstUpd && action.status === 'pending' && (
            <div className="proposal-ledger-row">
              <dt>Stok sesudah</dt>
              <dd className="num">{prod.stock} → {Math.max(0, prod.stock - diff)} unit</dd>
            </div>
          )}
          {action.params.payment && (
            <div className="proposal-ledger-row">
              <dt>Pembayaran</dt>
              <dd>{targetSale ? `${targetSale.payment} → ` : ''}{action.params.payment}</dd>
            </div>
          )}
          {action.params.date && (
            <div className="proposal-ledger-row">
              <dt>Tanggal</dt>
              <dd>{targetSale?.date ? `${targetSale.date} → ` : ''}{action.params.date}</dd>
            </div>
          )}
          {targetSale && firstUpd && projectedTotal !== null && action.status === 'pending' && (
            <div className="proposal-ledger-row is-total">
              <dt>Total nota</dt>
              <dd className="num">{formatRupiah(targetSale.total)} → {formatRupiah(Math.max(0, projectedTotal))}</dd>
            </div>
          )}
        </dl>
      )
    }

    if (action.action === 'cancel_sale_item') {
      const targetSale = sales.find((s) => s.id === action.params.saleId)
      const existingItem = targetSale?.items.find((it) => it.productId === action.params.productId)
      const prod = products.find((p) => p.id === action.params.productId)
      const qty = Number(action.params.quantity)
      return (
        <dl className="proposal-ledger">
          <div className="proposal-ledger-row">
            <dt>Nota</dt>
            <dd><code>{action.params.saleId}</code></dd>
          </div>
          <div className="proposal-ledger-row">
            <dt>Produk</dt>
            <dd>{prod ? prod.name : action.params.productId} (−{qty} unit)</dd>
          </div>
          {existingItem && (
            <div className="proposal-ledger-row is-total">
              <dt>Pengembalian</dt>
              <dd className="num is-negative">−{formatRupiah(existingItem.price * qty)}</dd>
            </div>
          )}
        </dl>
      )
    }

    if (action.action === 'update_expense' || action.action === 'delete_expense') {
      const exp = expenses.find((e) => e.id === action.params.expenseId)
      return (
        <dl className="proposal-ledger">
          <div className="proposal-ledger-row">
            <dt>Keterangan</dt>
            <dd>{action.params.label ?? exp?.label ?? action.params.expenseId}</dd>
          </div>
          {(action.params.amount !== undefined || exp) && (
            <div className="proposal-ledger-row is-total">
              <dt>Nominal</dt>
              <dd className="num">{formatRupiah(action.params.amount ?? exp?.amount ?? 0)}</dd>
            </div>
          )}
          {action.params.date && (
            <div className="proposal-ledger-row">
              <dt>Tanggal</dt>
              <dd>{action.params.date}</dd>
            </div>
          )}
        </dl>
      )
    }

    if (action.action === 'add_product' && action.params.product) {
      const np = action.params.product
      return (
        <dl className="proposal-ledger">
          <div className="proposal-ledger-row">
            <dt>Nama produk</dt>
            <dd>{np.name}</dd>
          </div>
          <div className="proposal-ledger-row">
            <dt>Barcode</dt>
            <dd><code>{np.barcode}</code></dd>
          </div>
          <div className="proposal-ledger-row">
            <dt>Stok awal</dt>
            <dd className="num">{np.stock} unit</dd>
          </div>
          <div className="proposal-ledger-row is-total">
            <dt>Harga jual</dt>
            <dd className="num">{formatRupiah(np.price)}</dd>
          </div>
        </dl>
      )
    }

    if (action.action === 'update_product' || action.action === 'toggle_product_active' || action.action === 'delete_product') {
      const prod = products.find((p) => p.id === action.params.productId)
      const upd = action.params.updates || {}
      return (
        <dl className="proposal-ledger">
          <div className="proposal-ledger-row">
            <dt>Produk</dt>
            <dd>{prod ? prod.name : action.params.productId}</dd>
          </div>
          {action.action === 'toggle_product_active' && (
            <div className="proposal-ledger-row">
              <dt>Status</dt>
              <dd>{action.params.active ? 'Aktif di kasir' : 'Nonaktif (disembunyikan)'}</dd>
            </div>
          )}
          {upd.name !== undefined && (
            <div className="proposal-ledger-row">
              <dt>Nama baru</dt>
              <dd>{upd.name}</dd>
            </div>
          )}
          {upd.barcode !== undefined && (
            <div className="proposal-ledger-row">
              <dt>Barcode baru</dt>
              <dd><code>{upd.barcode}</code></dd>
            </div>
          )}
          {upd.price !== undefined && (
            <div className="proposal-ledger-row">
              <dt>Harga baru</dt>
              <dd className="num">{formatRupiah(upd.price)}</dd>
            </div>
          )}
          {upd.stock !== undefined && (
            <div className="proposal-ledger-row">
              <dt>Stok baru</dt>
              <dd className="num">{upd.stock} unit</dd>
            </div>
          )}
        </dl>
      )
    }

    if (action.action === 'update_profile' && action.params.updates) {
      const profileLabels: Record<string, string> = {
        unitName: 'Nama unit usaha',
        schoolName: 'Nama sekolah',
        foundationName: 'Yayasan',
        address: 'Alamat',
        phone: 'Telepon',
        email: 'Email',
        website: 'Website',
        openingCash: 'Modal kas awal',
        costRatioPercent: 'Rasio HPP',
      }
      const entries = Object.entries(action.params.updates)
      return (
        <dl className="proposal-ledger">
          {entries.map(([key, value]) => (
            <div key={key} className="proposal-ledger-row">
              <dt>{profileLabels[key] || key}</dt>
              <dd className={key === 'openingCash' || key === 'costRatioPercent' ? 'num' : undefined}>
                {key === 'openingCash' ? formatRupiah(Number(value)) : key === 'costRatioPercent' ? `${value}%` : String(value)}
              </dd>
            </div>
          ))}
        </dl>
      )
    }

    if (action.action === 'reset_finance') {
      return (
        <dl className="proposal-ledger">
          <div className="proposal-ledger-row">
            <dt>Pengembalian stok</dt>
            <dd>{action.params.restoreStock ? 'Kembalikan stok terjual' : 'Pertahankan stok sekarang'}</dd>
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
      {groqEnabled && engineError && (
        <div className="ai-engine-banner" role="alert">
          <Warning size={15} weight="bold" aria-hidden="true" />
          <span className="ai-engine-banner-text">{engineError}</span>
          <button
            type="button"
            className="ai-engine-banner-close"
            aria-label="Tutup peringatan"
            onClick={() => setEngineError(null)}
          >
            <X size={13} weight="bold" aria-hidden="true" />
          </button>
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
                                disabled={!groqEnabled || msgActions.some((a) => applyingIds[a.id])}
                                onClick={() => void handleApplyAllActions(msg.id, msgActions)}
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
                                {applyErrors[action.id] && action.status === 'pending' && (
                                  <p className="proposal-apply-error" role="alert">{applyErrors[action.id]}</p>
                                )}
                              </div>

                              {action.status === 'pending' ? (
                                <div className="proposal-footer-actions ai-action-buttons">
                                  <button
                                    type="button"
                                    className="proposal-btn-dismiss"
                                    disabled={Boolean(applyingIds[action.id])}
                                    onClick={() => handleRejectAction(msg.id, action.id)}
                                  >
                                    Batalkan
                                  </button>
                                  <button
                                    type="button"
                                    className="proposal-btn-apply"
                                    disabled={!groqEnabled || Boolean(applyingIds[action.id])}
                                    onClick={() => void handleApplyAction(msg.id, action)}
                                  >
                                    <Check size={14} weight="bold" aria-hidden="true" />
                                    <span>{applyingIds[action.id] ? 'Menyimpan...' : 'Terapkan Perubahan'}</span>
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
          <div
            className={`ai-input-bar${!groqEnabled ? ' is-disabled' : ''}`}
            style={{ anchorName: composerAnchorName } as CSSProperties}
          >
            <textarea
              ref={composerRef}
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
            <div className="ai-input-actions">
              {groqEnabled && (
                <AiQuotaWidget
                  quotaStore={quotaStore}
                  defaultModel={GROQ_FALLBACK_CHAIN[0]}
                  contextEstimate={contextEstimate}
                  anchorName={composerAnchorName}
                  onQuotaStoreChange={setQuotaStore}
                  onOpenChange={(nextOpen) => {
                    setQuotaOpen(nextOpen)
                    if (nextOpen) setQuotaStore(loadGroqQuotaStore())
                  }}
                />
              )}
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
