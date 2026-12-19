export interface PreviewNodeSummary {
  key: string;
  name: string;
  source: string;
}

export interface PoolChangeEvalInput {
  beforeNodes: PreviewNodeSummary[] | undefined;
  afterNodes: PreviewNodeSummary[] | undefined;
  beforeError: unknown;
  afterError: unknown;
  isFetching: boolean;
}

export interface PoolChangeEvalResult {
  busy: boolean;
  canConfirm: boolean;
  degradedBefore: boolean;
  fatalErrorMessage: string | null;
  beforeErrorMessage: string | null;
  before: PreviewNodeSummary[];
  after: PreviewNodeSummary[];
  added: PreviewNodeSummary[];
  removed: PreviewNodeSummary[];
}

function errorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err || '未知错误');
}

export function evaluatePoolChangeState(input: PoolChangeEvalInput): PoolChangeEvalResult {
  if (input.isFetching) {
    return {
      busy: true,
      canConfirm: false,
      degradedBefore: false,
      fatalErrorMessage: null,
      beforeErrorMessage: null,
      before: [],
      after: [],
      added: [],
      removed: [],
    };
  }

  if (input.afterError) {
    return {
      busy: false,
      canConfirm: false,
      degradedBefore: false,
      fatalErrorMessage: errorText(input.afterError),
      beforeErrorMessage: input.beforeError ? errorText(input.beforeError) : null,
      before: [],
      after: [],
      added: [],
      removed: [],
    };
  }

  if (!input.afterNodes) {
    return {
      busy: false,
      canConfirm: false,
      degradedBefore: false,
      fatalErrorMessage: '预览返回缺少节点清单，请刷新页面或检查服务端版本后重试。',
      beforeErrorMessage: input.beforeError ? errorText(input.beforeError) : null,
      before: [],
      after: [],
      added: [],
      removed: [],
    };
  }

  if (input.beforeError || !input.beforeNodes) {
    return {
      busy: false,
      canConfirm: true,
      degradedBefore: true,
      fatalErrorMessage: null,
      beforeErrorMessage: input.beforeError ? errorText(input.beforeError) : '原配置未返回节点清单',
      before: [],
      after: input.afterNodes,
      added: input.afterNodes,
      removed: [],
    };
  }

  const beforeKeys = new Set(input.beforeNodes.map((n) => n.key));
  const afterKeys = new Set(input.afterNodes.map((n) => n.key));
  return {
    busy: false,
    canConfirm: true,
    degradedBefore: false,
    fatalErrorMessage: null,
    beforeErrorMessage: null,
    before: input.beforeNodes,
    after: input.afterNodes,
    added: input.afterNodes.filter((n) => !beforeKeys.has(n.key)),
    removed: input.beforeNodes.filter((n) => !afterKeys.has(n.key)),
  };
}
