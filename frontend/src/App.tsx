import { MapView, type MapRegion } from '@/components/map/MapView'
import { AppLayout } from './components/layout/AppLayout'
import { Header } from './header/Header'
import { BuildPanel } from './build/BuildPanel'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayersPanel } from './build/LayersPanel'
import { MODES } from './lib/modes'
import type { BBox } from './components/map/BBoxDrawer';
import { buildGraph, cancelJob, getGraph } from './api/graph';
import axios from 'axios';
import { getApiErrorMessage } from './api/errors';
import type { Coordinates, LogisticsEdge, LogisticsGraph, LogisticsNode, TransportMode } from './api/types';
import { UNKNOWN_KIND } from './lib/kinds'
import { computeDisplay } from './lib/display'
import { RightPanel, type RightTab } from "@/components/right-panel/RightPanel";
import type { Place } from './api/geocode';
import { getCurrentUser, logout, type AuthUser } from './api/auth';
import { AuthPage } from './auth/AuthPage';
import { LogoutDialog } from './auth/LogoutDialog'
import { findShortestRoute } from './lib/route'
import { unionBounds } from './lib/geo'
import { Route } from 'lucide-react'
import { Button } from './components/ui/button'

function isUnauthorized(e: unknown): boolean {
  return axios.isAxiosError(e) && e.response?.status === 401
}

