import type {
  CreateElicitationRequest,
  NewSessionResponse,
  PermissionOption,
  Plan,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionConfigSelectOption,
  ToolCall,
  ToolCallContent,
  ToolCallStatus,
  ToolCallUpdate,
  ToolKind,
} from '@agentclientprotocol/sdk/unstable'
import type {
  AcpDiffStats,
  AcpModeInfo,
  AcpModelInfo,
  AcpPermissionDecision,
  AcpPermissionRequest,
  AcpPlanEntry,
  AcpQuestionField,
  AcpQuestionRequest,
  AcpThinkingOption,
  AcpToolCallItem,
  AcpToolKind,
  AcpToolStatus,
} from '@md/shared/types'
import {
  groupVariantModels,
  parseVariantModelId,
  sortThinkingOptions,
} from '@md/shared/utils/acp-thinking'
import { computeCompactDiff } from '@md/shared/utils/compact-diff'

export interface UnstableSessionModelState {
  currentModelId?: string | null
  availableModels?: Array<{
    modelId: string
    name?: string | null
    description?: string | null
  }> | null
}

export type ExtendedNewSessionResponse = NewSessionResponse & {
  models?: UnstableSessionModelState | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === `object` && value !== null && !Array.isArray(value)
}

export function isMethodNotFoundError(error: unknown): boolean {
  if (typeof error === `object` && error !== null && `code` in error && (error as { code?: unknown }).code === -32601)
    return true
  const msg = error instanceof Error ? error.message : String(error)
  return /method not found/i.test(msg)
}

function readString(record: Record<string, unknown> | null, keys: string[]): string | undefined {
  if (!record)
    return undefined
  for (const key of keys) {
    const value = record[key]
    if (typeof value === `string` && value.trim())
      return value
  }
  return undefined
}

function readStringAllowEmpty(record: Record<string, unknown> | null, keys: string[]): string | undefined {
  if (!record)
    return undefined
  for (const key of keys) {
    const value = record[key]
    if (typeof value === `string`)
      return value
  }
  return undefined
}

export function flattenSelectConfigOptions(
  options: Array<SessionConfigSelectOption | { group: string, name: string, options: SessionConfigSelectOption[] }>,
): SessionConfigSelectOption[] {
  const result: SessionConfigSelectOption[] = []
  for (const item of options) {
    if (`options` in item && Array.isArray(item.options)) {
      result.push(...item.options)
    }
    else if (`value` in item) {
      result.push(item)
    }
  }
  return result
}

export function findSelectConfigOption(
  configOptions: SessionConfigOption[] | null | undefined,
  category: `model` | `mode` | `thought_level`,
): (SessionConfigOption & { type: `select` }) | null {
  if (!configOptions?.length)
    return null

  const byCategory = configOptions.find(
    opt => opt.type === `select` && opt.category === category,
  )
  if (byCategory && byCategory.type === `select`)
    return byCategory

  const byId = configOptions.find(
    opt => opt.type === `select` && opt.id.toLowerCase() === category,
  )
  if (byId && byId.type === `select`)
    return byId

  return null
}

/**
 * Resolves the active `models.availableModels` ID after a `config_option_update` when
 * the agent splits effort-parameterized model IDs (e.g. `gemini-3.8-flash-low` or
 * `gpt-6-astra[xhigh]`) into separate `model` + `thought_level` config options.
 */
export function resolveCurrentModelFromConfigOptions(
  configOptions: SessionConfigOption[] | null | undefined,
  availableModels: readonly AcpModelInfo[],
  currentModelId: string | null,
): string | null {
  const modelOption = findSelectConfigOption(configOptions, `model`)
  const baseModel = modelOption?.currentValue?.trim() || null
  if (!baseModel)
    return currentModelId

  const availableIds = new Set(availableModels.map(m => m.id))
  const thoughtOption = findSelectConfigOption(configOptions, `thought_level`)
  const thought = thoughtOption?.currentValue?.trim() || null

  if (thought) {
    const dashCandidate = `${baseModel}-${thought}`
    if (availableIds.has(dashCandidate))
      return dashCandidate
    const bracketCandidate = `${baseModel}[${thought}]`
    if (availableIds.has(bracketCandidate))
      return bracketCandidate
  }

  if (
    currentModelId
    && availableIds.has(currentModelId)
    && (
      currentModelId === baseModel
      || currentModelId.startsWith(`${baseModel}-`)
      || currentModelId.startsWith(`${baseModel}[`)
    )
  ) {
    return currentModelId
  }

  if (availableIds.has(baseModel))
    return baseModel

  return currentModelId
}

