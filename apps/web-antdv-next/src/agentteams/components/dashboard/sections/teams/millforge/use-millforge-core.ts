// 千锻（Millforge）弹窗共享状态——四 tab（注入 / 自定义团队 / 模块更新 /
// 注入历史）各持同一实例：源配置 → 导入 pack → 模板 spec → 编译预览 →
// 注入 → LLM 二次生成 → 注入历史。契约对齐工作台插件 useMillforgeCore
// （agentteams_connector/millforge_api.py），仪表盘侧只做 UI 适配。

import type {
  MillforgeBuildResult,
  MillforgeInjectionRec,
  MillforgeInjectRequest,
  MillforgeInjectResult,
  MillforgePack,
  MillforgePackIndex,
  MillforgeParseResult,
  MillforgePreflightTarget,
  MillforgeSource,
  MillforgeTemplateSpec,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';

import type { MaybeRefOrGetter } from 'vue';

import { computed, reactive, ref, shallowRef, toValue, watch } from 'vue';

import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError } from '@/lib/api-error';

/** 源 Segmented 三态（custom = custom_url 非空，kind 保持最后真实值）。 */
export type MillforgeSourceSeg = 'custom' | 'gitcode' | 'github';

/** 注入模式：mapping = 更新已选 Worker / create = 新建 Worker 并注入。 */
export type MillforgeInjectMode = 'create' | 'mapping';

/** create 模式行（role_id 随 build 角色固定；name/role/model 可编辑）。 */
export interface MillforgeCreateRow {
  key: string;
  role_id: string;
  name: string;
  role: 'team_leader' | 'worker';
  model: string;
}

/** 自定义团队（描述需求）表单 + 提示词 + LLM JSON 校验状态。 */
export interface MillforgeCustomState {
  members: string;
  task_types: string;
  runtime: string;
  pains: string;
  team_name: string;
  prompt: string;
  promptBusy: boolean;
  promptError: string;
  jsonText: string;
  parseBusy: boolean;
  parseError: string;
  parseResult: MillforgeParseResult | null;
}

const EMPTY_CUSTOM: MillforgeCustomState = {
  members: '',
  task_types: '',
  runtime: '',
  pains: '',
  team_name: '',
  prompt: '',
  promptBusy: false,
  promptError: '',
  jsonText: '',
  parseBusy: false,
  parseError: '',
  parseResult: null,
};

const EMPTY_SPEC: MillforgeTemplateSpec = {
  industry: '',
  domains: [],
  members: { leader: 1, workers: 2, critic: 0 },
};

/**
 * 千锻端点错误文案：旧 Controller 没有这些路由（404/405）时诚实降级为
 * 「控制器不支持」，其余原样保留上游错误体（不吞细节）。
 */
export function millforgeErrorText(error: unknown): string {
  if (
    error instanceof ApiError &&
    (error.status === 404 || error.status === 405)
  ) {
    return '控制器不支持该千锻端点（404/405）——需升级 Controller 后可用';
  }
  return error instanceof Error ? error.message : String(error);
}

const errText = millforgeErrorText;

/**
 * 编译错误美化：ApiError 消息形如 `API Error 422: {…json…}`（proxyRequest
 * 拼装），422 detail 是编译器失败对象（stage/error/stderr_tail）→ 分段可读。
 */
export function formatCompileError(error: unknown): string {
  const raw = errText(error);
  const match = /^(?:API Error|HTTP) \d{3}:\s*([\s\S]*)$/.exec(raw);
  const body = (match ? (match[1] ?? '') : raw).trim();
  if (body.startsWith('{')) {
    try {
      const detail = JSON.parse(body) as Record<string, unknown>;
      const stage = String(detail.stage || '');
      const message = String(detail.error || detail.detail || '');
      const tail = String(detail.stderr_tail || '').trim();
      let out = `编译失败${stage ? `（${stage}）` : ''}${message ? `：${message}` : ''}`;
      if (tail) out += `\n${tail.slice(-600)}`;
      return out;
    } catch {
      /* 非 JSON——原样返回 */
    }
  }
  return raw;
}