function App() {
  const [bbox, setBBox] = useState<BBox | null>(null)
  const [drawMode, setDrawMode] = useState(false)
  const [graph, setGraph] = useState<LogisticsGraph | null>(null)
  const [building, setBuilding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const jobIdRef = useRef<string | null>(null)
  const [visibleModes, setVisibleModes] = useState<Set<TransportMode>>(() => new Set(MODES))
  const [hiddenKinds, setHiddenKinds] = useState<Set<string>>(() => new Set())
  const [showEdges, setShowEdges] = useState(true)
  const [optimization, setOptimization] = useState(100)
  const [builtOptimization, setBuiltOptimization] = useState<number | null>(null)
  const [regions, setRegions] = useState<MapRegion[]>([])
  const regionName = regions.length > 0 ? regions.map((r) => r.name).join(' + ') : undefined
  const [rightOpen, setRightOpen] = useState(false)
  const [rightTab, setRightTab] = useState<RightTab>('statistics')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [focusPoint, setFocusPoint] = useState<Coordinates | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [logoutOpen, setLogoutOpen] = useState(false)

  const [startId, setStartId] = useState<string | null>(null)
  const [endId, setEndId] = useState<string | null>(null)

  const resetRoute = useCallback(() => {
    setStartId(null)
    setEndId(null)
  }, [])

  const route = useMemo(() => {
    if (!graph || startId === null || endId === null) return null
    return findShortestRoute(graph, startId, endId)
  }, [graph, startId, endId])

  const routeMode = rightOpen && rightTab === 'route'

  const routeEdges = useMemo(() => {
    if (!graph || !route) return []

    const ids = new Set(route.segments.map((segment) => segment.edgeId))
    return graph.edges.filter((edge) => ids.has(edge.id))
  }, [graph, route])

  useEffect(() => {
    let cancelled = false

    getCurrentUser()
      .then((current) => { if (!cancelled) setUser(current) })
      .catch(() => { if (!cancelled) setUser(null) })

    return () => { cancelled = true }
  }, [])


  const toggleMode = useCallback((mode: TransportMode) => {
    setVisibleModes((prev) => {
      const next = new Set(prev)
      if (next.has(mode)) next.delete(mode)
      else next.add(mode)
      return next
    })
  }, [])

  const toggleKind = useCallback((kind: string) => {
    setHiddenKinds((prev) => {
      const next = new Set(prev)
      if (next.has(kind)) next.delete(kind)
      else next.add(kind)
      return next
    })
  }, [])

  const kindCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const node of graph?.nodes ?? []) {
      const kind = node.kind ?? UNKNOWN_KIND
      counts.set(kind, (counts.get(kind) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [graph])

  const modeCounts = useMemo(() => {
    const counts = { rail: 0, sea: 0, river: 0 } as Record<TransportMode, number>
    for (const node of graph?.nodes ?? []) {
      for (const m of node.modes) if (m in counts) counts[m]++
    }
    return counts
  }, [graph])

  const display = useMemo(
    () => graph ? computeDisplay(graph, visibleModes, hiddenKinds, showEdges) : null,
    [graph, visibleModes, hiddenKinds, showEdges],
  )

  const displayNodes: LogisticsNode[] = display?.nodes ?? []
  const displayEdges: LogisticsEdge[] = display?.edges ?? []



  async function handleBuild() {
    if (!bbox) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    jobIdRef.current = null


    setBuilding(true)
        resetRoute()
    setError(null)
    setSelectedNodeId(null)
    setBuiltOptimization(optimization)

    try {
      const graphId = await buildGraph(bbox, optimization, controller.signal, (jobId) => { jobIdRef.current = jobId })
      setGraph(await getGraph(graphId, controller.signal))
      setRightTab('statistics')
      setRightOpen(true)
    }
    catch (e) {
      if (axios.isCancel(e) || (e instanceof DOMException && e.name === 'AbortError')) return
      if (isUnauthorized(e)) {
        setUser(null)
        setAuthOpen(true)
      }
      setError(e instanceof Error && !axios.isAxiosError(e) ? e.message : getApiErrorMessage(e))
    } finally {
      if (abortRef.current === controller) setBuilding(false)
    }
  }

  const handleCancelBuild = useCallback(() => {
    const jobId = jobIdRef.current
    jobIdRef.current = null
    abortRef.current?.abort()
    abortRef.current = null
    setBuilding(false)
    if (!jobId) return
    cancelJob(jobId).catch((e) => {
      if (axios.isAxiosError(e) && e.response?.status === 409) return
      setError(getApiErrorMessage(e))
    })
  }, [])

  const resetResult = useCallback(() => {
    handleCancelBuild()
    setGraph(null)
    setError(null)
    setSelectedNodeId(null)
    setBuiltOptimization(null)
  }, [handleCancelBuild])

  const handleDrawn = useCallback((b: BBox) => {
    resetResult()
    setBBox(b)
    setRegions([])
    setDrawMode(false)
  }, [resetResult])
  const cancelDraw = useCallback(() => setDrawMode(false), [])

  const applyRegions = useCallback((next: MapRegion[]) => {
    resetResult()
    setRegions(next)
    setBBox(next.length > 0 ? unionBounds(next.map((r) => r.bounds)) : null)
  }, [resetResult])

  const handleSelectPlace = useCallback((p: Place, additive = false) => {
    const picked: MapRegion = { id: String(p.id), name: p.name.split(',')[0], geometry: p.geometry, bounds: p.bounds }
    if (!additive) return applyRegions([picked])
    const exists = regions.some((r) => r.id === picked.id)
    applyRegions(exists ? regions.filter((r) => r.id !== picked.id) : [...regions, picked])
  }, [regions, applyRegions])

  const handleRemoveRegion = useCallback((id: string) => {
    applyRegions(regions.filter((r) => r.id !== id))
  }, [regions, applyRegions])

  const handleSelectNode = useCallback((id: string) => {
    setSelectedNodeId(id)
    setRightTab('node')
    setRightOpen(true)
  }, [])

  function handleMapNodeClick(id: string) {
    if (drawMode || building) return

    if (!rightOpen || rightTab !== 'route') {
      handleSelectNode(id)
      return
    }

    if (startId === null) {
      setStartId(id)
      return
    }

    if (endId === null) {
      if (id !== startId) setEndId(id)
      return
    }

    setStartId(id)
    setEndId(null)
  }


  const handleFocusNode = useCallback((id: string) => {
    handleSelectNode(id)
    const node = graph?.nodes.find((n) => n.id === id)
    if (node) setFocusPoint({ ...node.coordinates })
  }, [graph, handleSelectNode])

  const handleAuthSuccess = useCallback((next: AuthUser) => {
    setUser(next)
    setAuthOpen(false)
  }, [])

  const closeAuth = useCallback(() => setAuthOpen(false), [])

  const handleLogout = useCallback(() => {
    logout().finally(() => setUser(null))
  }, [])

  return (<>
    <AppLayout
      rightOpen={rightOpen}
      onRightOpenChange={setRightOpen}
      header={<Header graphId={graph?.id} regionName={regionName} user={user} onLogin={() => setAuthOpen(true)} onLogout={() => setLogoutOpen(true)} />}
      left={
        <>
          <BuildPanel
            bbox={bbox}
            regionName={regionName}
            regions={regions}
            onRemoveRegion={handleRemoveRegion}
            drawMode={drawMode}
            building={building}
            error={error}
            optimization={optimization}
            optimizationStale={graph != null && builtOptimization !== null && optimization !== builtOptimization}
            onOptimizationChange={setOptimization}
            onToggleDraw={() => setDrawMode((v) => !v)}
            onClearBBox={() => { resetResult(); setBBox(null); setRegions([]) }}
            onSelectPlace={handleSelectPlace}
            onBuild={handleBuild}
            onCancelBuild={handleCancelBuild}
          />
          {graph && (
            <div className="border-t px-4 py-4">
              <Button
                variant={routeMode ? 'default' : 'outline'}
                className="h-10 w-full"
                disabled={building || drawMode}
                onClick={() => {
                  resetRoute()
                  setRightTab('route')
                  setRightOpen(true)
                }}
              >
                <Route data-icon="inline-start" />
                {routeMode && startId !== null ? 'Новый маршрут' : 'Построить маршрут'}
              </Button>
            </div>
          )}
          {graph && (
            <LayersPanel
              visibleModes={visibleModes}
              counts={modeCounts}
              onToggleMode={toggleMode}
              kindCounts={kindCounts}
              hiddenKinds={hiddenKinds}
              onToggleKind={toggleKind}
              showEdges={showEdges}
              onShowEdgesChange={setShowEdges}
            />
          )}
        </>
      }
      right={
        <RightPanel
          graph={graph}
          activeTab={rightTab}
          onTabChange={setRightTab}
          selectedNodeId={selectedNodeId}
          onSelectNode={handleFocusNode}
          startId={startId}
          endId={endId}
          route={route}
          onResetRoute={resetRoute}
        />
      }
    >
      <MapView
        bbox={bbox}
        graph={graph}
        nodes={displayNodes}
        edges={displayEdges}
        routeEdges={routeMode ? routeEdges : []}
        drawMode={drawMode}
        building={building}
        onDrawn={handleDrawn}
        onDrawCancel={cancelDraw}
        regions={regions}
        onSelectPlace={handleSelectPlace}
        selectedNodeId={routeMode ? endId ?? startId : selectedNodeId}
        onSelectNode={handleMapNodeClick}
        focusPoint={focusPoint}
      />


    </AppLayout>
    {authOpen && <AuthPage onSuccess={handleAuthSuccess} onClose={closeAuth} />}
    <LogoutDialog
      open={logoutOpen}
      onClose={() => setLogoutOpen(false)}
      onConfirm={() => {
        setLogoutOpen(false)
        handleLogout()
      }}
    />
  </>
  )
}

export default App
