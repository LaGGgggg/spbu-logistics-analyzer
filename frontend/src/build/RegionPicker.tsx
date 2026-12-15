import { useEffect } from 'react'
import { Check, MapPinned, Network, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MapRegion } from '@/components/map/MapView'

type Props = {
    regions: MapRegion[]
    onChange: (regions: MapRegion[]) => void
    onCancel: () => void
    onFinish: (build: boolean) => void
}

export function RegionPicker({ regions, onChange, onCancel, onFinish }: Props) {
    useEffect(() => {
        function cancel(event: KeyboardEvent) {
            if (event.key === 'Escape' && !event.defaultPrevented) onCancel()
        }
        window.addEventListener('keydown', cancel)
        return () => window.removeEventListener('keydown', cancel)
    }, [onCancel])

    return (
        <section
            aria-label="Выбор регионов на карте"
            className="absolute inset-x-2 bottom-7 z-[1000] mx-auto max-h-[calc(100svh-7rem)] max-w-lg overflow-y-auto rounded-xl border bg-card p-3 text-card-foreground shadow-lg sm:inset-x-14 sm:top-3 sm:bottom-auto sm:p-4"
        >
            <div className="flex items-center gap-2">
                <MapPinned className="size-5 shrink-0" aria-hidden />
                <h2 className="font-semibold">Выбор регионов</h2>
                <span aria-live="polite" aria-atomic className="rounded-md bg-signal px-1.5 text-sm font-semibold tabular-nums text-signal-foreground">
                    <span className="sr-only">Выбрано регионов </span>{regions.length}
                </span>
                <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Отменить выбор регионов" title="Отменить (Esc)" onClick={onCancel}>
                    <X />
                </Button>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
                Клик добавляет регион, повторный клик снимает выбор.
            </p>
            {regions.length > 0 && (
                <ul aria-label="Выбранные регионы" className="mt-3 flex max-h-[15svh] flex-wrap gap-1.5 overflow-y-auto">
                    {regions.map(region => (
                        <li key={region.id} className="min-w-0 max-w-full">
                            <button
                                className="flex min-h-7 max-w-full items-center gap-1.5 rounded-full bg-muted py-1 pr-2 pl-3 text-left text-xs font-medium hover:bg-accent"
                                aria-label={`Убрать регион ${region.name}`}
                                title={region.name}
                                onClick={() => onChange(regions.filter(r => r.id !== region.id))}
                            >
                                <span className="truncate">{region.name}</span>
                                <X className="size-3.5 shrink-0" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button variant="ghost" className="mr-auto h-9 px-1.5" disabled={!regions.length} onClick={() => onChange([])}>Очистить</Button>
                <Button variant="outline" className="h-9" disabled={!regions.length} onClick={() => onFinish(false)}>
                    <Check data-icon="inline-start" /> Готово
                </Button>
                <Button className="h-9 grow sm:grow-0" disabled={!regions.length} onClick={() => onFinish(true)}>
                    <Network data-icon="inline-start" /> Построить граф
                </Button>
            </div>
        </section>
    )
}