export interface MillforgeCompileOutcome {
  build: MillforgeBuildResult | null;
  error: string;
}

interface TeamMember {
  name: string;
  role: string;
}

/** 团队成员（团队 CR 的 leaderName + workerNames；角色取 Worker 投影）。 */
function teamMembers(
  team: TeamResponse,
  workers: WorkerResponse[],
): TeamMember[] {
  const byName = new Map(
    workers.map((worker) => [worker.name, worker] as const),
  );
  const names = (team.workerNames ?? []).filter(
    (name) => !team.leaderName || name !== team.leaderName,
  );
  const members: TeamMember[] = [];
  if (team.leaderName) {
    members.push({
      name: team.leaderName,
      role: byName.get(team.leaderName)?.role || 'team_leader',
    });
  }
  for (const name of names) {
    members.push({ name, role: byName.get(name)?.role || 'worker' });
  }
  return members;
}

/** 按角色预填 mapping：leader 角色 → team_leader 成员，其余 → worker 成员（按序）。 */
export function buildMapping(
  roles: { kind: string; role: string }[],
  members: TeamMember[],
): Record<string, string> {
  const leaders = members.filter((member) => member.role === 'team_leader');
  const others = members.filter((member) => member.role !== 'team_leader');
  let leaderIndex = 0;
  let workerIndex = 0;
  const mapping: Record<string, string> = {};
  for (const role of roles) {
    if (role.kind === 'leader') {
      const member = leaders[leaderIndex];
      if (member) mapping[role.role] = member.name;
      leaderIndex += 1;
    } else {
      const member = others[workerIndex];
      if (member) mapping[role.role] = member.name;
      workerIndex += 1;
    }
  }
  return mapping;
}

interface UseMillforgeCoreOptions {
  team: MaybeRefOrGetter<TeamResponse>;
  workers: MaybeRefOrGetter<WorkerResponse[]>;
  /** 注入完成（含部分失败——读回状态已落）后刷新团队抽屉数据。 */
  onInjected?: () => void;
}

/** 与原版 `useState` 的 setter 同形：传新值，或传「旧值 → 新值」的函数。 */
type SetterArg<T> = ((previous: T) => T) | T;

function resolveNext<T>(next: SetterArg<T>, previous: T): T {
  return typeof next === 'function'
    ? (next as (previous: T) => T)(previous)
    : next;
}

