import { useState, type FormEvent } from "react";
import { searchPlaces, type Place } from "@/api/geocode";
import type { RegionPreset } from '@/api/types'
import type { BBox } from "@/components/map/BBoxDrawer";
import type { MapRegion } from "@/components/map/MapView";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowDownUp, ArrowRight, ClipboardList, Loader2, MapPin, MousePointerSquareDashed, Network, Route, Search, X } from "lucide-react"
import { starterScenarios, type StarterScenario } from '@/lib/starterScenarios'

const KM_PER_DEGREE = 111.32

function bboxSizeKm(b: BBox) {
    const midLat = ((b.north + b.south) / 2) * Math.PI / 180
    return {
        width: (b.east - b.west) * KM_PER_DEGREE * Math.cos(midLat),
        height: (b.north - b.south) * KM_PER_DEGREE,
    }
}

const formatKm = (v: number) => Math.round(v).toLocaleString('ru-RU')

function formatRange(from: number, to: number, positive: string, negative: string) {
    const deg = (v: number) => `${Math.abs(v).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}°`
    if ((from >= 0) === (to >= 0)) return `${deg(from)} – ${deg(to)} ${from >= 0 ? positive : negative}`
    return `${deg(from)} ${from >= 0 ? positive : negative} – ${deg(to)} ${to >= 0 ? positive : negative}`
}

const OPTIMIZATION_PRESETS = [
    { value: 100, label: 'По умолчанию', hint: 'Только подтверждённые грузовые объекты' },
    { value: 50, label: 'Средняя', hint: 'Плюс станции и порты без подтверждения грузового профиля' },
    { value: 0, label: 'Минимальная', hint: 'Все транспортные объекты, включая закрытые и не-грузовые' },
]

const scenarioIcons = { compare: Route, return: ArrowDownUp, quote: ClipboardList }

