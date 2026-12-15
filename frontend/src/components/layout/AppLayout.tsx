import type { ReactNode } from 'react'
import { CircleHelp, ChartNoAxesColumnIncreasing, ChevronLeft, ChevronRight, Layers3, Milestone, Map, MapPinned, Route, Waypoints, type LucideIcon } from 'lucide-react'
import './workspace.css'

export type WorkspaceTool = 'map' | 'build' | 'layers' | 'statistics' | 'connections' | 'route' | 'analysis'

const tools: { id: WorkspaceTool; label: string; icon: LucideIcon }[] = [
    { id: 'map', label: 'Карта сети', icon: Map },
    { id: 'build', label: 'Анализ территории', icon: MapPinned },
    { id: 'layers', label: 'Слои карты', icon: Layers3 },
    { id: 'statistics', label: 'Статистика', icon: ChartNoAxesColumnIncreasing },
    { id: 'connections', label: 'Связи регионов', icon: Waypoints },
    { id: 'analysis', label: 'Анализ маршрута', icon: Milestone },
    { id: 'route', label: 'План перевозки', icon: Route },
]

type Props = {
    header: ReactNode
    build: ReactNode
    layers: ReactNode
    right: ReactNode
    leftPanel: 'build' | 'layers' | null
    rightOpen: boolean
    activeTool: WorkspaceTool | null
    hasGraph: boolean
    hasConnections: boolean
    focusedMap: boolean
    canRoute: boolean
    onTour: () => void
    onToolSelect: (tool: WorkspaceTool) => void
    onRightOpenChange: (open: boolean) => void
    children: ReactNode
}

export function AppLayout({
    header, build, layers, right, leftPanel, rightOpen, activeTool,
    hasGraph, hasConnections, focusedMap, canRoute, onTour, onToolSelect, onRightOpenChange, children,
}: Props) {
    return (
        <div className="workspace-shell">
            <header className="workspace-topbar">{header}</header>

            <nav className="workspace-rail" aria-label="Инструменты карты">
                {tools.map(({ id, label, icon: Icon }) => {
                    const disabled = (id === 'layers' && !hasGraph) ||
                        (id === 'analysis' && (!hasGraph || !canRoute)) ||
                        (id === 'connections' && !hasConnections) || (id === 'route' && !canRoute)
                    return (
                        <button
                            type="button"
                            key={id} data-tour={id}
                            className={id === 'statistics' ? 'workspace-rail-button workspace-rail-divider' : 'workspace-rail-button'}
                            title={label}
                            aria-label={label}
                            aria-pressed={id === 'build' || id === 'layers' ? leftPanel === id : activeTool === id}
                            disabled={disabled}
                            onClick={() => onToolSelect(id)}
                        >
                            <Icon size={18} aria-hidden="true" />
                        </button>
                    )
                })}
                <button type="button" className="workspace-rail-button mt-auto mb-3"
                    title="Как пользоваться сервисом" aria-label="Как пользоваться сервисом" onClick={onTour}>
                    <CircleHelp size={18} aria-hidden="true" />
                </button>
            </nav>

            <div className="workspace-surface">
                <aside className="workspace-tools" aria-label="Параметры карты" hidden={!leftPanel}>
                    <div hidden={leftPanel !== 'build'}>{build}</div>
                    <div hidden={leftPanel !== 'layers'}>{layers}</div>
                </aside>

                <main className="workspace-map" aria-label="Карта логистической сети">
                    {children}
                </main>

                <div className="workspace-inspector" data-open={rightOpen}>
                    <button
                        type="button"
                        onClick={() => onRightOpenChange(!rightOpen)}
                        aria-label={rightOpen ? 'Скрыть правую панель' : 'Открыть правую панель'}
                        title={rightOpen ? 'Скрыть правую панель' : 'Открыть правую панель'}
                        aria-expanded={rightOpen}
                        aria-controls="workspace-result"
                        className={focusedMap ? 'hidden' : 'workspace-inspector-toggle'}
                    >
                        {rightOpen ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                    </button>
                    <aside id="workspace-result" className="workspace-result" aria-label="Результаты анализа" hidden={!rightOpen}>
                        {right}
                    </aside>
                </div>
            </div>
        </div>
    )
}
