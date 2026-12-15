import { useLayoutEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { tourSteps } from '@/lib/tourSteps'
import { Button } from '@/components/ui/button'

type Props = { index: number; onChange: (index: number | null) => void }

export function WorkspaceTour({ index, onChange }: Props) {
    const dialog = useRef<HTMLDialogElement>(null)
    const highlight = useRef<HTMLDivElement>(null)
    const card = useRef<HTMLDivElement>(null)
    const step = tourSteps[index]
    const last = index === tourSteps.length - 1

    useLayoutEffect(() => {
        const modal = dialog.current!
        const panels = document.querySelectorAll<HTMLElement>('.workspace-tools, .workspace-result, .workspace-rail')
        const offsets = Array.from(panels, panel => panel.scrollTop)
        modal.showModal()
        return () => {
            modal.close()
            panels.forEach((panel, i) => { panel.scrollTop = offsets[i] })
        }
    }, [])

    useLayoutEffect(() => {
        const target = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`)
        const frame = highlight.current!
        const panel = card.current!
        function position() {
            target?.scrollIntoView({ block: window.innerWidth < 760 && step.scenario ? 'start' : 'center', inline: 'nearest', behavior: 'instant' })
            const rect = target?.getBoundingClientRect()
            if (!rect) return
            Object.assign(frame.style, {
                left: `${rect.left - 4}px`, top: `${rect.top - 4}px`,
                width: `${rect.width + 8}px`, height: `${rect.height + 8}px`,
            })
            const { innerWidth: w, innerHeight: h } = window
            const width = panel.offsetWidth
            const available = Math.max(rect.top, h - rect.bottom) - 32
            const right = rect.right + width + 32 <= w
            const left = rect.left >= width + 32
            panel.style.maxHeight = `${right || left ? h - 24 : Math.min(h - 24, Math.max(150, available))}px`
            const height = panel.offsetHeight
            const x = right ? rect.right + 20 : left ? rect.left - width - 20 : (w - width) / 2
            const y = right || left ? rect.top + (rect.height - height) / 2
                : rect.top > h - rect.bottom ? rect.top - height - 20 : rect.bottom + 20
            panel.style.left = `${x}px`
            panel.style.top = `${Math.max(12, Math.min(y, h - height - 12))}px`
        }
        panel.scrollTop = 0
        position()
        const observer = new ResizeObserver(position)
        if (target) observer.observe(target)
        observer.observe(panel)
        window.addEventListener('resize', position)
        return () => {
            observer.disconnect()
            window.removeEventListener('resize', position)
        }
    }, [step])

    return (
        <dialog ref={dialog} onCancel={() => onChange(null)} aria-labelledby="tour-heading" aria-describedby="tour-text"
            className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent text-foreground backdrop:bg-transparent">
            <div ref={highlight} className="absolute rounded-lg ring-2 ring-signal shadow-[0_0_0_200vmax_rgba(0,0,0,0.58)]" />
            <div ref={card} className="absolute max-h-[calc(100dvh-24px)] w-[min(352px,calc(100vw-24px))] overflow-auto rounded-2xl bg-card p-4 sm:p-5 shadow-xl">
                <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">Знакомство с сервисом · {index + 1} из {tourSteps.length}</span>
                    <Button variant="ghost" size="icon-sm" aria-label="Закрыть экскурсию" onClick={() => onChange(null)}><X /></Button>
                </div>
                <div className="mt-2 flex gap-1" aria-hidden="true">
                    {tourSteps.map(({ target }, i) => <span key={target} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-signal' : 'bg-muted'}`} />)}
                </div>
                <div aria-live="polite" aria-atomic="true">
                    <h2 id="tour-heading" className="mt-4 text-lg font-semibold">{step.title}</h2>
                    <p id="tour-text" className="mt-2 text-sm leading-5 text-muted-foreground">{step.text}</p>
                </div>
                <div className="sticky -bottom-4 mt-4 flex justify-between bg-card py-2 sm:-bottom-5">
                    <Button variant="ghost" onClick={() => onChange(index ? index - 1 : null)}>
                        {index ? <><ArrowLeft /> Назад</> : 'Пропустить'}
                    </Button>
                    <Button autoFocus onClick={() => onChange(last ? null : index + 1)}>
                        {last ? 'Готово' : <>Далее <ArrowRight /></>}
                    </Button>
                </div>
            </div>
        </dialog>
    )
}
