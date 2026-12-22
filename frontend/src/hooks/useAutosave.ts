import { useEffect, useLayoutEffect, useRef } from "react";

// Never retry a failed write on a timer. A new edit or manual save can retry.
export function useAutosave(value: string, dirty: boolean, enabled: boolean, save: () => void) {
  const latest = useRef(save);
  const attempted = useRef<string | null>(null);
  useLayoutEffect(() => { latest.current = save; });
  useEffect(() => {
    if (!dirty) { attempted.current = null; return; }
    if (!enabled || attempted.current === value) return;
    const timer = setTimeout(() => {
      attempted.current = value;
      latest.current();
    }, 1600);
    return () => clearTimeout(timer);
  }, [value, dirty, enabled]);
}
