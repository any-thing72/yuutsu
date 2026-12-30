export function ResearchPlot({
  lines,
  source,
}: {
  lines: string[];
  source?: string;
}) {
  const line = source?.endsWith(" · 선그래프");
  if (!line && !source?.endsWith(" · 막대그래프")) return null;
  const points = lines.slice(1).map((l) => l.split("|"));
  const values = points.map((p) => Number(p[1]));
  if (values.length < 2 || !values.every(Number.isFinite)) return null;
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values);
  const y = (n: number) => 148 - (124 * (n - low)) / (high - low || 1);
  const step = 440 / values.length;
  const x = (i: number) => 30 + (i + 0.5) * step;
  return (
    <figure>
      <figcaption>{lines[0].split("|")[1]}</figcaption>
      <svg
        role="img"
        aria-label={
          (line ? "선그래프" : "막대그래프") + " · 수치와 조건은 아래 표 참조"
        }
        viewBox="0 0 500 200"
        width="100%"
      >
        <path d={"M30 " + y(0) + "H470"} stroke="currentColor" />
        <text x={8} y={y(0) + 5}>
          0
        </text>
        {line && (
          <polyline
            fill="none"
            stroke="#195542"
            strokeWidth="2"
            points={values.map((v, i) => x(i) + "," + y(v)).join(" ")}
          />
        )}
        {values.map((v, i) => (
          <g key={i} fill="#195542">
            {line ? (
              <circle cx={x(i)} cy={y(v)} r={4} />
            ) : (
              <rect
                x={x(i) - step * 0.25}
                y={Math.min(y(0), y(v))}
                width={step * 0.5}
                height={Math.abs(y(v) - y(0))}
              />
            )}
            <text
              x={x(i)}
              y={y(v) + (v < 0 ? 18 : -8)}
              textAnchor="middle"
              fontSize="13"
            >
              {v}
            </text>
            <text x={x(i)} y={190} textAnchor="middle" fontSize="13">
              {points[i][0].length * 14 < step ? points[i][0] : i + 1 + "번째"}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
