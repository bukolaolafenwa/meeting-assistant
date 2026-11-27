import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
} from "react";

export const UnsavedChangesContext =
  createContext<Map<string, boolean> | null>(null);

export function useUnsavedChanges(hasUnsavedChanges: boolean) {
  const registry = useContext(UnsavedChangesContext);
  const id = useId();

  if (!registry) {
    throw new Error(
      "useUnsavedChanges must be used inside AuthGate."
    );
  }

  useLayoutEffect(() => {
    registry.set(id, hasUnsavedChanges);

    return () => {
      registry.delete(id);
    };
  }, [registry, id, hasUnsavedChanges]);
}