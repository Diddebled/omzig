/**
 * The blocky teal-to-lime glow behind hero areas. Drawn as an SVG grid of
 * square cells so it stays crisp at any size, with a fixed pseudo-random
 * jitter so the same cells render the same on every load.
 */
const COLS = 28;
const ROWS = 12;
const TEAL = [53, 212, 193];
const LIME = [196, 239, 107];
const PALE = [240, 252, 214];

function mix(a: number[], b: number[], t: number) {
  return a.map((v, i) => Math.round(v + (b[i]! - v) * t));
}

function jitter(x: number, y: number) {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

const CANVAS = [247, 248, 251];

function buildCells(fade: boolean) {
  const out: Array<{ x: number; y: number; fill: string }> = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const dx = (x + 0.5 - COLS / 2) / (COLS / 2);
      const dy = (y + 0.5 - ROWS * 0.62) / (ROWS * 0.75);
      const d = Math.min(1, Math.hypot(dx, dy));
      const glow = Math.max(0, 1 - d * 1.15) + (jitter(x, y) - 0.5) * 0.14;
      const base = mix(TEAL, LIME, Math.min(1, Math.max(0, glow * 1.6)));
      let color = mix(base, PALE, Math.max(0, glow - 0.55) * 1.4);
      // Bottom rows break up into the page colour, cell by cell.
      const fadeRow = y - (ROWS - 3);
      if (fade && fadeRow >= 0 && jitter(y, x) < (fadeRow + 1) / 4) color = CANVAS;
      const [r, g, b] = color;
      out.push({ x, y, fill: `rgb(${r} ${g} ${b})` });
    }
  }
  return out;
}

const plain = buildCells(false);
const faded = buildCells(true);

export function PixelGlow({ className, fade = false }: { className?: string; fade?: boolean }) {
  const cells = fade ? faded : plain;
  return (
    <svg
      className={className}
      viewBox={`0 0 ${COLS} ${ROWS}`}
      preserveAspectRatio={fade ? "xMidYMax slice" : "xMidYMid slice"}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1.02} height={1.02} fill={c.fill} />
      ))}
    </svg>
  );
}
