import type { TemplateIRv1 } from '@subdeck/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_HISTORY = 30;

export function useUndoableTemplate({
  onSaveShortcut,
  readOnly,
  onAttemptEditReadOnly,
}: {
  onSaveShortcut?: () => void;
  readOnly: boolean;
  onAttemptEditReadOnly?: (attemptedIr: TemplateIRv1) => void;
}) {
  const [ir, setIr] = useState<TemplateIRv1 | null>(null);
  const [past, setPast] = useState<TemplateIRv1[]>([]);
  const [future, setFuture] = useState<TemplateIRv1[]>([]);
  const [dirty, setDirty] = useState(false);
  const saveRef = useRef(onSaveShortcut);
  saveRef.current = onSaveShortcut;

  const reset = useCallback((initial: TemplateIRv1) => {
    setIr(structuredClone(initial));
    setPast([]);
    setFuture([]);
    setDirty(false);
  }, []);

  const pushChange = useCallback(
    (next: TemplateIRv1) => {
      if (readOnly) {
        onAttemptEditReadOnly?.(next);
        return;
      }
      setIr((prev) => {
        if (prev) {
          setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), prev]);
        }
        return next;
      });
      setFuture([]);
      setDirty(true);
    },
    [readOnly, onAttemptEditReadOnly],
  );

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1]!;
      setIr((curr) => {
        if (curr) setFuture((f) => [curr, ...f.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      setDirty(true);
      return p.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0]!;
      setIr((curr) => {
        if (curr) setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), curr]);
        return next;
      });
      setDirty(true);
      return f.slice(1);
    });
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const inTextInput =
        tag === 'input' ||
        tag === 'textarea' ||
        (e.target as HTMLElement | null)?.isContentEditable;

      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!readOnly) saveRef.current?.();
        return;
      }
      if (inTextInput || readOnly) return;

      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [readOnly, undo, redo]);

  return {
    ir,
    dirty,
    setDirty,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    reset,
    pushChange,
    undo,
    redo,
  };
}
