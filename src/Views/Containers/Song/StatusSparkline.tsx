const WIDTH = 240;
const HEIGHT = 48;

interface StatusSparklineProps
{
  readonly values: readonly number[];
  readonly length: number;
  readonly top: number;
  readonly lines?: ReadonlyArray<{ readonly value: number; readonly className: string }>;
}

export function StatusSparkline({ values, length, top, lines = [] }: StatusSparklineProps)
{
  const y = (value: number): number => HEIGHT - (Math.min(Math.max(value, 0), top) / top) * HEIGHT;
  const step = WIDTH / Math.max(1, length - 1);
  const start = WIDTH - (values.length - 1) * step;
  const line = values.map((value, index) => `${(start + index * step).toFixed(1)},${y(value).toFixed(1)}`).join(" ");

  return (
    <svg aria-hidden="true" className="h-9 w-full overflow-visible" preserveAspectRatio="none" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
      {lines.map((mark) => <line key={mark.value} className={mark.className} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" x1={0} x2={WIDTH} y1={y(mark.value)} y2={y(mark.value)} />)}
      {values.length > 1 && (
        <>
          <polygon fill="currentColor" fillOpacity={0.14} points={`${start.toFixed(1)},${HEIGHT} ${line} ${WIDTH},${HEIGHT}`} />
          <polyline fill="none" points={line} stroke="currentColor" strokeLinejoin="round" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        </>
      )}
    </svg>
  );
}