export function deriveThinkingFromConfigOptions(
  configOptions: SessionConfigOption[] | null | undefined,
): {
  configId: string | null
  options: AcpThinkingOption[]
  currentLevel: string | null
} {
  const thoughtOption = findSelectConfigOption(configOptions, `thought_level`)
  if (!thoughtOption)
    return { configId: null, options: [], currentLevel: null }

  const flat = flattenSelectConfigOptions(thoughtOption.options)
  const options = sortThinkingOptions(flat.map(opt => ({
    id: opt.value,
    name: opt.name || opt.value,
    ...(opt.description ? { description: opt.description } : {}),
  })))

  return {
    configId: thoughtOption.id,
    options,
    currentLevel: thoughtOption.currentValue?.trim() || null,
  }
}

export function deriveModelsFromSessionResponse(response: ExtendedNewSessionResponse): {
  models: AcpModelInfo[]
  rawModels: AcpModelInfo[]
  hasVariants: boolean
  currentModelId: string | null
  currentRawModelId: string | null
  currentThinkingLevel: string | null
  thinkingOptions: AcpThinkingOption[]
  thinkingConfigId: string | null
  source: `models` | `configOptions` | `none`
} {
  const thoughtState = deriveThinkingFromConfigOptions(response.configOptions)
  const modelConfig = findSelectConfigOption(response.configOptions, `model`)
  const configModelOptions = modelConfig ? flattenSelectConfigOptions(modelConfig.options) : undefined

  if (response.models?.availableModels?.length) {
    const rawCurrentModelId = response.models.currentModelId ?? null
    const rawModels: AcpModelInfo[] = response.models.availableModels.map(m => ({
      id: m.modelId,
      name: m.name || m.modelId,
      description: m.description ?? undefined,
      isDefault: rawCurrentModelId === m.modelId,
    }))

    const grouped = groupVariantModels({
      rawModels,
      configModelOptions,
      thoughtConfigOptions: thoughtState.options,
    })

    if (grouped.hasVariants) {
      const parsed = parseVariantModelId(rawCurrentModelId, grouped.models)
      const currentModel = parsed.baseModelId
        ? grouped.models.find(m => m.id === parsed.baseModelId)
        : undefined
      const currentThinkingLevel = currentModel?.thinkingVariantIds
        ? (parsed.thinkingLevel ?? thoughtState.currentLevel ?? currentModel.defaultThinkingLevel ?? null)
        : null
      return {
        models: grouped.models,
        rawModels,
        hasVariants: true,
        currentModelId: parsed.baseModelId,
        currentRawModelId: rawCurrentModelId,
        currentThinkingLevel,
        // Per-model variant lists are authoritative; never leak another model's configOption list.
        thinkingOptions: [],
        thinkingConfigId: thoughtState.configId,
        source: `models`,
      }
    }

    return {
      models: grouped.models,
      rawModels,
      hasVariants: false,
      currentModelId: rawCurrentModelId,
      currentRawModelId: rawCurrentModelId,
      currentThinkingLevel: thoughtState.currentLevel,
      thinkingOptions: thoughtState.options,
      thinkingConfigId: thoughtState.configId,
      source: `models`,
    }
  }

  if (modelConfig && configModelOptions) {
    const rawCurrentModelId = modelConfig.currentValue || null
    const rawModels: AcpModelInfo[] = configModelOptions.map(opt => ({
      id: opt.value,
      name: opt.name || opt.value,
      description: opt.description ?? undefined,
      isDefault: rawCurrentModelId === opt.value,
    }))

    const grouped = groupVariantModels({
      rawModels,
      thoughtConfigOptions: thoughtState.options,
    })

    if (grouped.hasVariants) {
      const parsed = parseVariantModelId(rawCurrentModelId, grouped.models)
      const currentModel = parsed.baseModelId
        ? grouped.models.find(m => m.id === parsed.baseModelId)
        : undefined
      const currentThinkingLevel = currentModel?.thinkingVariantIds
        ? (parsed.thinkingLevel ?? thoughtState.currentLevel ?? currentModel.defaultThinkingLevel ?? null)
        : null
      return {
        models: grouped.models,
        rawModels,
        hasVariants: true,
        currentModelId: parsed.baseModelId,
        currentRawModelId: rawCurrentModelId,
        currentThinkingLevel,
        thinkingOptions: [],
        thinkingConfigId: thoughtState.configId,
        source: `configOptions`,
      }
    }

    return {
      models: grouped.models,
      rawModels,
      hasVariants: false,
      currentModelId: rawCurrentModelId,
      currentRawModelId: rawCurrentModelId,
      currentThinkingLevel: thoughtState.currentLevel,
      thinkingOptions: thoughtState.options,
      thinkingConfigId: thoughtState.configId,
      source: `configOptions`,
    }
  }

  return {
    models: [],
    rawModels: [],
    hasVariants: false,
    currentModelId: null,
    currentRawModelId: null,
    currentThinkingLevel: thoughtState.currentLevel,
    thinkingOptions: thoughtState.options,
    thinkingConfigId: thoughtState.configId,
    source: `none`,
  }
}

