export const KIND_LABEL: Record<string, string> = {
    port: 'Порт',
    ferry_terminal: 'Пристань',
    railway_station: 'Ж/д станция',
    railway_halt: 'Остановочный пункт',
    railway_infrastructure: 'Ж/д инфраструктура',
    freight_terminal: 'Грузовой терминал',
    freight_facility: 'Грузовой объект',
}

export const UNKNOWN_KIND = 'other'

export function kindLabel(kind: string) {
    if (kind === UNKNOWN_KIND) return 'Прочее'
    return KIND_LABEL[kind] ?? kind
}