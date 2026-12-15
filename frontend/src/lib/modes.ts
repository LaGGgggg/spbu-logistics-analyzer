import type { TransportMode } from '@/api/types'

export const MODES: TransportMode[] = ['rail', 'sea', 'river']

export const MODE_COLOR: Record<TransportMode, string> = {
    rail: 'var(--transport-rail)',
    sea: 'var(--transport-sea)',
    river: 'var(--transport-river)',
}

export const MODE_LABEL: Record<TransportMode, string> = {
    rail: 'Ж/Д',
    sea: 'Море',
    river: 'Река',
}
