import React, { useEffect, useRef, useState } from 'react';

export interface LazyChartProps {
  children: React.ReactNode;
  heightClass?: string;
}

export function LazyChart({ children, heightClass = 'h-56' }: LazyChartProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver === 'undefined'
  );

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div ref={ref} className={`${heightClass} w-full`}>
      {visible ? (
        children
      ) : (
        <div className="h-full w-full rounded-card bg-sand-100 animate-pulse" aria-hidden="true" />
      )}
    </div>
  );
}