export function deriveModesFromSessionResponse(response: ExtendedNewSessionResponse): {
  modes: AcpModeInfo[]
  currentModeId: string | null
  source: `modes` | `configOptions` | `none`
} {
  if (response.modes?.availableModes?.length) {
    return {
      modes: response.modes.availableModes.map(mode => ({
        id: mode.id,
        name: mode.name,
        description: mode.description ?? undefined,
      })),
      currentModeId: response.modes.currentModeId ?? null,
      source: `modes`,
    }
  }

  const modeConfig = findSelectConfigOption(response.configOptions, `mode`)
  if (modeConfig) {
    const flat = flattenSelectConfigOptions(modeConfig.options)
    return {
      modes: flat.map(opt => ({
        id: opt.value,
        name: opt.name || opt.value,
        description: opt.description ?? undefined,
      })),
      currentModeId: modeConfig.currentValue || null,
      source: `configOptions`,
    }
  }

  return {
    modes: [],
    currentModeId: null,
    source: `none`,
  }
}

const KNOWN_TOOL_KINDS = new Set<AcpToolKind>([
  `read`,
  `edit`,
  `delete`,
  `move`,
  `search`,
  `execute`,
  `think`,
  `fetch`,
  `switch_mode`,
  `other`,
])

export function normalizeToolKind(kind: ToolKind | string | null | undefined): AcpToolKind {
  if (kind && KNOWN_TOOL_KINDS.has(kind as AcpToolKind))
    return kind as AcpToolKind
  return `other`
}

export function normalizeToolStatus(status: ToolCallStatus | string | null | undefined): AcpToolStatus {
  switch (status) {
    case `completed`:
      return `completed`
    case `failed`:
      return `failed`
    case `in_progress`:
      return `in_progress`
    case `pending`:
    default:
      return `pending`
  }
}

function extractTextFromToolContent(content: ToolCallContent[] | null | undefined): string | undefined {
  if (!content?.length)
    return undefined
  const texts: string[] = []
  for (const item of content) {
    if (item.type === `content` && item.content.type === `text` && item.content.text)
      texts.push(item.content.text)
  }
  return texts.length > 0 ? texts.join(`\n`) : undefined
}

function extractDiffFromToolContent(content: ToolCallContent[] | null | undefined): {
  path?: string
  oldText?: string
  newText?: string
} | null {
  if (!content?.length)
    return null
  for (const item of content) {
    if (item.type === `diff`) {
      return {
        path: item.path,
        oldText: item.oldText ?? undefined,
        newText: item.newText,
      }
    }
  }
  return null
}

