import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { exampleGraph } from "../src/data/example";
import type { LogisticsGraph } from "../src/types/graph";

const region = {
  id: "spb-leningrad",
  name: "Санкт-Петербург и Ленинградская область",
  bounds: { west: 29, south: 59, east: 31, north: 61 },
};
const graph = {
  ...exampleGraph,
  id: "real-graph-1",
  region_id: region.id,
  coverage: {
    ...exampleGraph.coverage!,
    warnings: ["Проверка отчёта backend"],
    sources: ["freight.osm"],
  },
};
async function base(page: Page) {
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.abort(),
  );
  await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
  await page.route("**/health", (route) =>
    route.fulfill({
      json: { status: "healthy", service: "Logistics Network API" },
    }),
  );
  await page.route("**/api/regions", (route) =>
    route.fulfill({ json: [region] }),
  );
}

test("selects three regions and filters directions on the map", async ({ page }) => {
  const regions = [
    { ...region, name: "Запад", bounds: { ...region.bounds, east: 30.22 } },
    { id: "central", name: "Центр", bounds: { ...region.bounds, west: 30.2, east: 30.6 } },
    { id: "east", name: "Восток", bounds: { ...region.bounds, west: 30.9, east: 31.2 } },
  ];
  const nodes = [30, 30.21, 30.5, 31].map((longitude, i) => ({
    ...graph.nodes[0],
    id: String(i),
    coordinates: { longitude, latitude: 60 },
  }));
  const result: LogisticsGraph = {
    ...graph,
    regions,
    nodes,
    edges: [
      { from: 0, to: 1, mode: "road", distance: 11 },
      { from: 0, to: 2, mode: "road", distance: 28 },
      { from: 2, to: 3, mode: "rail", distance: 32 },
    ].map(({ from, to, mode, distance }) => ({
      id: `${from}-${to}`,
      from_node_id: nodes[from].id,
      to_node_id: nodes[to].id,
      directed: true,
      mode: mode as "road" | "rail",
      distance_km: distance,
      geometry: [nodes[from].coordinates, nodes[to].coordinates],
    })),
  };
  await base(page);
  await page.route("**/api/regions", (route) => route.fulfill({ json: regions }));
  await page.route("**/api/graphs", (route) => {
    expect(route.request().postDataJSON()).toEqual({ region_ids: regions.map(({ id }) => id) });
    return route.fulfill({ json: { graph_id: result.id } });
  });
  await page.route(`**/api/graphs/${result.id}`, (route) => route.fulfill({ json: result }));
  await page.route(`**/api/graphs/${result.id}?mode=rail`, (route) =>
    route.fulfill({ json: { ...result, edges: result.edges.filter(({ mode }) => mode === "rail") } }),
  );

  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: "Запад" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Центр" }).check();
  await page.getByRole("checkbox", { name: "Восток" }).check();
  await page.getByRole("button", { name: "Анализировать связи" }).click();
  await page.getByRole("tab", { name: "Связи регионов" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Запад → Центр" })).toContainText("28");
  await expect(page.getByRole("row").filter({ hasText: "Центр → Восток" })).toContainText("32");
  await expect(page.getByRole("row").filter({ hasText: "Центр → Запад" })).toHaveCount(0);
  await page.getByRole("button", { name: "Показать на карте связь Запад → Центр" }).click();
  await expect(page.locator(".stat-card").nth(1).locator("strong")).toHaveText("1");
  await page.getByRole("button", { name: "Железная дорога" }).click();
  await expect(page.getByText("Нет прямых связей", { exact: true })).toBeVisible();
  await expect(page.locator(".stat-card").nth(1).locator("strong")).toHaveText("0");
  await page.getByLabel("Связи на карте").selectOption({ label: "Центр → Восток" });
  await expect(page.locator(".stat-card").nth(1).locator("strong")).toHaveText("1");

  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Восток" })).toBeChecked();
  await page.getByRole("tab", { name: "Связи регионов" }).click();
  await expect(page.getByRole("row")).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("example is clearly labelled, supports node inspection and never starts a build", async ({
  page,
}) => {
  await base(page);
  let posts = 0;
  await page.route("**/api/graphs", (route) => {
    posts++;
    return route.fulfill({ json: {} });
  });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Сервис доступен", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Пример · локальные данные")).toBeVisible();
  await page.getByRole("tab", { name: "Узлы" }).click();
  await page.getByRole("textbox", { name: "Поиск узла" }).fill("Автово");
  await expect(
    page.getByRole("row").filter({ hasText: "Грузовой терминал Автово" }),
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "Показать Грузовой терминал Автово на карте" })
    .click();
  await expect(
    page.getByRole("complementary", { name: "Карточка узла" }),
  ).toContainText("example:avtovo");
  expect(posts).toBe(0);
});

test("build, long poll, filter via API, read coverage and export", async ({
  page,
}) => {
  await base(page);
  let polls = 0;
  await page.route("**/api/graphs", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ region_id: region.id });
    await route.fulfill({ status: 202, json: { job_id: "job-1" } });
  });
  await page.route("**/api/jobs/job-1*", async (route) => {
    if (polls > 0) {
      const url = new URL(route.request().url());
      expect(url.searchParams.get("wait")).toBe("25");
      expect(url.searchParams.get("after")).toBe("2026-10-21T00:00:00Z");
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return route.fulfill({
      json: {
        id: "job-1",
        region_id: region.id,
        status: ++polls === 1 ? "processing" : "completed",
        graph_id: polls > 1 ? graph.id : undefined,
        updated_at: "2026-10-21T00:00:00Z",
      },
    });
  });
  await page.route(`**/api/graphs/${graph.id}`, (route) =>
    route.fulfill({ json: graph }),
  );
  await page.route(`**/api/graphs/${graph.id}?mode=rail`, (route) =>
    route.fulfill({
      json: {
        ...graph,
        nodes: graph.nodes.filter((n) => n.modes.includes("rail")),
        edges: graph.edges.filter((e) => e.mode === "rail"),
      },
    }),
  );
  await page.route(`**/api/graphs/${graph.id}/coverage`, (route) =>
    route.fulfill({ json: graph.coverage }),
  );
  await page.route(`**/api/graphs/${graph.id}/export/geojson`, (route) =>
    route.fulfill({
      contentType: "application/geo+json",
      body: '{"type":"FeatureCollection","features":[]}',
    }),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Построить граф", exact: true })
    .click();
  await expect(page.getByText("Строится на backend")).toBeVisible();
  await expect(
    page.getByText("Результат backend", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`graph=${graph.id}`));
  await page
    .getByRole("button", { name: "Железная дорога", exact: true })
    .click();
  await page.getByRole("button", { name: "Инструменты", exact: true }).click();
  await page
    .getByRole("button", { name: "Консоль запросов", exact: true })
    .click();
  await expect(
    page.locator(".request-path").filter({ hasText: "?mode=rail" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Качество данных" }).click();
  await page.getByRole("button", { name: "Запросить coverage" }).click();
  await expect(
    page.getByText("Проверка отчёта backend", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Экспорт", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "geojson", exact: true }).click();
  expect((await download).suggestedFilename()).toContain(graph.id);
  await expect(
    page.locator(".request-path").filter({ hasText: "/export/geojson" }),
  ).toBeVisible();
});

test("cached result skips polling and survives a page reload", async ({
  page,
}) => {
  await base(page);
  let polls = 0;
  await page.route("**/api/jobs/**", (route) => {
    polls++;
    return route.fulfill({ status: 404, json: { error: "not found" } });
  });
  await page.route("**/api/graphs", (route) =>
    route.fulfill({ json: { graph_id: graph.id } }),
  );
  await page.route(`**/api/graphs/${graph.id}`, (route) =>
    route.fulfill({ json: graph }),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Построить граф", exact: true })
    .click();
  await expect(
    page.getByText("Результат backend", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Результат backend", { exact: true }),
  ).toBeVisible();
  expect(polls).toBe(0);
});

test("validates bounds and surfaces backend errors without replacing the example", async ({
  page,
}) => {
  await base(page);
  await page.route("**/api/graphs", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      bounds: { west: 30.16, south: 59.85, east: 30.34, north: 59.97 },
    });
    await route.fulfill({
      status: 422,
      json: { error: "Для этой области нет источника данных." },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Своя область", exact: true }).click();
  await page.getByRole("spinbutton", { name: "Запад" }).fill("100");
  await expect(
    page.getByRole("button", { name: "Построить граф", exact: true }),
  ).toBeDisabled();
  await page.getByRole("spinbutton", { name: "Запад" }).fill("30.16");
  await page
    .getByRole("button", { name: "Построить граф", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Для этой области нет источника данных.",
  );
  await expect(page.getByText("Пример · локальные данные")).toBeVisible();
  await page.getByRole("button", { name: "Инструменты", exact: true }).click();
  await page
    .getByRole("button", { name: "Консоль запросов", exact: true })
    .click();
  await expect(
    page.locator(".http-status.failure").filter({ hasText: "422" }),
  ).toBeVisible();
});

test("stopping long polling leaves the server job resumable", async ({
  page,
}) => {
  await base(page);
  let completed = false;
  await page.route("**/api/graphs", (route) =>
    route.fulfill({ status: 202, json: { job_id: "long-job" } }),
  );
  await page.route("**/api/jobs/long-job*", async (route) => {
    if (!completed && new URL(route.request().url()).searchParams.has("wait"))
      await new Promise((resolve) => setTimeout(resolve, 100));
    return route.fulfill({
      json: {
        id: "long-job",
        region_id: region.id,
        status: completed ? "completed" : "processing",
        graph_id: completed ? graph.id : undefined,
        updated_at: "2026-10-21T00:00:00Z",
      },
    });
  });
  await page.route(`**/api/graphs/${graph.id}`, (route) =>
    route.fulfill({ json: graph }),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Построить граф", exact: true })
    .click();
  await expect(page.getByText("Строится на backend")).toBeVisible();
  await page.getByRole("button", { name: "Прекратить ожидание" }).click();
  await expect(page.getByText("Ожидание приостановлено")).toBeVisible();
  completed = true;
  await page.getByRole("button", { name: "Продолжить ожидание" }).click();
  await expect(
    page.getByText("Результат backend", { exact: true }),
  ).toBeVisible();
});

test("offline state is honest and API reference stays usable on mobile", async ({
  page,
}) => {
  await base(page);
  await page.route("**/health", (route) =>
    route.fulfill({ status: 502, json: { error: "offline" } }),
  );
  await page.route("**/api/regions", (route) =>
    route.fulfill({ status: 502, json: { error: "offline" } }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Сервис недоступен", exact: true }),
  ).toBeAttached();
  await page.getByRole("button", { name: "Инструменты", exact: true }).click();
  await page.getByRole("button", { name: "Открыть API", exact: true }).click();
  await expect(page.getByText("API, которое стоит за картой")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "OpenAPI 3.1" }).click();
  expect((await download).suggestedFilename()).toBe("openapi.yaml");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("a failed job displays its error and keeps the previous graph", async ({
  page,
}) => {
  await base(page);
  await page.route("**/api/graphs", (route) =>
    route.fulfill({ status: 202, json: { job_id: "failed-job" } }),
  );
  await page.route("**/api/jobs/failed-job", (route) =>
    route.fulfill({
      json: {
        id: "failed-job",
        region_id: region.id,
        status: "failed",
        error: "Не удалось построить граф из исходных данных.",
      },
    }),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Построить граф", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Не удалось построить граф из исходных данных.",
  );
  await expect(
    page.getByText("Ошибка построения", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Пример · локальные данные")).toBeVisible();
});

test("map selection fills validated bounds without starting a server job", async ({
  page,
}) => {
  await base(page);
  let submitted = false;
  await page.route("**/api/graphs", (route) => {
    submitted = true;
    return route.fulfill({ json: {} });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Выбрать область", exact: true })
    .click();
  await expect(
    page.getByText("Укажите два противоположных угла области. Esc — отмена."),
  ).toBeVisible();
  await page.locator(".graph-map").click({ position: { x: 160, y: 140 } });
  await page.locator(".graph-map").click({ position: { x: 300, y: 260 } });
  const west = Number(
    await page.getByRole("spinbutton", { name: "Запад" }).inputValue(),
  );
  const east = Number(
    await page.getByRole("spinbutton", { name: "Восток" }).inputValue(),
  );
  const south = Number(
    await page.getByRole("spinbutton", { name: "Юг" }).inputValue(),
  );
  const north = Number(
    await page.getByRole("spinbutton", { name: "Север" }).inputValue(),
  );
  expect(west).toBeLessThan(east);
  expect(south).toBeLessThan(north);
  await expect(
    page.getByRole("button", { name: "Построить граф", exact: true }),
  ).toBeEnabled();
  expect(submitted).toBe(false);
});

test("opening the example does not cancel an in-flight connection check", async ({
  page,
}) => {
  await base(page);
  await page.route("**/health", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({
      json: { status: "healthy", service: "Logistics Network API" },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Посмотреть пример/ }).click();
  await expect(
    page.getByRole("button", { name: "Сервис доступен", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Пример · локальные данные")).toBeVisible();
});

test("glass workspace keeps map controls visible and technical tools on demand", async ({
  page,
}, testInfo) => {
  await base(page);
  if (process.env.CAPTURE_REAL_MAP === "1")
    await page.unroute("https://tile.openstreetmap.org/**");
  await page.goto("/");
  if (process.env.CAPTURE_REAL_MAP === "1")
    await expect(page.locator(".leaflet-tile-loaded").first()).toBeVisible({
      timeout: 12000,
    });
  await expect(
    page.getByRole("button", { name: "Сервис доступен", exact: true }),
  ).toBeVisible();
  for (const text of [
    "ЛОГИСТИЧЕСКИЙ ГРАФ",
    "Пользовательская область",
    "Исследуйте инфраструктуру, связи и качество исходных данных.",
    "API и отладка",
    "Backend подключён",
    "От исходных данных — к связям транспортной инфраструктуры.",
    "УЖЕ ЕСТЬ РЕЗУЛЬТАТ?",
  ]) {
    await expect(page.getByText(text, { exact: true })).toHaveCount(0);
  }
  await expect(
    page.getByRole("region", { name: "Консоль API", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Идентификатор результата")).toHaveCount(0);
  const surface = await page
    .locator(".sidebar")
    .evaluate((el) => getComputedStyle(el).backdropFilter);
  expect(surface).toContain("blur");
  await page.screenshot({
    path: testInfo.outputPath("glass-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Инструменты", exact: true }).click();
  await page.getByText("Открыть по ID", { exact: true }).click();
  await expect(page.getByLabel("Идентификатор результата")).toBeVisible();
  await page.getByLabel("Тип результата").selectOption("job");
  await expect(page.getByLabel("Идентификатор результата")).toHaveAttribute(
    "placeholder",
    "Введите job_id",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Идентификатор результата")).toHaveCount(0);
  await page.getByRole("button", { name: "Инструменты", exact: true }).click();
  await page
    .getByRole("button", { name: "Консоль запросов", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Консоль API", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Закрыть консоль", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Консоль API", exact: true }),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Параметры территории", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Показать весь граф", exact: true })
    .click();
  await page.screenshot({
    path: testInfo.outputPath("glass-mobile.png"),
    fullPage: true,
  });
  await page.route(`**/api/graphs/${graph.id}`, (route) =>
    route.fulfill({ json: graph }),
  );
  await page.getByRole("button", { name: "Инструменты", exact: true }).click();
  await page.getByText("Открыть по ID", { exact: true }).click();
  await page.getByLabel("Тип результата").selectOption("graph");
  await page.getByLabel("Идентификатор результата").fill(graph.id);
  await page
    .locator(".open-form")
    .getByRole("button", { name: "Открыть по ID", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`graph=${graph.id}`));
  await expect(page.getByLabel("Идентификатор результата")).toHaveCount(0);
});
