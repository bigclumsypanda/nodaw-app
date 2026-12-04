import { type RefObject, useEffect, useState } from "react";

export function useElementSize(ref: RefObject<HTMLElement | null>): { readonly width: number; readonly height: number }
{
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = ref.current;

    if (element === null) {
      return;
    }

    const read = (): void => {
      const width = element.clientWidth;
      const height = element.clientHeight;

      setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
    };

    const observer = new ResizeObserver(read);

    read();
    observer.observe(element);

    return () => observer.disconnect();
  }, [ref]);

  return size;
}
