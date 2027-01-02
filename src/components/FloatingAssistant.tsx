import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Broom, Sparkle, X } from '@phosphor-icons/react'
import '../globaliti-assistant.css'

export default function FloatingAssistant({
  children,
  onClearChat,
  enabled = true,
  disabledHint = 'Atur kunci API Groq di Pengaturan untuk mengaktifkan asisten AI.',
}: {
  children: ReactNode
  onClearChat?: () => void
  enabled?: boolean
  disabledHint?: string
}) {
  const [open, setOpen] = useState(false)
  const launcher = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!enabled && open) setOpen(false)
  }, [enabled, open])
  const close = () => {
    setOpen(false)
    launcher.current?.focus()
  }
  const toggle = () => {
    if (!enabled) return
    if (open) return close()
    setOpen(true)
    requestAnimationFrame(() => {
      const list = panel.current?.querySelector<HTMLElement>('.ai-messages-list')
      if (list) list.scrollTop = list.scrollHeight
      panel.current?.querySelector<HTMLInputElement>('input')?.focus()
    })
  }
  return (
    <>
      <div id="assistant-panel" className="assistant-panel" ref={panel} hidden={!open} role="dialog" aria-labelledby="assistant-title" onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          if (event.defaultPrevented || panel.current?.querySelector(':popover-open')) return
          event.stopPropagation()
          close()
        }
      }}>
        <header className="assistant-panel-header">
          <div className="assistant-panel-brand">
            <div className="assistant-panel-avatar">
              <Sparkle size={20} weight="fill" aria-hidden="true" />
            </div>
            <div className="assistant-panel-titles">
              <h2 id="assistant-title">Asisten Globaliti</h2>
              <p>Data toko dan panduan, tanpa pindah halaman.</p>
            </div>
          </div>
          <div className="assistant-panel-header-actions">
            {onClearChat && (
              <button
                type="button"
                aria-label="Bersihkan percakapan"
                title="Bersihkan riwayat percakapan"
                onClick={onClearChat}
              >
                <Broom size={18} />
              </button>
            )}
            <button type="button" aria-label="Tutup asisten" onClick={close}><X size={18} weight="bold" /></button>
          </div>
        </header>
        <p className="assistant-disclaimer">Periksa usulan perubahan sebelum menyetujuinya.</p>
        {children}
      </div>
      <button
        ref={launcher}
        type="button"
        className="assistant-launcher"
        disabled={!enabled}
        title={enabled ? undefined : disabledHint}
        aria-label={open ? 'Tutup percakapan asisten' : 'Buka asisten Globaliti'}
        aria-expanded={open}
        aria-controls="assistant-panel"
        onClick={toggle}
      >
        {open ? <X size={18} weight="bold" aria-hidden="true" /> : <Sparkle size={20} weight="fill" aria-hidden="true" />}
        <span>Asisten AI</span>
      </button>
    </>
  )
}
