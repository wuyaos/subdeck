import { lazy, Suspense } from 'react';

const CodeMirrorYamlInner = lazy(async () => {
  const [{ default: CodeMirror }, { yaml }] = await Promise.all([
    import('@uiw/react-codemirror'),
    import('@codemirror/lang-yaml'),
  ]);
  return {
    default: function YamlEditorImpl({
      value,
      onChange,
      readOnly,
      minHeight = '260px',
    }: {
      value: string;
      onChange?: (next: string) => void;
      readOnly?: boolean;
      minHeight?: string;
    }) {
      const isDark =
        typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
      return (
        <CodeMirror
          value={value}
          height="auto"
          minHeight={minHeight}
          theme={isDark ? 'dark' : 'light'}
          extensions={[yaml()]}
          readOnly={readOnly}
          onChange={(val) => onChange?.(val)}
          basicSetup={{
            lineNumbers: true,
            foldGutter: true,
            highlightActiveLine: !readOnly,
          }}
          className="overflow-hidden rounded-xl border border-slate-200 text-xs dark:border-slate-700"
        />
      );
    },
  };
});

export function LazyYamlEditor(props: {
  value: string;
  onChange?: (next: string) => void;
  readOnly?: boolean;
  minHeight?: string;
}) {
  return (
    <Suspense
      fallback={
        <div
          className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
          style={{ minHeight: props.minHeight ?? '260px' }}
        >
          正在加载 YAML 编辑器...
        </div>
      }
    >
      <CodeMirrorYamlInner {...props} />
    </Suspense>
  );
}