export function useMillforgeCore({
  team,
  workers,
  onInjected,
}: UseMillforgeCoreOptions) {
  const teamName = computed(() => toValue(team).name);

  // ── 源配置（Segmented 切换即 PUT 持久化；文本输入失焦持久化）──
  const source = shallowRef<MillforgeSource | null>(null);
  const sourceError = ref('');
  const gitRef = ref('main');
  const importing = ref(false);
  const importMsg = shallowRef<null | { ok: boolean; text: string }>(null);

  async function loadSource() {
    sourceError.value = '';
    try {
      source.value = await agentteamsApi.getMillforgeSource();
    } catch (error) {
      sourceError.value = errText(error);
    }
  }
  void loadSource();

  // Segmented 的「用户意图」：custom 只在本地状态生效（custom_url 为空也能停住），
  // 持久化成功后回到派生值。
  const segIntent = ref<MillforgeSourceSeg | null>(null);

  async function persistSource(patch: {
    custom_url?: string;
    kind?: string;
    repo?: string;
  }) {
    sourceError.value = '';
    try {
      source.value = await agentteamsApi.putMillforgeSource(patch);
      segIntent.value = null;
    } catch (error) {
      sourceError.value = errText(error);
    }
  }

  const seg = computed<MillforgeSourceSeg>(() => {
    if (segIntent.value) return segIntent.value;
    const current = source.value;
    if (!current) return 'github';
    if (current.custom_url) return 'custom';
    return current.kind === 'gitcode' ? 'gitcode' : 'github';
  });

  function changeSeg(next: MillforgeSourceSeg) {
    if (!source.value) return;
    if (next === 'custom') {
      // 只切本地意图：custom_url 为空也能停在「自定义」并显示 URL 输入。
      segIntent.value = 'custom';
      return;
    }
    void persistSource({ kind: next, custom_url: '' });
  }

  function persistRepo(repo: string) {
    if (!source.value) return;
    void persistSource({ kind: source.value.kind, repo, custom_url: '' });
  }

  function persistCustomUrl(url: string) {
    if (!source.value) return;
    // 空串 = 清空自定义（回到 kind+repo 派生）——带 kind 防 400（repo 现值兜底）。
    void persistSource({
      kind: source.value.kind,
      repo: source.value.repo,
      custom_url: url,
    });
  }

  // ── 导入 / pack 列表 ──
  const packs = shallowRef<MillforgePack[]>([]);
  const packsLoading = ref(true);
  const packsError = ref('');
  const pack = ref('');

  async function loadPacks() {
    packsLoading.value = true;
    packsError.value = '';
    try {
      const data = await agentteamsApi.getMillforgePacks();
      packs.value = data.packs ?? [];
    } catch (error) {
      packsError.value = errText(error);
    } finally {
      packsLoading.value = false;
    }
  }
  void loadPacks();

  // 无选中（或选中已删）→ 自动选首个（优先 INDEX 可解析的）。
  watch(packs, (list) => {
    const current = pack.value;
    if (list.length === 0) {
      pack.value = '';
      return;
    }
    if (list.some((candidate) => candidate.pack === current)) return;
    pack.value = (list.find(
      (candidate) => candidate.index && !candidate.parse_error,
    ) || list[0])!.pack;
  });

  const activePack = computed<MillforgePack | null>(
    () =>
      packs.value.find((candidate) => candidate.pack === pack.value) ?? null,
  );
  const index = computed<MillforgePackIndex | null>(
    () => activePack.value?.index ?? null,
  );

  async function doImport(): Promise<boolean> {
    importing.value = true;
    importMsg.value = null;
    sourceError.value = '';
    try {
      const data = await agentteamsApi.importMillforgePack(
        gitRef.value.trim() || 'main',
      );
      importMsg.value = {
        ok: true,
        text: `导入成功：${data.pack}（${data.files} 个文件，commit ${String(data.commit || '').slice(0, 7)}${data.has_compiler ? '' : '，未含编译器'}）`,
      };
      await loadPacks();
      pack.value = data.pack;
      return true;
    } catch (error) {
      const text = errText(error);
      importMsg.value = { ok: false, text };
      sourceError.value = text;
      return false;
    } finally {
      importing.value = false;
    }
  }

  // ── 模板 spec（industry 单选 + domains 多选 + 整队组合 + members + lang）──
  const spec = shallowRef<MillforgeTemplateSpec>(EMPTY_SPEC);
  const lang = ref<'en' | 'zh'>('zh');
  const comboWarning = ref('');

  function pickCombo(comboId: string) {
    const combo =
      index.value?.teams.find((candidate) => candidate.id === comboId) || null;
    if (!combo) {
      comboWarning.value = '';
      spec.value = { ...spec.value, team_combo: '' };
      return;
    }
    const num = (value: string, fallback: number) => {
      const parsed = Number.parseInt(String(value).replaceAll(/\D/g, ''), 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
    };
    // 级联：组合的 domains 须属于（组合自带/当前所选）industry；
    // INDEX 无 industry 字段（旧包）时跳过校验——诚实降级。
    const previous = spec.value;
    const nextIndustry = combo.industry || previous.industry || '';
    let domains = combo.domains
      ? combo.domains
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean)
      : previous.domains || [];
    let warning = '';
    const domainEntries = (index.value?.domain ?? []).filter(
      (entry) => entry.id,
    );
    const hasIndustryInfo = domainEntries.some((entry) => entry.industry);
    if (nextIndustry && hasIndustryInfo && domains.length > 0) {
      const belonging = new Set(
        domainEntries
          .filter((entry) => entry.industry === nextIndustry)
          .map((entry) => entry.id),
      );
      if (!domains.every((domain) => belonging.has(domain))) {
        domains = [];
        warning = '整队组合的领域不属于所选行业——已清空 domains（可手动补选）';
      }
    }
    comboWarning.value = warning;
    spec.value = {
      team_combo: combo.id,
      industry: nextIndustry,
      domains,
      members: {
        leader: num(combo.members.leader, previous.members?.leader || 1),
        workers: num(combo.members.workers, previous.members?.workers || 2),
        critic: num(combo.members.critic, previous.members?.critic || 0),
      },
    };
  }

  // ── 编译预览 ──
  const build = shallowRef<MillforgeBuildResult | null>(null);
  const compiling = ref(false);
  const compileError = ref('');

  async function compileWithTemplate(
    targetTeam: string,
  ): Promise<MillforgeCompileOutcome> {
    if (!pack.value)
      return { build: null, error: '尚未导入模板包——先选择源并导入' };
    compiling.value = true;
    compileError.value = '';
    try {
      const result = await agentteamsApi.compileMillforge({
        pack: pack.value,
        team: targetTeam,
        lang: lang.value,
        template: {
          team_combo: spec.value.team_combo || undefined,
          industry: spec.value.industry || undefined,
          domains: spec.value.domains || [],
          members: spec.value.members || EMPTY_SPEC.members,
        },
      });
      build.value = result;
      return { build: result, error: '' };
    } catch (error) {
      const message = formatCompileError(error);
      build.value = null;
      compileError.value = message;
      return { build: null, error: message };
    } finally {
      compiling.value = false;
    }
  }

  async function compileWithTeamJson(
    targetTeam: string,
    teamJson: Record<string, unknown>,
  ): Promise<MillforgeCompileOutcome> {
    if (!pack.value)
      return { build: null, error: '尚未导入模板包——先选择源并导入' };
    compiling.value = true;
    compileError.value = '';
    try {
      const result = await agentteamsApi.compileMillforge({
        pack: pack.value,
        team: targetTeam,
        lang: lang.value,
        team_json: teamJson,
      });
      build.value = result;
      return { build: result, error: '' };
    } catch (error) {
      const message = formatCompileError(error);
      build.value = null;
      compileError.value = message;
      return { build: null, error: message };
    } finally {
      compiling.value = false;
    }
  }

  // ── 注入（mapping / create；逐项结果 + partial）──
  const injectMode = ref<MillforgeInjectMode>('mapping');
  const mapping = shallowRef<Record<string, string>>({});
  const createRows = shallowRef<MillforgeCreateRow[]>([]);
  const applySoul = ref(true);
  const injecting = ref(false);
  const injectError = ref('');
  const injectResult = shallowRef<MillforgeInjectResult | null>(null);
  const soulConflicts = shallowRef<MillforgePreflightTarget[] | null>(null);
  const pendingInjectTeam = ref('');

  // 新 build 产出 → 按角色初始化 mapping（按团队现有成员预填）/ createRows（名留空）。
  watch(build, (current) => {
    if (!current) {
      mapping.value = {};
      createRows.value = [];
      return;
    }
    mapping.value = buildMapping(
      current.roles,
      teamMembers(toValue(team), toValue(workers)),
    );
    createRows.value = current.roles.map((role) => ({
      key: role.role,
      role_id: role.role,
      name: '',
      role: role.kind === 'leader' ? 'team_leader' : 'worker',
      model: '',
    }));
    injectResult.value = null;
    injectError.value = '';
  });

  let lastInjected: MillforgeInjectResult | null = null;
  watch(injectResult, (result) => {
    if (result && result !== lastInjected) {
      lastInjected = result;
      onInjected?.();
    }
  });

  async function confirmSoulOverwrite() {
    const targetTeam = pendingInjectTeam.value;
    soulConflicts.value = null;
    if (targetTeam) await doInject(targetTeam, true);
  }

  function cancelSoulOverwrite() {
    soulConflicts.value = null;
    pendingInjectTeam.value = '';
  }

  async function rollbackSoul(worker: string): Promise<boolean> {
    try {
      const result = await agentteamsApi.rollbackMillforgeSoul(worker);
      return Boolean(result?.verified);
    } catch (error) {
      injectError.value = errText(error);
      return false;
    }
  }

  async function doInject(
    targetTeam: string,
    overwrite = false,
  ): Promise<MillforgeInjectResult | null> {
    const current = build.value;
    if (!current) return null;
    const coreSkill = false; // AgentTeams 1.2.6 起 core 已集成在 TeamHarness，只注入 SOUL
    if (injectMode.value === 'mapping') {
      const selected: Record<string, string> = {};
      for (const [roleId, worker] of Object.entries(mapping.value)) {
        const trimmed = (worker || '').trim();
        if (trimmed) selected[roleId] = trimmed;
      }
      if (Object.keys(selected).length === 0) {
        injectError.value = '至少选择 1 个现有 Worker（mapping）';
        return null;
      }
      // 预检：现有 SOUL 与 build 不同时先让用户确认（不静默覆盖）。
      if (!overwrite) {
        try {
          const preflight = await agentteamsApi.preflightMillforgeSouls(
            current.build_id,
            selected,
          );
          if ((preflight.conflict_count || 0) > 0) {
            soulConflicts.value = (preflight.targets || []).filter(
              (target) => target.state === 'differs',
            );
            pendingInjectTeam.value = targetTeam;
            return null;
          }
        } catch {
          /* 预检失败不阻断：注入侧仍有 409 兜底 */
        }
      }
      injecting.value = true;
      injectError.value = '';
      try {
        const request: MillforgeInjectRequest = {
          build_id: current.build_id,
          team: targetTeam,
          mapping: selected,
          create_workers: [],
          core_skill: coreSkill,
          apply_soul: applySoul.value,
          overwrite,
        };
        const result = await agentteamsApi.injectMillforge(request);
        injectResult.value = result;
        soulConflicts.value = null;
        return result;
      } catch (error) {
        injectError.value = errText(error);
        return null;
      } finally {
        injecting.value = false;
      }
    }
    const rows = createRows.value.filter((row) => (row.name || '').trim());
    if (rows.length === 0) {
      injectError.value = '请填写至少 1 个新建 Worker 名（create_workers）';
      return null;
    }
    const invalid = rows.filter(
      (row) => !/^[a-z0-9][a-z0-9-]{0,63}$/.test(row.name.trim()),
    );
    if (invalid.length > 0) {
      injectError.value = `Worker 名须小写字母/数字/-（≤64 字符）：${invalid.map((row) => row.name.trim()).join('、')}`;
      return null;
    }
    injecting.value = true;
    injectError.value = '';
    try {
      const result = await agentteamsApi.injectMillforge({
        build_id: current.build_id,
        team: targetTeam,
        mapping: {},
        create_workers: rows.map((row) => ({
          name: row.name.trim(),
          role_id: row.role_id,
          role: row.role,
          model: (row.model || '').trim() || undefined,
          runtime: 'qwenpaw',
        })),
        core_skill: coreSkill,
        apply_soul: applySoul.value,
        overwrite,
      });
      injectResult.value = result;
      return result;
    } catch (error) {
      injectError.value = errText(error);
      return null;
    } finally {
      injecting.value = false;
    }
  }

  // ── 自定义团队（描述需求 → 提示词 → LLM JSON 校验）──
  const custom = shallowRef<MillforgeCustomState>(EMPTY_CUSTOM);

  function setCustom(next: SetterArg<MillforgeCustomState>) {
    custom.value = resolveNext(next, custom.value);
  }

  async function genPrompt() {
    if (!pack.value) {
      setCustom((state) => ({
        ...state,
        promptError: '尚未导入模板包——先选择源并导入',
      }));
      return;
    }
    setCustom((state) => ({ ...state, promptBusy: true, promptError: '' }));
    try {
      const form = custom.value;
      const result = await agentteamsApi.promptMillforge(pack.value, {
        members: form.members,
        task_types: form.task_types,
        runtime: form.runtime,
        pains: form.pains,
        team_name: form.team_name,
      });
      setCustom((state) => ({ ...state, prompt: result.prompt }));
    } catch (error) {
      setCustom((state) => ({ ...state, promptError: errText(error) }));
    } finally {
      setCustom((state) => ({ ...state, promptBusy: false }));
    }
  }

  async function parseJson() {
    if (!pack.value) {
      setCustom((state) => ({
        ...state,
        parseError: '尚未导入模板包——先选择源并导入',
      }));
      return;
    }
    const jsonText = custom.value.jsonText;
    if (!(jsonText || '').trim()) {
      setCustom((state) => ({
        ...state,
        parseError: '先粘贴 LLM 返回的 JSON 文本',
      }));
      return;
    }
    setCustom((state) => ({
      ...state,
      parseBusy: true,
      parseError: '',
      parseResult: null,
    }));
    try {
      const result = await agentteamsApi.parseMillforgeTeamJson(
        pack.value,
        jsonText,
      );
      setCustom((state) => ({ ...state, parseResult: result }));
    } catch (error) {
      setCustom((state) => ({ ...state, parseError: errText(error) }));
    } finally {
      setCustom((state) => ({ ...state, parseBusy: false }));
    }
  }

  // ── 注入历史（GET /millforge/injections，留 50）──
  const injections = shallowRef<MillforgeInjectionRec[]>([]);
  const injLoading = ref(false);
  const injError = ref('');

  async function loadInjections() {
    injLoading.value = true;
    injError.value = '';
    try {
      const data = await agentteamsApi.getMillforgeInjections();
      injections.value = data.injections ?? [];
    } catch (error) {
      injections.value = [];
      injError.value = errText(error);
    } finally {
      injLoading.value = false;
    }
  }
  void loadInjections();

  return reactive({
    teamName,
    // 源
    source,
    sourceError,
    seg,
    changeSeg,
    persistRepo,
    persistCustomUrl,
    ref: gitRef,
    setRef: (next: string) => {
      gitRef.value = next;
    },
    importing,
    importMsg,
    doImport,
    loadSource,
    // pack
    packs,
    packsLoading,
    packsError,
    loadPacks,
    pack,
    setPack: (next: SetterArg<string>) => {
      pack.value = resolveNext(next, pack.value);
    },
    activePack,
    index,
    // spec
    spec,
    setSpec: (next: SetterArg<MillforgeTemplateSpec>) => {
      spec.value = resolveNext(next, spec.value);
    },
    pickCombo,
    comboWarning,
    setComboWarning: (next: string) => {
      comboWarning.value = next;
    },
    lang,
    setLang: (next: 'en' | 'zh') => {
      lang.value = next;
    },
    // 编译
    build,
    compiling,
    compileError,
    compileWithTemplate,
    compileWithTeamJson,
    // 注入
    injectMode,
    setInjectMode: (next: MillforgeInjectMode) => {
      injectMode.value = next;
    },
    mapping,
    setMapping: (next: SetterArg<Record<string, string>>) => {
      mapping.value = resolveNext(next, mapping.value);
    },
    createRows,
    setCreateRows: (next: SetterArg<MillforgeCreateRow[]>) => {
      createRows.value = resolveNext(next, createRows.value);
    },
    applySoul,
    setApplySoul: (next: boolean) => {
      applySoul.value = next;
    },
    injecting,
    injectError,
    injectResult,
    doInject,
    soulConflicts,
    confirmSoulOverwrite,
    cancelSoulOverwrite,
    rollbackSoul,
    // 自定义
    custom,
    setCustom,
    genPrompt,
    parseJson,
    // 历史
    injections,
    injLoading,
    injError,
    loadInjections,
  });
}

export type MillforgeCore = ReturnType<typeof useMillforgeCore>;
export type { TeamMember };
