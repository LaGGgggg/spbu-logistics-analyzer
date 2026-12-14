import { useEffect } from 'react'
import { useMap } from 'react-leaflet'
import { latLngBounds } from 'leaflet'
import type { LogisticsEdge } from '@/api/types'

export function FitToRoute({ edges }: { edges: LogisticsEdge[] }) {
    const map = useMap()

    useEffect(() => {
        const points = edges.flatMap((edge) => edge.geometry.map((p) => [p.latitude, p.longitude] as [number, number]))
        if (points.length === 0) return
        map.flyToBounds(latLngBounds(points), { padding: [64, 64], maxZoom: 13, duration: 0.6 })
    }, [edges, map])

    return null
}
