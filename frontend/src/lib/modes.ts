import type { TransportMode } from '@/api/types'

export const MODES: TransportMode[] = ['rail', 'sea', 'river']

export const MODE_COLOR: Record<TransportMode, string> = {
    rail: '#49433b',
    sea: '#657346',
    river: '#9a6423',
}

export const MODE_LABEL: Record<TransportMode, string> = {
    rail: 'Ж/Д',
    sea: 'Море',
    river: 'Река',
}
