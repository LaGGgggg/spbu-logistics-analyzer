import { MapView, type MapRegion } from '@/components/map/MapView'
import { AppLayout, type WorkspaceTool } from './components/layout/AppLayout'
import { Header } from './header/Header'
import { BuildPanel } from './build/BuildPanel'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayersPanel } from './build/LayersPanel'
import { MODES } from './lib/modes'
import type { BBox } from './components/map/BBoxDrawer';
import { buildGraph, cancelJob, getGraph, getRegionPresets } from './api/graph';
import axios from 'axios';
import { getApiErrorMessage } from './api/errors';
import type { Coordinates, LogisticsEdge, LogisticsGraph, LogisticsNode, RegionPreset, TransportMode } from './api/types';
import { UNKNOWN_KIND } from './lib/kinds'
import { computeDisplay } from './lib/display'
import { RightPanel, type RightTab } from "@/components/right-panel/RightPanel";
import type { Place } from './api/geocode';
import { getCurrentUser, logout, type AuthUser } from './api/auth';
import { AuthPage } from './auth/AuthPage';
import { LogoutDialog } from './auth/LogoutDialog'
import { compareRoutes, type RouteEndpoint, type RouteProfile } from './lib/routePlanner'
import { getRegionConnections, presetGeometry } from './lib/regionConnections'
import { starterGraph, type StarterScenario } from './lib/starterScenarios'
import { MapPinned, Milestone } from 'lucide-react'
import { Button } from './components/ui/button'
import { LinkComparison } from './components/route/LinkComparison'
import { RouteAnalysis } from './components/route/RouteAnalysis'
import { routeGeometry } from './lib/mapRoutes'
import { RegionPicker } from './build/RegionPicker'
import { buildSelection, toggleRegion } from './lib/localRegion'
import { unionBounds } from './lib/geo'

function isUnauthorized(e: unknown): boolean {
  return axios.isAxiosError(e) && e.response?.status === 401
}

function isCompactWorkspace() {
  return window.matchMedia('(max-width: 1023px)').matches
}

