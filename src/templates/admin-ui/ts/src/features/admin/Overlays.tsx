import { useEffect, useRef, useState, useId } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { card, button, primary, useLabels } from './navigation.js'

export function Denied() {
  const t = useLabels()
  return (
    <section className={card + ' mx-auto my-8 max-w-xl'} role="alert">
      <h1 className="mt-0 text-3xl tracking-tight">{t('deniedTitle')}</h1>
      <p className="mb-6 text-muted">{t('denied')}</p>
      <Link className={primary} to="/app">
        {t('back')}
      </Link>
    </section>
  )
}

export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const t = useLabels()
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onCancel={close}
      className={
        card + ' box-border w-[calc(100%-2rem)] max-w-md text-heading backdrop:bg-black/60'
      }
    >
      <h2 className="mt-0 text-xl" id={id}>
        {title}
      </h2>
      {children}
      <div className="mt-4 text-right">
        <button
          className={button}
          onClick={() => {
            dialog.current?.close()
            close()
          }}
        >
          {t('dismiss')}
        </button>
      </div>
    </dialog>
  )
}

export function Notice({
  children,
  error = false,
  close,
}: {
  children: ReactNode
  error?: boolean
  close: () => void
}) {
  const t = useLabels()
  useEffect(() => {
    if (error) return
    const timer = globalThis.setTimeout(close, 4000)
    return () => globalThis.clearTimeout(timer)
  }, [close, error])
  return (
    <div
      className={
        card +
        ' fixed inset-x-3 bottom-4 z-50 flex items-center gap-3 p-3! text-sm text-heading shadow-lg sm:left-auto sm:right-6 sm:max-w-sm'
      }
      role={error ? 'alert' : 'status'}
    >
      <span aria-hidden="true" className={error ? 'text-xl text-rose-500' : 'text-xl text-accent'}>
        {error ? '⚠' : '✓'}
      </span>
      <div className="flex-1">{children}</div>
      <button className={button + ' border-transparent!'} aria-label={t('dismiss')} onClick={close}>
        ×
      </button>
    </div>
  )
}

// Native popovers render in the top layer, outside table clipping and layout.
export function Actions({ name, children }: { name: string; children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  const [unavailable, setUnavailable] = useState(false)
  const [open, setOpen] = useState(false)
  const t = useLabels()
  const label = t('actions') + ' · ' + name
  useEffect(() => {
    const node = panel.current
    const anchor = trigger.current
    if (!open || !node || !anchor) return
    function position() {
      if (!node || !anchor) return
      if (node.querySelector('[data-unavailable]')) {
        node.hidePopover()
        anchor.focus({ preventScroll: true })
        setUnavailable(true)
        return
      }
      const rect = anchor.getBoundingClientRect()
      const { innerWidth: w, innerHeight: h } = globalThis
      node.style.left =
        Math.max(8, Math.min(rect.right - node.offsetWidth, w - node.offsetWidth - 8)) + 'px'
      const top =
        rect.bottom + 6 + node.offsetHeight < h - 8
          ? rect.bottom + 6
          : rect.top - 6 - node.offsetHeight
      node.style.top = Math.max(8, Math.min(top, h - node.offsetHeight - 8)) + 'px'
      if (document.activeElement === anchor || document.activeElement === node)
        (node.querySelector<HTMLElement>('button:not(:disabled),a') ?? node).focus({
          preventScroll: true,
        })
    }
    node.focus({ preventScroll: true })
    position()
    const observer = new globalThis.ResizeObserver(position)
    observer.observe(node)
    globalThis.addEventListener('resize', position)
    globalThis.addEventListener('scroll', position, true)
    return () => {
      observer.disconnect()
      globalThis.removeEventListener('resize', position)
      globalThis.removeEventListener('scroll', position, true)
    }
  }, [open])
  return (
    <>
      {unavailable && (
        <Notice error close={() => setUnavailable(false)}>
          {label} · {t('locked')}
        </Notice>
      )}
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        popoverTargetAction="toggle"
        aria-controls={id}
        onClick={() => setUnavailable(false)}
        aria-expanded={open}
        aria-label={label}
        className={button + ' border-transparent!'}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) panel.current?.hidePopover()
          if (e.key === 'Tab' && e.shiftKey && open) panel.current?.hidePopover()
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            if (open) panel.current?.querySelector<HTMLElement>('button:not(:disabled),a')?.focus()
            else panel.current?.showPopover()
          }
        }}
      >
        •••
      </button>
      <div
        id={id}
        ref={panel}
        popover="auto"
        tabIndex={-1}
        role="group"
        aria-label={label}
        className="outline-none fixed inset-auto m-0 box-border max-h-[calc(100dvh-16px)] w-max max-w-[calc(100vw-16px)] overflow-auto rounded-xl border border-solid border-line bg-panel p-2 text-left text-sm text-heading shadow-xl [&:popover-open]:grid [&_button]:justify-start [&_button]:border-transparent! [&_a]:block [&_a]:rounded-lg [&_a]:px-3 [&_a]:py-3 [&_a:hover]:bg-hero"
        onToggle={(e) => setOpen(e.currentTarget.matches(':popover-open'))}
        onClickCapture={(e) => {
          if ((e.target as Element).closest('button,a')) {
            panel.current?.hidePopover()
            trigger.current?.focus({ preventScroll: true })
          }
        }}
        onBlur={(e) => {
          // Let the native trigger toggle once, after pointer focus moves to it.
          if (
            e.relatedTarget &&
            e.relatedTarget !== trigger.current &&
            !e.currentTarget.contains(e.relatedTarget)
          )
            e.currentTarget.hidePopover()
        }}
        onKeyDown={(e) => {
          const items = [
            ...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a'),
          ]
          if (e.key === 'Escape') {
            e.currentTarget.hidePopover()
            trigger.current?.focus()
            return
          }
          if (!items.length || !['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
          e.preventDefault()
          const next =
            items.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowUp' ? -1 : 1)
          items[
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? items.length - 1
                : (next + items.length) % items.length
          ].focus()
        }}
      >
        {open && children}
      </div>
    </>
  )
}
