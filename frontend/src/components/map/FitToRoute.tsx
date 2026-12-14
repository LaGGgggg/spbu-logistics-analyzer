import { useEffect } from 'react'
import { useMap } from 'react-leaflet'
import { latLngBounds, type LatLngTuple } from 'leaflet'

export function FitToRoute({ paths }: { paths: { positions: LatLngTuple[] }[] }) {
    const map = useMap()
    useEffect(() => {
        const bounds = latLngBounds(paths.flatMap(({ positions }) => positions))
        if (!bounds.isValid()) return

        function fit() {
            map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13, animate: false })
        }

        map.invalidateSize({ pan: false })
        fit()
        map.on('resize', fit)
        return () => { map.off('resize', fit) }
    }, [paths, map])
    return null
}