function extractCommandFromRawInput(rawInput: Record<string, unknown> | null, kind: AcpToolKind): string | undefined {
  if (kind !== `execute`)
    return undefined
  const direct = readString(rawInput, [`command`, `cmd`, `script`, `CommandLine`])
  if (!direct)
    return undefined
  const args = rawInput?.args
  if (Array.isArray(args) && args.length > 0) {
    const renderedArgs = args.filter((a): a is string => typeof a === `string`).join(` `)
    return renderedArgs ? `${direct} ${renderedArgs}` : direct
  }
  return direct
}

export function mergeToolCallSnapshot(
  previous: AcpToolCallItem | undefined,
  update: ToolCall | ToolCallUpdate,
): AcpToolCallItem {
  const toolKind = update.kind ? normalizeToolKind(update.kind) : (previous?.toolKind ?? `other`)
  const status = update.status ? normalizeToolStatus(update.status) : (previous?.status ?? `pending`)
  const title = update.title ?? previous?.title ?? update.toolCallId

  const rawInput = isRecord(update.rawInput) ? update.rawInput : null
  const rawOutput = isRecord(update.rawOutput) ? update.rawOutput : null
  const rawOutputText = typeof update.rawOutput === `string` && update.rawOutput.trim()
    ? update.rawOutput
    : undefined
  const diff = extractDiffFromToolContent(update.content)
  const contentText = extractTextFromToolContent(update.content)

  const filePath
    = diff?.path
      ?? update.locations?.[0]?.path
      ?? readString(rawInput, [`path`, `filePath`, `file_path`, `file`, `Path`, `target`])
      ?? previous?.filePath

  const command
    = extractCommandFromRawInput(rawInput, toolKind)
      ?? previous?.command
      ?? (toolKind === `execute` ? title || undefined : undefined)
  const rawOldText = diff?.oldText ?? readStringAllowEmpty(rawInput, [`oldText`, `oldString`, `old_string`, `old_text`, `Target`])
  const rawNewText
    = toolKind === `delete`
      ? (diff?.newText ?? (rawOldText !== undefined ? `` : undefined))
      : (diff?.newText ?? readStringAllowEmpty(rawInput, [`newText`, `newString`, `new_string`, `new_text`, `content`, `Replacement`, `Content`]))

  let detail = contentText ?? previous?.detail
  if (!detail) {
    if (toolKind === `search`)
      detail = readString(rawInput, [`query`, `pattern`]) ?? title
    else if (toolKind === `fetch`)
      detail = readString(rawInput, [`url`, `uri`]) ?? title
    else if (toolKind === `execute`)
      detail = command
    else if (filePath)
      detail = filePath
  }

  const isEditLike = toolKind === `edit` || toolKind === `delete` || toolKind === `move`
  const explicitPatch = isEditLike ? readString(rawInput, [`patch`, `diff`, `unifiedDiff`]) : undefined
  const rawUnifiedDiff = isEditLike ? (explicitPatch ?? contentText) : undefined

  let unifiedDiff = previous?.unifiedDiff
  let diffStats: AcpDiffStats | undefined = previous?.diffStats

  if (isEditLike && (rawOldText !== undefined || rawNewText !== undefined || rawUnifiedDiff !== undefined)) {
    const compact = computeCompactDiff({
      oldText: rawOldText,
      newText: rawNewText,
      unifiedDiff: rawUnifiedDiff,
    })
    // Plain status/error text in `content` has no +/- hunks; do not let it overwrite a real diff.
    const fromPlainContentText = rawOldText === undefined && rawNewText === undefined && explicitPatch === undefined
    if (!fromPlainContentText || compact.stats.hasChanges) {
      unifiedDiff = compact.unifiedDiff || undefined
      diffStats = compact.stats
    }
  }

  const error
    = status === `failed`
      ? (readString(rawOutput, [`error`, `message`]) ?? rawOutputText ?? contentText ?? previous?.error ?? `Tool call failed`)
      : undefined

  return {
    id: update.toolCallId,
    title,
    toolKind,
    status,
    detail,
    filePath,
    command,
    unifiedDiff,
    diffStats,
    error,
  }
}

export function mapPlanToEntries(plan: Plan): AcpPlanEntry[] {
  return plan.entries.map(entry => ({
    content: entry.content,
    status: entry.status,
    priority: entry.priority,
  }))
}

