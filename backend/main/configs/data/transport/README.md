# Транспортные данные для первого построения

В репозитории лежат исходные объекты OpenStreetMap в формате PBF. При первом
запросе из точек, линий и отношений сервер выделяет объекты, строит сеть,
ищет маршруты и вычисляет метрики. В файлах нет готовых графов, заданий или
индексов приложения. Для этих регионов не требуется сеть при расчёте графа.

## Происхождение

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
Данные OSM распространяются по [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Снимки подготовлены 14–15 декабря 2026 г.

| Файл | Источник | Области применения |
|---|---|---|
| northwestern.osm.pbf | [Geofabrik](https://download.geofabrik.de/russia/northwestern-fed-district.html) | Санкт-Петербург и Ленинградская область, Новгородская и Псковская области, Республика Коми |
| siberian.osm.pbf | [Geofabrik](https://download.geofabrik.de/russia/siberian-fed-district.html) | Красноярский край |
| khmao.osm.pbf | [Overpass](https://overpass-api.de/api/interpreter), база на 14.12.2026 19:57 UTC | ХМАО, границы карты 59.223–85.974° в. д., 58.589–65.717° с. ш. |
| tyumen.osm.pbf | [Overpass](https://overpass-api.de/api/interpreter), база на 14.12.2026 20:08 UTC | Тюменская область, 64.829–75.159° в. д., 55.133–59.989° с. ш. |

Для ХМАО и Тюменской области использован запрос из [overpass.go](../../../repository/osm/overpass.go)
для соответствующего прямоугольника с буфером 2 км. Контуры этих двух регионов и Коми взяты из
[карты приложения](../../../../../frontend/public/regions.geojson).
Как и для других одиночных областей, API принимает ограничивающий прямоугольник.
Поэтому в него могут попадать станции соседних субъектов.

Справочники охватывают 26 станций [ХМАО](khmao-stations.json),
24 станции [Тюменской области](tyumen-stations.json),
28 станций [Коми](komi-stations.json) и 38 станций
[Псковской и Новгородской областей](northwestern-stations.json).
Грузовые операции проверены по [тарифному руководству № 4](https://tr4.info/station/797303)
и [справочнику Альта-Софт](https://www.alta.ru/railway/station/77900/).
В каждой записи есть ссылка на конкретную станцию и точный идентификатор узла OSM.
Подборка не претендует на полноту. Станции без подтверждения можно изучить
при средней степени оптимизации.

## Дополнительные регионы на карте

Для 66 других регионов есть локальный железнодорожный слой
[HOT OpenStreetMap](https://data.humdata.org/dataset/hotosm_rus_railways)
от 17 октября 2026 г. При точном совпадении границ с
[каталогом](rail/regions.json) сервер читает соответствующий PBF по запросу.
Номер файла совпадает с идентификатором полигона в `frontend/public/regions.geojson`.
В файле сохранены станции и именованные остановочные пункты внутри полигона и железнодорожные линии с запасом
0,3° вокруг контура. Идентификаторы станций и линий взяты из OSM. У вершин
линий в GeoJSON нет идентификаторов. Поэтому совпадающим координатам присвоены
одинаковые локальные отрицательные номера. Пересечения без общей вершины не соединяются.

В этом слое отсутствуют водные пути, ограничения доступа и направления движения.
Железнодорожные пути считаются двусторонними. В отчёт о покрытии добавляется
предупреждение. Для других прямоугольников сохраняется обычный выбор источника.

Для отбора грузовых станций использованы [таблица соответствий OSM и ЕСР](https://osm.sbin.ru/esr/)
и [книга 2 Тарифного руководства № 4 от 10.12.2026](https://www.sovetgt.org/index.php?link=65).
Скрипт сопоставляет узлы с точными кодами ЕСР из листа «РП» и учитывает
грузовые операции по таблице 1. В набор попадают только регионы с линиями и хотя бы
двумя подтверждёнными станциями. Полнота зависит от наличия связей OSM и ЕСР.

## Речная сеть

Файл [inland/index.json](inland/index.json) связывает регион с дополнительным
слоем OSM из выгрузок HOT [водных путей](https://data.humdata.org/dataset/hotosm_rus_waterways)
и [портов](https://data.humdata.org/dataset/hotosm_rus_sea_ports).
Скрипт `inland.py` выбирает по названию основные реки и протоки,
а рядом с ними — именованные объекты `amenity=ferry_terminal`.
Для стыковки с основным слоем используются совпадающие вершины.
Дубли линий исключаются по идентификатору OSM. Геометрия речных путей
приблизительная. Глубины, сезонность и расписания не учитываются.
Наличие пристани не гарантирует связности или возможности грузовых перевозок.

## Межрегиональная сеть

Для выбора нескольких регионов используются контуры из `map-regions.json`
и геометрия пресетов. Когда общий прямоугольник выходит за границы детальной
выгрузки, сервер загружает `interregional.osm.pbf`. Файл содержит исходные
точки, теги и линии. Привязки станций, связи, маршруты и метрики сервер
рассчитывает при построении. Узлы выбираются по общему прямоугольнику.
На участках за их пределами сохраняется геометрия транзитных линий.

Для линии Бузулук — Оренбург — Орск добавлена геометрия путей из
[Overpass](https://overpass-api.de/api/interpreter) за 15 декабря 2026 г.
Она дополняет отсутствующие в HOT участки и задаёт направления движения.
Железнодорожные линии Дальнего Востока, включая БАМ и ветку на Нижний Бестях,
дополнены по [выгрузке Geofabrik от 14.12.2026](https://download.geofabrik.de/russia/far-eastern-fed-district/).
Для обновления используйте файл `far-eastern-fed-district-latest.osm.pbf` из этого каталога.

Скрипт объединяет линии HOT с региональными выгрузками по идентификаторам OSM,
отдавая приоритет детальной геометрии и тегам. Остановки дополняются по
ОСМ–ЕСР, а грузовые операции — по книге 2 и региональным справочникам.
Участки без данных о направлении считаются двусторонними. Скрипт сохраняет
общие вершины и детали вблизи станций. Для остальных точек допуск упрощения
составляет 0,00035° на железной дороге и 0,00015° на воде. Наличие
контура на карте не гарантирует наличия станций или судовых ходов в источниках.

## Обновление

Для повторной подготовки достаточно Python и пакета `osmium==4.4.0`.
Пример из каталога `backend/main` для новой выгрузки Северо-Запада

```sh
python configs/data/transport/extract.py var/extracts/northwestern-fed-district-latest.osm.pbf var/northwestern.osm.pbf
```

Скрипт оставляет кандидатов, линии железных дорог, водные пути и объекты,
на которые они ссылаются. Проверьте новый набор и замените соответствующий
файл в этой папке. При изменении данных увеличьте `currentGraphBuildVersion`
для обновления результатов в PostgreSQL. Индекс OSM проверяется отдельно.
Для замера без индекса из `backend/main` выполните

```sh
go test ../tests/application/graph_build_service -run '^$' -bench ColdKhmao
```

Для подготовки дополнительных регионов установите также
`xlrd==2.0.2` и `shapely==2.2.0`. Используйте [архив GeoJSON](https://production-raw-data-api.s3.amazonaws.com/ISO3/RUS/railways/hotosm_rus_railways_osm_geojson.zip),
[книгу 2](https://sovetgt.org/tr4/2026/12/10/Kniga_2_2026-12-10.xls)
и [таблицу OSM–ЕСР](https://osm.sbin.ru/esr/osm2esr.csv).
Из каталога `backend/main` создайте набор в отдельной папке и после проверки
замените каталог `configs/data/transport/rail`.

```sh
python configs/data/transport/map_rail.py hotosm_rus_railways_osm_geojson.zip Kniga_2_2026-12-10.xls osm2esr.csv var/rail
go test ../tests/application/graph_build_service -run 'TestMapRailRegions|TestBundledRegions|TestKhmao'
```


Для обновления речного слоя скачайте архивы GeoJSON
[водных путей](https://production-raw-data-api.s3.amazonaws.com/ISO3/RUS/waterways/hotosm_rus_waterways_osm_geojson.zip)
и [портов](https://production-raw-data-api.s3.amazonaws.com/ISO3/RUS/sea_ports/hotosm_rus_sea_ports_osm_geojson.zip).
После обновления основных слоёв выполните из `backend/main` и замените
`configs/data/transport/inland` проверенным результатом.

```sh
python configs/data/transport/inland.py hotosm_rus_waterways_osm_geojson.zip hotosm_rus_sea_ports_osm_geojson.zip var/inland
go test ../tests/application/graph_build_service -run 'TestDefaultBalticLine|TestKhmao'
```

После обновления региональных и речных слоёв пересоберите обзорную выгрузку
и каталог контуров. Команда запускается из `backend/main` и использует
перечисленные выше архивы. Скрипт обновит `map-regions.json` рядом с собой.

```sh
curl -fsSG --data-urlencode 'data=[out:json][timeout:30];way[railway=rail](51.70,52.3,52.8,55.12);out geom qt;' https://overpass-api.de/api/interpreter -o var/ore.json
curl -fsSG --data-urlencode 'data=[out:json][timeout:50];way[railway=rail](51.14,55.01,52.07,58.72);out geom qt;' https://overpass-api.de/api/interpreter -o var/orsk.json
python configs/data/transport/extract.py var/far-eastern-fed-district-latest.osm.pbf var/far-eastern-small.osm.pbf
python -B configs/data/transport/interregional.py hotosm_rus_railways_osm_geojson.zip Kniga_2_2026-12-10.xls osm2esr.csv hotosm_rus_sea_ports_osm_geojson.zip configs/data/transport/interregional.osm.pbf var/ore.json var/orsk.json var/far-eastern-small.osm.pbf
go test ../tests/application/graph_build_service -run 'TestInterregional|TestSamaraOrenburgFullTransit'
```