type BuildPanelProps = {
    bbox: BBox | null
    regionName?: string
    regions: MapRegion[]
    onRemoveRegion: (id: string) => void
    drawMode: boolean
    building: boolean
    error: string | null
    optimization: number
    optimizationStale: boolean
    onOptimizationChange: (value: number) => void
    onToggleDraw: () => void
    onClearBBox: () => void
    onBuild: () => void
    onCancelBuild: () => void
    onSelectPlace: (p: Place) => void
    presets: RegionPreset[] | null
    selectedPresetIds: string[]
    onTogglePreset: (id: string) => void
    starterId?: StarterScenario['id']
    onOpenStarter?: (scenario: StarterScenario) => void
}
export function BuildPanel({ bbox, regionName, regions, onRemoveRegion, drawMode, building, error, optimization, optimizationStale, onOptimizationChange, onToggleDraw, onClearBBox, onBuild, onCancelBuild, onSelectPlace, presets, selectedPresetIds, onTogglePreset, starterId, onOpenStarter }: BuildPanelProps) {
    const [query, setQuery] = useState('')
    const [places, setPlaces] = useState<Place[]>([])
    const [searching, setSearching] = useState(false)
    const [searchError, setSearchError] = useState<string | null>(null)



    async function handleSearch(event: FormEvent) {
        event.preventDefault()
        const clean = query.trim()
        if (!clean || searching) return
        setSearching(true)
        setSearchError(null)
        setPlaces([])

        try {
            const found = await searchPlaces(clean)
            setPlaces(found)
            if (found.length === 0) setSearchError('Ничего не найдено')
        } catch (e) {
            setSearchError(e instanceof Error ? e.message : 'Ошибка поиска')
        } finally {
            setSearching(false)
        }
    }



    return (
        <div>
            {onOpenStarter && (
                <section className="space-y-3 border-b bg-card p-4" aria-labelledby="starter-heading">
                    <div className="space-y-1">
                        <h2 id="starter-heading" className="text-base font-semibold tracking-tight">Спланируйте перевозку</h2>
                        <p className="text-sm text-muted-foreground">Выберите готовый пример на учебных данных.</p>
                    </div>
                    <ul className="space-y-2">
                        {starterScenarios.map(scenario => {
                            const Icon = scenarioIcons[scenario.id]
                            return (
                                <li key={scenario.id}>
                                    <button type="button" aria-current={starterId === scenario.id ? 'true' : undefined}
                                        className="group flex w-full items-center gap-2.5 rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-current:border-primary"
                                        onClick={() => onOpenStarter(scenario)}>
                                        <span className="grid size-8 shrink-0 place-items-center rounded-md border text-primary">
                                            <Icon className="size-4" aria-hidden="true" />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-semibold leading-snug">{scenario.title}</span>
                                            <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{scenario.description}</span>
                                        </span>
                                        <ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                </section>
            )}

            <div className="flex flex-col gap-1.5 border-b px-4 py-4">
                <h2 className="text-base font-semibold tracking-tight">Анализ территории</h2>
                <p className="text-sm text-muted-foreground">
                    Выберите регионы или задайте границы области анализа.
                </p>
            </div>

            <div className="flex flex-col p-4 gap-4">
                <div className="flex flex-col gap-2">
                    <details className="rounded-md border px-3 py-2 text-sm">
                        <summary className="cursor-pointer font-medium">Готовые регионы</summary>
                        <fieldset className="mt-2 flex flex-col gap-2" disabled={building || drawMode} aria-label="Готовые регионы">
                            {presets?.map(({ id, name }) => (
                                <label key={id} className="flex cursor-pointer items-start gap-2">
                                    <input type="checkbox" className="mt-1 accent-primary" checked={selectedPresetIds.includes(id)} onChange={() => onTogglePreset(id)} />
                                    {name}
                                </label>
                            ))}
                            {!presets?.length && (
                                <p className="text-muted-foreground">{presets === null ? 'Загружаем регионы…' : 'Список регионов недоступен.'}</p>
                            )}
                        </fieldset>
                    </details>

                    <form onSubmit={handleSearch} className="flex gap-2">
                        <Input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            className="h-10 flex-1" placeholder="Введите регион" />
                        <Button
                            type="submit"
                            size="icon"
                            variant={searching ? "secondary" : "default"}
                            className="relative size-10 shrink-0 duration-300"
                            aria-busy={searching}
                            aria-label="Найти регион"
                        >
                            <Search className={`absolute transition-all duration-200 ${searching ? 'scale-50 opacity-0' : 'scale-100 opacity-100'}`} />
                            <Loader2 className={`absolute animate-spin transition-opacity duration-200 ${searching ? 'opacity-100' : 'opacity-0'}`} />
                        </Button>
                    </form>

                    {searchError && <p className="animate-in fade-in duration-200 text-xs text-destructive" role="alert">{searchError}</p>}

                    {places.map((place, i) => (
                        <button
                            key={place.id}
                            type="button"
                            style={{ animationDelay: `${i * 40}ms` }}
                            className="animate-in fade-in slide-in-from-top-1 duration-200 [animation-fill-mode:both] rounded-md border p-2 text-left text-sm transition-colors hover:bg-muted"
                            onClick={() => { onSelectPlace(place); setPlaces([]) }}
                        >
                            {place.name}
                        </button>
                    ))}

                    <Button
                        variant={drawMode ? "default" : "secondary"}
                        className="h-10"
                        onClick={onToggleDraw}
                    >
                        <MousePointerSquareDashed data-icon="inline-start" />
                        {drawMode ? 'Отменить выделение' : 'или выделите область на карте'}
                    </Button>

                    <p className="text-xs text-muted-foreground">
                        Ctrl + щелчок по региону на карте добавляет его к выбранным.
                    </p>

                    {bbox && (
                        <div className="animate-in fade-in slide-in-from-top-1 duration-200 flex flex-col gap-3 pt-2">
                            <div className="flex items-center gap-2">
                                <MapPin className="size-4 shrink-0 text-primary" />
                                <p className="min-w-0 flex-1 truncate font-medium" title={regionName}>
                                    {regions.length > 1 ? `Регионов: ${regions.length}` : regionName ?? 'Выделенная область'}
                                </p>
                                <Button variant="ghost" size="icon" className="size-7" aria-label="Сбросить область" onClick={onClearBBox}>
                                    <X />
                                </Button>
                            </div>
                            {regions.length > 1 && (
                                <ul className="flex flex-wrap gap-1.5">
                                    {regions.map((r) => (
                                        <li key={r.id} className="animate-in fade-in duration-200 inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2.5 text-xs">
                                            {r.name}
                                            <button
                                                type="button"
                                                className="rounded-full p-0.5 hover:bg-background disabled:opacity-50"
                                                aria-label={`Убрать регион ${r.name}`}
                                                disabled={building}
                                                onClick={() => onRemoveRegion(r.id)}
                                            >
                                                <X className="size-3" />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                                <dt className="text-muted-foreground">{regionName ? 'Охват' : 'Размер'}</dt>
                                <dd className="tabular-nums">
                                    {formatKm(bboxSizeKm(bbox).width)} × {formatKm(bboxSizeKm(bbox).height)} км
                                </dd>
                                <dt className="text-muted-foreground">Широта</dt>
                                <dd className="tabular-nums">{formatRange(bbox.south, bbox.north, 'с. ш.', 'ю. ш.')}</dd>
                                <dt className="text-muted-foreground">Долгота</dt>
                                <dd className="tabular-nums">{formatRange(bbox.west, bbox.east, 'в. д.', 'з. д.')}</dd>
                            </dl>
                        </div>
                    )}

                </div>
                <div className="flex flex-col gap-2">
                    <label htmlFor="optimization-mode" className="text-sm font-medium">
                        Степень оптимизации
                    </label>
                    <select
                        id="optimization-mode"
                        value={optimization}
                        onChange={(e) => onOptimizationChange(Number(e.target.value))}
                        disabled={building}
                        className="h-10 w-full rounded-sm border bg-transparent px-2.5 text-sm outline-none transition-colors disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                        aria-label="Степень оптимизации"
                    >
                        {OPTIMIZATION_PRESETS.map((preset) => (
                            <option key={preset.value} value={preset.value}>
                                {preset.label}
                            </option>
                        ))}
                    </select>
                    <p className="text-xs text-muted-foreground">
                        {OPTIMIZATION_PRESETS.find((p) => p.value === optimization)?.hint}
                    </p>
                    {optimizationStale && (
                        <p className="text-xs text-primary" role="status">
                            Режим изменён — постройте граф заново, чтобы он применился.
                        </p>
                    )}
                </div>

                <div className="flex gap-2">
                    <Button className="h-11 flex-1 bg-signal text-signal-foreground hover:bg-signal/85 disabled:border-border disabled:bg-card disabled:text-muted-foreground disabled:opacity-100" disabled={!bbox || building} onClick={onBuild}>
                        {building
                            ? <Loader2 data-icon="inline-start" className="animate-spin" />
                            : <Network data-icon="inline-start" />}
                        {building ? 'Строим граф...' : selectedPresetIds.length > 1 ? 'Анализировать связи' : 'Построить граф'}
                    </Button>
                    {building && (
                        <Button
                            variant="secondary"
                            className="animate-in fade-in slide-in-from-right-2 duration-200 h-12"
                            onClick={onCancelBuild}
                        >
                            Отменить
                        </Button>
                    )}
                </div>

              

                {error && (
                    <p className="text-sm text-destructive" role="alert">{error}</p>
                )}
            </div>
        </div>
    )
}
