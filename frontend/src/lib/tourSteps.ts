import { starterScenarios, type StarterScenario } from './starterScenarios'

type TourStep = {
    target: string
    title: string
    text: string
    scenario?: StarterScenario
}

const [outbound, inbound] = starterScenarios

export const tourSteps: TourStep[] = [
    {
        target: 'territory', title: 'Начните с территории',
        text: 'Здесь можно выбрать регионы на карте. Для небольшого участка используйте «Выделить прямоугольник».',
    },
    {
        target: 'buildGraph', title: 'Постройте транспортную сеть',
        text: '«Построить граф» покажет станции, порты и пути между ними. Выберите несколько готовых регионов, чтобы появилась кнопка «Анализировать связи».',
    },
    {
        target: 'route', title: 'Откройте план перевозки', scenario: outbound,
        text: 'Этот значок открывает «План перевозки». Покажем, как сравнить маршруты и проверить обратный рейс на примере вымышленных терминалов.',
    },
    {
        target: 'terminals', title: 'Укажите два пункта', scenario: outbound,
        text: 'В полях отправления и назначения найдите терминалы по названию или нажмите на значок метки и выберите точку на карте.',
    },
    {
        target: 'options', title: 'Сравните поезд и судно', scenario: outbound,
        text: 'Выбранный вариант появится на карте. Здесь по воде на 7 км короче, чем по железной дороге, зато поезд идёт без смены транспорта.',
    },
    {
        target: 'swap', title: 'Проверьте обратный рейс', scenario: inbound,
        text: 'Кнопка со стрелками меняет пункты местами. Мы уже развернули маршрут. Обратно можно доехать поездом, а водного пути в этом направлении нет.',
    },
]