function App() {
  const [bbox, setBBox] = useState<BBox | null>(null)
  const [drawMode, setDrawMode] = useState(false)
  const [graph, setGraph] = useState<LogisticsGraph | null>(null)
  const [starter, setStarter] = useState<{ scenario: StarterScenario; version: number } | null>(null)
  const [building, setBuilding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const jobIdRef = useRef<string | null>(null)
  const [visibleModes, setVisibleModes] = useState<Set<TransportMode>>(() => new Set(MODES))
  const [hiddenKinds, setHiddenKinds] = useState<Set<string>>(() => new Set())
  const [showEdges, setShowEdges] = useState(true)
  const [optimization, setOptimization] = useState(75)
  const [builtOptimization, setBuiltOptimization] = useState<number | null>(null)
  const [regions, setRegions] = useState<MapRegion[]>([])
  const [draftRegions, setDraftRegions] = useState<MapRegion[] | null>(null)
  const pickingRegions = draftRegions !== null
  const [analyzing, setAnalyzing] = useState(false)
  const [comparing, setComparing] = useState(false)
  const focusedMap = pickingRegions || analyzing || comparing
  const [presets, setPresets] = useState<RegionPreset[] | null>(null)
  const [chosenIds, setChosenIds] = useState<string[]>([])
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null)
  const [leftPanel, setLeftPanel] = useState<'build' | 'layers' | null>('build')
  const [rightOpen, setRightOpen] = useState(false)
  const [rightTab, setRightTab] = useState<RightTab>('statistics')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [focusPoint, setFocusPoint] = useState<Coordinates | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [logoutOpen, setLogoutOpen] = useState(false)

  const [startId, setStartId] = useState<string | null>(null)
  const [endId, setEndId] = useState<string | null>(null)
  const [routeFitKey, setRouteFitKey] = useState(0)
  const [routeProfile, setRouteProfile] = useState<RouteProfile>('network')
  const [routePicking, setRoutePicking] = useState<RouteEndpoint | null>(null)

  const chosenPresets = useMemo(
    () => (presets ?? []).filter(({ id }) => chosenIds.includes(id)),
    [presets, chosenIds],
  )
  const activeBounds = chosenPresets.length ? unionBounds(chosenPresets.map(({ bounds }) => bounds)) : bbox
  const mapRegions = useMemo(() => chosenPresets.length
    ? chosenPresets.map((preset) => ({ ...preset, buildId: preset.id, geometry: presetGeometry([preset]) }))
    : regions, [chosenPresets, regions])
  const regionName = mapRegions.map(({ name }) => name).join(' + ') || undefined

  const resetRoute = useCallback(() => {
    setStartId(null)
    setEndId(null)
    setRouteProfile('network')
    setRoutePicking(null)
  }, [])

  const routeOptions = useMemo(() => {
    if (!graph || startId === null || endId === null) return []
    return compareRoutes(graph, startId, endId)
  }, [graph, startId, endId])
  const route = routeOptions.find(option => option.id === routeProfile)?.route

  const routeEdges = useMemo(() => {
    if (!graph || !route) return []

    return routeGeometry(graph.edges, route)
  }, [graph, route])

  useEffect(() => {
    let cancelled = false

    getCurrentUser()
      .then((current) => { if (!cancelled) setUser(current) })
      .catch(() => { if (!cancelled) setUser(null) })

    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getRegionPresets(controller.signal)
      .then(setPresets)
      .catch(() => { if (!controller.signal.aborted) setPresets([]) })
    return () => controller.abort()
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
  const connections = useMemo(() => graph ? getRegionConnections(graph, visibleModes) : [], [graph, visibleModes])
  const displayEdges = useMemo(() => {
    const edges: LogisticsEdge[] = display?.edges ?? []
    if (!rightOpen || rightTab !== 'connections' || !selectedConnectionId) return edges
    const ids = new Set(connections.find(({ id }) => id === selectedConnectionId)?.edges.map(({ id }) => id))
    return edges.filter(({ id }) => ids.has(id))
  }, [display, rightOpen, rightTab, selectedConnectionId, connections])

  async function handleBuild(selectionRegions = mapRegions, bounds = activeBounds) {
    if (!bounds) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    jobIdRef.current = null


    setBuilding(true)
    resetRoute()
    setError(null)
    setSelectedNodeId(null)
    setSelectedConnectionId(null)
    setBuiltOptimization(optimization)

    try {
      const selection = buildSelection(selectionRegions, bounds)
      const graphId = await buildGraph(selection, optimization, controller.signal, (jobId) => { jobIdRef.current = jobId })
      const result = await getGraph(graphId, controller.signal)
      if (controller.signal.aborted) return
      setStarter(null)
      setGraph(result)
      if (result.regions?.length && getRegionConnections(result, visibleModes).length) setRightTab('connections')
      else if (rightTab !== 'route') setRightTab('statistics')
      handleRightOpenChange(true)
    }
    catch (e) {
      if (axios.isCancel(e) || (e instanceof DOMException && e.name === 'AbortError')) return
      if (isUnauthorized(e)) {
        setUser(null)
        setAuthOpen(true)
      }
      setError(e instanceof Error && !axios.isAxiosError(e) ? e.message : getApiErrorMessage(e))
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        jobIdRef.current = null
        setBuilding(false)
      }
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
    resetRoute()
    setGraph(null)
    setStarter(null)
    setError(null)
    setSelectedNodeId(null)
    setBuiltOptimization(null)
    setSelectedConnectionId(null)
    setRightTab((tab) => tab === 'connections' ? 'statistics' : tab)
  }, [handleCancelBuild, resetRoute])

  function openStarter(scenario: StarterScenario) {
    setStarter(current => ({ scenario, version: (current?.version ?? 0) + 1 }))
    setGraph(starterGraph)
    setError(null)
    setSelectedNodeId(null)
    setFocusPoint(null)
    setVisibleModes(new Set(MODES))
    setHiddenKinds(new Set())
    setShowEdges(true)
    setStartId(scenario.startId)
    setEndId(scenario.endId)
    setRouteProfile(scenario.profile)
    setRoutePicking(null)
    setRightTab('route')
    handleRightOpenChange(true)
  }

  const handleDrawn = useCallback((b: BBox) => {
    resetResult()
    setChosenIds([])
    setBBox(b)
    setRegions([])
    setDrawMode(false)
    setLeftPanel('build')
  }, [resetResult])
  const cancelDraw = useCallback(() => setDrawMode(false), [])

  const applyRegions = useCallback((next: MapRegion[]) => {
    resetResult()
    setChosenIds([])
    setRegions(next)
    setBBox(next.length ? unionBounds(next.map(({ bounds }) => bounds)) : null)
    setLeftPanel('build')
    if (isCompactWorkspace()) setRightOpen(false)
  }, [resetResult])

  const handleSelectPlace = useCallback((p: Place, additive = false) => {
    const picked: MapRegion = { id: String(p.id), buildId: p.buildId, name: p.name.split(',')[0], geometry: p.geometry, bounds: p.bounds }
    if (pickingRegions) {
      setDraftRegions(current => current && toggleRegion(current, picked))
      return
    }
    applyRegions(additive ? toggleRegion(mapRegions, picked) : [picked])
  }, [mapRegions, applyRegions, pickingRegions])

  function startRegionPicker() {
    setRoutePicking(null)
    setDraftRegions(mapRegions.filter(region => region.buildId))
  }

  const cancelRegionPicker = useCallback(() => setDraftRegions(null), [])

  function finishRegionPicker(build: boolean) {
    if (!draftRegions?.length) return
    setDraftRegions(null)
    setRightOpen(false)
    applyRegions(draftRegions)
    if (build) void handleBuild(draftRegions, unionBounds(draftRegions.map(r => r.bounds)))
  }

  const handleTogglePreset = useCallback((id: string) => {
    resetResult()
    setRegions([])
    setBBox(null)
    setChosenIds((ids) => ids.includes(id) ? ids.filter((chosen) => chosen !== id) : [...ids, id])
  }, [resetResult])

  function handleRemoveRegion(id: string) {
    if (chosenIds.includes(id)) handleTogglePreset(id)
    else applyRegions(regions.filter((r) => r.id !== id))
  }

  const handleSelectNode = useCallback((id: string) => {
    setSelectedNodeId(id)
    setRightTab('node')
    setRightOpen(true)
    if (isCompactWorkspace()) setLeftPanel(null)
  }, [])

  function handleMapNodeClick(id: string) {
    if (drawMode || building) return

    if (routePicking) {
      if (id !== (routePicking === 'start' ? endId : startId)) assignEndpoint(routePicking, id)
      return
    }
    if (rightOpen && rightTab === 'route') {
      if (startId === null && id !== endId) {
        assignEndpoint('start', id)
        return
      }
      if (endId === null && id !== startId) {
        assignEndpoint('end', id)
        return
      }
    }
    handleSelectNode(id)
  }

  function assignEndpoint(endpoint: RouteEndpoint, id: string | null) {
    if (building || drawMode) return
    if (endpoint === 'start') {
      if (id && id === endId) setEndId(null)
      setStartId(id)
    } else {
      if (id && id === startId) setStartId(null)
      setEndId(id)
    }
    setRoutePicking(null)
    setRightTab('route')
    handleRightOpenChange(true)
  }

  function pickEndpoint(endpoint: RouteEndpoint) {
    setRoutePicking(routePicking === endpoint ? null : endpoint)
    if (isCompactWorkspace()) handleRightOpenChange(false)
  }

  function swapEndpoints() {
    setStartId(endId)
    setEndId(startId)
    setRoutePicking(null)
  }

  function showRouteOnMap() {
    setRouteFitKey(value => value + 1)
    setRoutePicking(null)
    setLeftPanel(null)
    setRightOpen(false)
  }

  function openBuildPanel() {
    setLeftPanel('build')
    if (isCompactWorkspace()) setRightOpen(false)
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

  function handleRightOpenChange(open: boolean) {
    setRightOpen(open)
    if (open && isCompactWorkspace()) setLeftPanel(null)
  }

  function openAnalysis() {
    setRoutePicking(null)
    setAnalyzing(true)
  }

  function handleToolSelect(tool: WorkspaceTool) {
    setComparing(false)
    if (comparing && tool === 'connections') return
    if (tool === 'analysis') {
      if (analyzing) setAnalyzing(false)
      else openAnalysis()
      return
    }
    setAnalyzing(false)
    if (pickingRegions) {
      cancelRegionPicker()
      setLeftPanel(tool === 'build' ? 'build' : null)
      setRightOpen(tool === 'statistics')
      if (tool === 'statistics') setRightTab('statistics')
      return
    }
    setRoutePicking(null)
    if (tool === 'map') {
      setLeftPanel(null)
      setRightOpen(false)
      return
    }
    if (tool === 'build' || tool === 'layers') {
      setLeftPanel(!analyzing && leftPanel === tool ? null : tool)
      if (isCompactWorkspace()) setRightOpen(false)
      return
    }
    if (!analyzing && rightOpen && rightTab === tool) {
      setRightOpen(false)
      return
    }
    setRightTab(tool)
    handleRightOpenChange(true)
  }

  const activeTool = rightOpen
    ? rightTab === 'route' || rightTab === 'connections' ? rightTab : 'statistics'
    : leftPanel ?? 'map'

  return (<>
    <AppLayout
      focusedMap={focusedMap}
      rightOpen={!focusedMap && rightOpen}
      leftPanel={focusedMap ? null : leftPanel}
      activeTool={comparing ? 'connections' : analyzing ? 'analysis' : pickingRegions ? 'map' : activeTool}
      hasGraph={!pickingRegions && !!graph}
      hasConnections={!pickingRegions && !!graph?.regions?.length}
      canRoute={!building && !drawMode && !pickingRegions}
      onToolSelect={handleToolSelect}
      onRightOpenChange={handleRightOpenChange}
      header={<Header graphId={pickingRegions ? undefined : graph?.id} regionName={pickingRegions ? 'Выбор регионов' : regionName} example={!!starter} user={user} onLogin={() => setAuthOpen(true)} onLogout={() => setLogoutOpen(true)} />}
      build={
        <BuildPanel
          bbox={activeBounds}
          regionName={regionName}
          regions={mapRegions}
          onRemoveRegion={handleRemoveRegion}
          drawMode={drawMode}
          building={building}
          error={error}
          optimization={optimization}
          optimizationStale={graph != null && builtOptimization !== null && optimization !== builtOptimization}
          onOptimizationChange={setOptimization}
          onPickRegions={startRegionPicker}
          onToggleDraw={() => {
            setRoutePicking(null)
            setDrawMode(!drawMode)
            if (!drawMode && isCompactWorkspace()) setLeftPanel(null)
          }}
          onClearBBox={() => applyRegions([])}
          onSelectPlace={handleSelectPlace}
          presets={presets}
          selectedPresetIds={chosenIds}
          onTogglePreset={handleTogglePreset}
          onBuild={() => void handleBuild()}
          onCancelBuild={handleCancelBuild}
          starterId={starter?.scenario.id}
          onOpenStarter={!activeBounds && (!graph || starter) && !drawMode && !building ? openStarter : undefined}
        />
      }
      layers={graph && (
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
      right={
        <RightPanel
          graph={graph}
          starter={starter}
          activeTab={rightTab}
          onTabChange={(tab) => { setRoutePicking(null); setRightTab(tab) }}
          selectedNodeId={selectedNodeId}
          onSelectNode={handleFocusNode}
          planner={{
            startId, endId, options: routeOptions, profile: routeProfile, picking: routePicking, disabled: building || drawMode,
            onAssignEndpoint: assignEndpoint, onPickEndpoint: pickEndpoint, onChangeProfile: setRouteProfile,
            onSwap: swapEndpoints, onReset: resetRoute, onShowMap: showRouteOnMap,
          }}
          onCompare={() => { setRoutePicking(null); setComparing(true) }}
          onOpenAnalysis={openAnalysis}
          onBuildGraph={openBuildPanel}
          onUseNodeForRoute={assignEndpoint}
          connections={connections}
          selectedConnectionId={selectedConnectionId}
          onSelectConnection={setSelectedConnectionId}
        />
      }
    >
      {comparing && graph && connections.length ? (
        <LinkComparison graph={graph} regions={mapRegions} connections={connections}
          visibleModes={visibleModes} initialId={selectedConnectionId}
          onClose={() => { setComparing(false); setSelectedConnectionId(null) }}
          onAnalyze={(from, to) => {
            setStartId(from)
            setEndId(to)
            setRouteProfile('network')
            setRightTab('route')
            setComparing(false)
            openAnalysis()
          }} />
      ) : analyzing && graph ? (
        <RouteAnalysis
          graph={graph}
          initialStart={rightTab === 'route' ? startId : rightTab === 'node' ? selectedNodeId : null}
          initialEnd={rightTab === 'route' ? endId : null}
          initialProfile={rightTab === 'route' ? routeProfile : 'network'}
          onClose={() => setAnalyzing(false)}
          onPlan={(start, end, profile) => {
            setStartId(start)
            setEndId(end)
            setRouteProfile(profile)
            setAnalyzing(false)
            setLeftPanel(null)
            setRightTab('route')
            handleRightOpenChange(true)
          }}
        />
      ) : (
        <MapView
          pickingRegions={pickingRegions}
          bbox={pickingRegions ? null : activeBounds}
          graph={pickingRegions ? null : graph}
          nodes={pickingRegions ? [] : displayNodes}
          edges={pickingRegions ? [] : displayEdges}
          routeFitKey={routeFitKey}
          routeEdges={!pickingRegions && rightTab === 'route' ? routeEdges : []}
          routePicking={routePicking}
          onCancelRoutePicking={() => { setRoutePicking(null); handleRightOpenChange(true) }}
          drawMode={drawMode}
          building={building}
          onDrawn={handleDrawn}
          onDrawCancel={cancelDraw}
          regions={draftRegions ?? mapRegions}
          onSelectPlace={handleSelectPlace}
          selectedNodeId={rightTab === 'route' ? endId ?? startId : selectedNodeId}
          onSelectNode={handleMapNodeClick}
          focusPoint={focusPoint}
        />
      )}
      {draftRegions ? (
        <RegionPicker regions={draftRegions} onChange={setDraftRegions} onCancel={cancelRegionPicker} onFinish={finishRegionPicker} />
      ) : !focusedMap && !leftPanel && !rightOpen && !building && !drawMode && !routePicking && (
        <div className="absolute inset-x-12 top-3 z-[1000] flex flex-wrap justify-center gap-2">
          <Button className="h-9 rounded-lg bg-card shadow-sm" variant="outline" onClick={startRegionPicker}>
            <MapPinned data-icon="inline-start" /> Выбрать регионы
          </Button>
          {graph && (
            <Button className="h-9 rounded-lg shadow-sm" onClick={openAnalysis}>
              <Milestone data-icon="inline-start" /> Анализ маршрута
            </Button>
          )}
        </div>
      )}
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
