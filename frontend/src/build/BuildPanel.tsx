import { useState, type FormEvent } from "react";
import { localRegion } from '@/lib/localRegion'
import { searchPlaces, type Place } from "@/api/geocode";
import type { RegionPreset } from '@/api/types'
import type { BBox } from "@/components/map/BBoxDrawer";
import type { MapRegion } from "@/components/map/MapView";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowDownUp, ArrowRight, ClipboardList, Loader2, MapPin, MapPinned, MousePointerSquareDashed, Network, Route, Search, X } from "lucide-react"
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
    { value: 75, label: 'По умолчанию', hint: 'Грузовые объекты, станции, остановочные пункты, порты и пристани' },
    { value: 100, label: 'Только грузовые', hint: 'Объекты с подтверждёнными грузовыми операциями' },
    { value: 50, label: 'Средняя', hint: 'Дополнительно парки и объекты без названия' },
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
    onPickRegions: () => void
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
export function BuildPanel({ bbox, regionName, regions, onRemoveRegion, drawMode, building, error, optimization, optimizationStale, onOptimizationChange, onPickRegions, onToggleDraw, onClearBBox, onBuild, onCancelBuild, onSelectPlace, presets, selectedPresetIds, onTogglePreset, starterId, onOpenStarter }: BuildPanelProps) {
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
            const preset = localRegion(clean, presets ?? [])
            const found = preset ? [preset] : await searchPlaces(clean)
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
                        <h2 id="starter-heading" className="text-lg font-medium">Спланируйте перевозку</h2>
                        <p className="text-sm text-muted-foreground">Учебные сценарии для логиста</p>
                    </div>
                    <ul className="divide-y border-y">
                        {starterScenarios.map(scenario => {
                            const Icon = scenarioIcons[scenario.id]
                            return (
                                <li key={scenario.id}>
                                    <button type="button" aria-current={starterId === scenario.id ? 'true' : undefined}
                                        className="flex min-h-16 w-full items-center gap-2 border-s-2 border-transparent px-2 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-current:border-s-primary aria-current:bg-muted motion-reduce:transition-none"
                                        onClick={() => onOpenStarter(scenario)}>
                                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-medium leading-5">{scenario.title}</span>
                                            <span className="block text-xs leading-4 text-muted-foreground">{scenario.description}</span>
                                        </span>
                                        <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                </section>
            )}

            <div className="flex flex-col gap-1 px-4 pt-4">
                <h2 className="text-lg font-medium">Анализ территории</h2>
                <p className="text-sm text-muted-foreground">
                    Выберите регионы или выделите область на карте
                </p>
            </div>

            <div className="flex flex-col p-4 gap-4">
                <div className="flex flex-col gap-2">
                    <Button className="h-10" variant={bbox ? 'outline' : 'default'} disabled={building || drawMode} onClick={onPickRegions}>
                        <MapPinned data-icon="inline-start" />
                        Выбрать регионы на карте
                    </Button>
                    <details className="rounded-md border px-3 py-2 text-sm">
                        <summary className="cursor-pointer font-medium">Готовые регионы</summary>
                        <fieldset className="mt-2 flex flex-col gap-2" disabled={building || drawMode} aria-label="Готовые регионы">
                            {presets?.map(({ id, name }) => (
                                <label key={id} className="flex cursor-pointer items-start gap-2">
                                    <input type="checkbox" className="mt-1 accent-signal" checked={selectedPresetIds.includes(id)} onChange={() => onTogglePreset(id)} />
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
                            className="h-10 min-w-0 flex-1" placeholder="Название региона" aria-label="Название региона" />
                        <Button
                            type="submit"
                            size="icon"
                            variant="outline"
                            className="size-10 shrink-0"
                            aria-busy={searching}
                            aria-label="Найти регион"
                        >
                            {searching ? <Loader2 className="motion-safe:animate-spin" /> : <Search />}
                        </Button>
                    </form>

                    {searchError && <p className="text-xs text-destructive" role="alert">{searchError}</p>}

                    {places.map((place) => (
                        <button
                            key={place.id}
                            type="button"
                            className="rounded-md border p-2 text-left text-sm hover:bg-muted"
                            onClick={() => { onSelectPlace(place); setPlaces([]) }}
                        >
                            {place.name}
                        </button>
                    ))}

                    <Button
                        variant={drawMode ? "default" : "secondary"}
                        className="h-10"
                        disabled={building}
                        onClick={onToggleDraw}
                    >
                        <MousePointerSquareDashed data-icon="inline-start" />
                        {drawMode ? 'Отменить выделение' : 'Выделить прямоугольник'}
                    </Button>

                    {bbox && (
                        <div className="flex flex-col gap-3 pt-2">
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
                    <Button className="h-11 flex-1 disabled:border-border disabled:bg-card disabled:text-muted-foreground disabled:opacity-100" disabled={!bbox || building} onClick={onBuild}>
                        {building
                            ? <Loader2 data-icon="inline-start" className="motion-safe:animate-spin" />
                            : <Network data-icon="inline-start" />}
                        {building ? 'Строим граф…' : selectedPresetIds.length > 1 ? 'Анализировать связи' : 'Построить граф'}
                    </Button>
                    {building && (
                        <Button
                            variant="secondary"
                            className="h-11"
                            onClick={onCancelBuild}
                        >
                            Отменить
                        </Button>
                    )}
                </div>

                {building && (
                    <p className="text-xs text-muted-foreground" role="status">
                        Строим сеть и рассчитываем связи. Для территорий вне локальных данных потребуется ответ Overpass.
                    </p>
                )}

                {error && (
                    <p className="text-sm text-destructive" role="alert">{error}</p>
                )}
            </div>
        </div>
    )
}
