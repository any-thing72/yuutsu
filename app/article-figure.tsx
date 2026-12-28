import type { Block } from "../lib/model";

export function ArticleFigure({ block }: { block: Block }) {
  const rows = block.text
    .split("\n")
    .map((line) => line.split("|").map((cell) => cell.trim()));
  if (block.type === "과정도")
    return (
      <figure className="article-figure" aria-label="과정도">
        <ol>
          {rows.map((line, i) => (
            <li key={i}>{line.join(" · ")}</li>
          ))}
        </ol>
        {block.source && <figcaption>{block.source}</figcaption>}
      </figure>
    );
  const comparison =
    block.type === "비교" &&
    rows.length >= 3 &&
    rows.every((row) => row.length === 2);
  return (
    <figure className="article-figure">
      <div className="overflow-auto">
        <table
          className={comparison ? "compare" : undefined}
          aria-label={block.type}
        >
          <thead>
            <tr>
              {rows[0].map((cell, j) => (
                <th scope="col" key={j}>
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) =>
                  j === 0 ? (
                    <th key={j} scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={j}>{cell}</td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {block.source && <figcaption>{block.source}</figcaption>}
    </figure>
  );
}
