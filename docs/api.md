# HTTP API и жизненный цикл задания

[К оглавлению](README.md) · [Полный контракт OpenAPI](../openapi.yaml)

## Что отправляет клиент

Для `POST /api/graphs` передайте ровно один способ выбора области.

| Поле | Пример | Поведение |
| --- | --- | --- |
| `region_id` | `"pskov"` | Пресет из `GET /api/regions` со штатной политикой |
| `region_ids` | `["map-84", "map-33"]` | Минимум два разных ID. Допустимы пресеты и ID регионов каталога карты |
| `bounds` | `{"west":29.418,"south":59.604,"east":30.756,"north":60.266}` | Прямоугольник в градусах WGS84 |

Для `bounds` и `region_ids` поле `optimization` меняет отбор узлов. ID с префиксом `map-` соответствуют геометрии приложения. Числовой ID внешнего геокодера не идентифицирует регион каталога. Порядок регионов не влияет на идентичность составной области.

## Как получить результат

```mermaid
sequenceDiagram
    participant B as Браузер
    participant H as HTTP API
    participant P as PostgreSQL
    participant W as Воркер
    B->>H: POST /api/graphs
    H->>P: Найти граф текущей версии или активное задание
    alt Граф готов
        H-->>B: 200 с graph_id
    else Требуется построение
        H-->>B: 202 с job_id
        W->>P: Захватить задание
        W->>W: Построить граф
        W->>P: Сохранить граф и completed одной транзакцией
        B->>H: GET /api/jobs/{id}
        H-->>B: completed с graph_id
    end
    B->>H: GET /api/graphs/{id}
    H-->>B: Узлы, дуги, покрытие и метрики
```

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> processing: воркер захватил задание
    processing --> completed: граф сохранён
    processing --> failed: ошибка или истёк лимит построения
    pending --> cancelled: отмена
    processing --> cancelled: отмена
    processing --> pending: восстановление после остановки
```

При `GET /api/jobs/{id}?wait=5&after=...` сервер ждёт следующего изменения до пяти секунд. Значение `after` берётся из предыдущего `updated_at` и передаётся с URL-кодированием. Терминальные статусы возвращаются сразу. Закрытие вкладки прерывает ожидание в браузере. За отмену самого расчёта отвечает отдельный `POST /api/jobs/{id}/cancel`.

## Пример для локального сервера

Команды используют Bash или Zsh. Укажите email и пароль локальной учётной записи. Если аккаунта ещё нет, зарегистрируйте его через интерфейс. `jq` нужен только для разбора примера.

```bash
base=http://127.0.0.1:8080
cookies=$(mktemp)
trap 'rm -f "$cookies"' EXIT

printf 'Email: '
read -r dev_email
printf 'Пароль: '
read -rs dev_password
printf '\n'
printf '%s' "$dev_password" |
  jq -Rs --arg email "$dev_email" '{email:$email,password:.}' |
  curl -fsS -c "$cookies" -H 'Content-Type: application/json' \
    --data-binary @- "$base/api/auth/login"
unset dev_password

result=$(curl -fsS -b "$cookies" -H 'Content-Type: application/json' \
  -d '{"region_ids":["map-84","map-33"],"optimization":75}' \
  "$base/api/graphs")
printf '%s\n' "$result" | jq '{graph_id, job_id}'

job_id=$(printf '%s\n' "$result" | jq -r '.job_id // empty')
if [ -n "$job_id" ]; then
  curl -fsS "$base/api/jobs/$job_id" | jq '{status, graph_id, error}'
fi
```

Если получен `job_id`, повторяйте чтение до терминального статуса. При `completed` подставьте полученный `graph_id` в `GET /api/graphs/{id}`. Если получен `graph_id` сразу, чтение статуса можно пропустить.

## Чтение, экспорт и доступ

| Ручка | Назначение |
| --- | --- |
| `GET /health` | Проверка HTTP-сервера |
| `GET /api/regions` | Список пресетов |
| `GET /api/graphs/{id}` | Готовый граф. Допустим фильтр `mode` |
| `GET /api/graphs/{id}/coverage` | Источники, счётчики и предупреждения |
| `GET /api/graphs/{id}/metrics` | Метрики сети либо выбранных видов транспорта |
| `GET /api/graphs/{id}/export/{format}` | `nodes.csv`, `edges.csv`, `adjacency.csv`, `incidence.csv`, `geojson`, `graphml` |

Сессия хранится в серверной таблице и передаётся через HttpOnly cookie `magistral_session` с `SameSite=Lax`. Срок жизни семь дней. Пароли сохраняются в виде bcrypt-хэшей. Для запуска и отмены нужна авторизация. Чтение графов, статусов и экспорт публичны по текущему контракту.

При `failed` запрос статуса возвращает HTTP 200 и сообщение в поле `error`. При отсутствии сессии защищённая ручка отвечает 401. Слишком большая матрица возвращает 422. Для такой сети доступны списки дуг и GraphML. [Обработчики HTTP](../backend/main/interfaces/httpapi)