export function mapPermissionRequest(
  requestId: string,
  sessionId: string,
  params: RequestPermissionRequest,
  toolSnapshot?: AcpToolCallItem,
): AcpPermissionRequest {
  const merged = mergeToolCallSnapshot(toolSnapshot, params.toolCall)
  return {
    requestId,
    sessionId,
    toolCallId: params.toolCall.toolCallId,
    title: merged.title,
    toolKind: merged.toolKind,
    command: merged.command,
    detail: merged.detail,
    filePath: merged.filePath,
    unifiedDiff: merged.unifiedDiff,
    diffStats: merged.diffStats,
    options: params.options.map(opt => ({
      optionId: opt.optionId,
      name: opt.name,
      kind: opt.kind,
    })),
  }
}

/**
 * Maps a session-scoped form elicitation to a question card. Only string fields (free text or a
 * single choice via `enum` / `oneOf`) are rendered; anything else returns null so the caller declines.
 */
export function mapQuestionRequest(
  requestId: string,
  sessionId: string,
  params: CreateElicitationRequest,
): AcpQuestionRequest | null {
  if (params.mode !== `form` || !(`sessionId` in params) || params.sessionId !== sessionId)
    return null
  const schema = (params as { requestedSchema?: { properties?: Record<string, unknown>, required?: string[] | null } }).requestedSchema
  const properties = Object.entries(schema?.properties ?? {})
  if (properties.length === 0)
    return null
  const required = new Set(schema?.required ?? [])
  const fields: AcpQuestionField[] = []
  for (const [name, raw] of properties) {
    const prop = raw as {
      type?: unknown
      title?: string | null
      description?: string | null
      enum?: string[] | null
      oneOf?: Array<{ const: string, title: string, description?: string | null }> | null
    }
    if (prop.type !== `string`)
      return null
    const options = prop.oneOf?.length
      ? prop.oneOf.map(o => ({ value: o.const, title: o.title || o.const, ...(o.description ? { description: o.description } : {}) }))
      : prop.enum?.map(v => ({ value: v, title: v }))
    fields.push({
      name,
      required: required.has(name),
      ...(prop.title ? { title: prop.title } : {}),
      ...(prop.description ? { description: prop.description } : {}),
      ...(options?.length ? { options } : {}),
    })
  }
  return { requestId, sessionId, message: params.message, fields }
}

// Allow once only: an "always" answer would write a permanent grant into the agent's own settings.
// Without an allow-once option the request falls through to the UI as a normal permission card.
export function selectAutoAcceptOption(options: PermissionOption[]): PermissionOption | null {
  return options.find(opt => opt.kind === `allow_once`) ?? null
}

export function buildPermissionResponse(
  options: PermissionOption[],
  decision: AcpPermissionDecision,
  explicitOptionId?: string,
): RequestPermissionResponse {
  if (explicitOptionId && options.some(opt => opt.optionId === explicitOptionId)) {
    return {
      outcome: {
        outcome: `selected`,
        optionId: explicitOptionId,
      },
    }
  }

  if (decision === `allow_once`) {
    // Never fall back to `allow_always` when the user only approved once.
    const opt = options.find(o => o.kind === `allow_once`)
      ?? options.find(o => o.kind.startsWith(`allow`) && o.kind !== `allow_always`)
    if (opt)
      return { outcome: { outcome: `selected`, optionId: opt.optionId } }
  }
  else if (decision === `allow_always`) {
    const opt = options.find(o => o.kind === `allow_always`)
      ?? options.find(o => o.kind === `allow_once`)
      ?? options.find(o => o.kind.startsWith(`allow`))
    if (opt)
      return { outcome: { outcome: `selected`, optionId: opt.optionId } }
  }
  else if (decision === `reject`) {
    const opt = options.find(o => o.kind === `reject_once`)
      ?? options.find(o => o.kind === `reject_always`)
      ?? options.find(o => o.kind.startsWith(`reject`))
    if (opt)
      return { outcome: { outcome: `selected`, optionId: opt.optionId } }
  }

  return { outcome: { outcome: `cancelled` } }
}
