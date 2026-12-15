import { Map } from "lucide-react";
import type { RegionConnection } from "../../data/regionConnections";
import { modeNames, type Region } from "../../types/graph";
import "./workbench.css";

const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export default function RegionConnections({
  regions,
  connections,
  onShow,
}: {
  regions: Region[];
  connections: RegionConnection[];
  onShow: (id: string) => void;
}) {
  return (
    <div className="data-view region-connections">
      <div className="view-heading">
        <div>
          <h2>Прямые связи между регионами</h2>
          <p>{regions.map(({ name }) => name).join(" · ")}</p>
          <p>
            Связи определяются по прямоугольным границам пресетов. Для каждой
            пары учитываются дуги между узлами за пределами зоны её пересечения.
          </p>
        </div>
      </div>
      {connections.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Направление</th>
                <th scope="col">Виды транспорта</th>
                <th scope="col">Дуги</th>
                <th scope="col">Сумма длин, км</th>
              </tr>
            </thead>
            <tbody>
              {connections.map(({ id, label, edges }) => (
                <tr key={id}>
                  <td>
                    <button
                      className="text-button connection-link"
                      aria-label={`Показать на карте связь ${label}`}
                      onClick={() => onShow(id)}
                    >
                      <Map size={15} />
                      {label}
                    </button>
                  </td>
                  <td>
                    {[
                      ...new Set(edges.map(({ mode }) => modeNames[mode])),
                    ].join(", ")}
                  </td>
                  <td>{number.format(edges.length)}</td>
                  <td>
                    {number.format(
                      edges.reduce((sum, edge) => sum + edge.distance_km, 0),
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-view">
          Прямые связи для выбранных видов транспорта не найдены.
        </p>
      )}
    </div>
  );
}
