// Dev react-dom logs a performance.measure per render that WebKit keeps unbounded; must run before react-dom loads.
export class ReactPerformanceTracks
{
  static disable(target: Pick<Console, "timeStamp">): void
  {
    Reflect.defineProperty(target, "timeStamp", { value: undefined, configurable: true, writable: true });
  }
}
