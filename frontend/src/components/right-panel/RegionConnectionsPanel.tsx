import type { RegionConnection } from '@/lib/regionConnections'
import { MODE_LABEL } from '@/lib/modes'
import { Button } from '@/components/ui/button'

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

export function RegionConnectionsPanel({ connections, selectedId, onChange }: {
    connections: RegionConnection[]
    selectedId: string | null
    onChange: (id: string | null) => void
}) {
    return (
        <section className="flex flex-col gap-3">
            <h2 className="font-semibold">Прямые связи между регионами</h2>
            {connections.length > 0 && <p className="text-sm text-muted-foreground">
                Выберите направление, чтобы оставить на карте только его связи. Для выбора по расстоянию нажмите «Сравнить связи на карте».
            </p>}
            {selectedId && <Button variant="outline" onClick={() => onChange(null)}>Показать весь граф</Button>}
            {connections.length === 0 && (
                <p className="text-sm text-muted-foreground">Прямых связей для выбранных видов транспорта нет. Чтобы проверить путь через промежуточные станции, откройте «Маршрут».</p>
            )}
            <ul className="flex flex-col gap-2">
                {connections.map(({ id, label, edges }) => (
                    <li key={id}>
                        <button
                            type="button"
                            aria-pressed={selectedId === id}
                            className="flex w-full flex-col gap-1 rounded-md border p-3 text-left text-sm hover:bg-muted aria-pressed:border-primary"
                            onClick={() => onChange(selectedId === id ? null : id)}
                        >
                            <span className="font-medium">{label}</span>
                            <span className="text-muted-foreground">
                                {[...new Set(edges.map(({ mode }) => MODE_LABEL[mode]))].join(', ')}
                                {' · Связей '}{number.format(edges.length)}
                                {' · от '}{number.format(Math.min(...edges.map(edge => edge.distance_km)))} км
                            </span>
                            <span className="text-xs text-muted-foreground">
                                Суммарная длина · {number.format(edges.reduce((sum, edge) => sum + edge.distance_km, 0))} км
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    )
}
