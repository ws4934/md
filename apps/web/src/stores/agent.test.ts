// @vitest-environment jsdom
import type { AcpHostEvent, AcpProbeResult, AcpSettings, AcpSlashCommand, AcpStartSessionResult, DesktopAcpApi } from '@md/shared/types'
import { createDefaultAcpSettings } from '@md/shared/utils/acp-permissions'
import { createPinia, defineStore, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, onScopeDispose, reactive, ref, shallowRef } from 'vue'

const { postMock, editorMock, uploadMock } = vi.hoisted(() => ({
  postMock: { id: `post-1`, title: `Test Post`, content: `# Test` },
  editorMock: {
    editor: null as unknown,
    activePostId: null as string | null,
    content: `# Test`,
    flushContentToPostStore: vi.fn(),
    applyMinimalContent: vi.fn(),
  },
  uploadMock: vi.fn(async (file: File) => `https://cdn.test/${file.name}`),
}))

const toastErrorMock = vi.fn()
const toastSuccessMock = vi.fn()

// Mirror unplugin-auto-import globals used by Pinia stores under vitest.
Object.assign(globalThis, {
  defineStore,
  ref,
  computed,
  reactive,
  shallowRef,
  onScopeDispose,
  toast: {
    error: toastErrorMock,
    success: toastSuccessMock,
  },
})

vi.mock(`@/i18n/translate`, () => ({
  t: (key: string) => key,
}))

vi.mock(`@/composables/useImageUploader`, () => ({
  useImageUploader: () => ({ upload: uploadMock }),
}))

vi.mock(`@/storage`, () => ({
  store: {
    reactive: <T>(_key: string, initial: T) => ref(initial),
    get: vi.fn(async () => null),
    set: vi.fn(async () => undefined),
    getJSON: vi.fn(async () => []),
    setJSON: vi.fn(async () => undefined),
  },
}))

vi.mock(`@/stores/editor`, () => ({
  useEditorStore: () => ({
    get editor() {
      return editorMock.editor
    },
    get activePostId() {
      return editorMock.activePostId
    },
    getContent: () => editorMock.content,
    flushContentToPostStore: editorMock.flushContentToPostStore,
    applyMinimalContent: editorMock.applyMinimalContent,
  }),
}))

const otherPostsMock: { id: string, title: string, content: string, updateDatetime: Date }[] = []

vi.mock(`@/stores/post`, () => ({
  usePostStore: () => ({
    get currentPostId() {
      return postMock.id
    },
    get currentPost() {
      return postMock
    },
    get posts() {
      return [postMock, ...otherPostsMock]
    },
    getPostById: (id: string) => (id === postMock.id ? postMock : undefined),
    updatePostContent: (id: string, content: string) => {
      if (id === postMock.id)
        postMock.content = content
    },
    renamePost: (id: string, title: string) => {
      if (id === postMock.id)
        postMock.title = title
    },
  }),
}))

function createAgyProbe(): AcpProbeResult {
  return {
    agentId: `antigravity`,
    currentModelId: `gemini-4-neon`,
    currentThinkingLevel: `high`,
    thinkingOptions: [],
    modes: [{ id: `default`, name: `Default` }],
    currentModeId: `default`,
    commands: [],
    probedAt: Date.now(),
    models: [
      {
        id: `gemini-4-neon`,
        name: `Gemini 4 Neon`,
        isDefault: true,
        defaultThinkingLevel: `medium`,
        thinkingOptions: [
          { id: `low`, name: `Low` },
          { id: `medium`, name: `Medium` },
          { id: `high`, name: `High` },
          { id: `xhigh`, name: `XHigh` },
        ],
        thinkingVariantIds: {
          low: `gemini-4-neon-low`,
          medium: `gemini-4-neon-medium`,
          high: `gemini-4-neon-high`,
          xhigh: `gemini-4-neon-xhigh`,
        },
      },
      {
        id: `gemini-3.8-flash`,
        name: `Gemini 3.8 Flash`,
        defaultThinkingLevel: `medium`,
        thinkingOptions: [
          { id: `low`, name: `Low` },
          { id: `medium`, name: `Medium` },
          { id: `high`, name: `High` },
        ],
        thinkingVariantIds: {
          low: `gemini-3.8-flash-low`,
          medium: `gemini-3.8-flash-medium`,
          high: `gemini-3.8-flash-high`,
        },
      },
      {
        id: `gpt-oss-120b-medium`,
        name: `GPT-OSS 120B (Medium)`,
      },
    ],
  }
}

describe(`useAgentStore thinking level state`, () => {
  const originalDesktop = window.mdDesktop
  let eventListener: ((event: AcpHostEvent) => void) | null = null
  let currentSettings: AcpSettings
  let acpMock: DesktopAcpApi

  beforeEach(() => {
    setActivePinia(createPinia())
    toastErrorMock.mockReset()
    toastSuccessMock.mockReset()
    eventListener = null
    currentSettings = {
      ...createDefaultAcpSettings(),
      defaultAgentId: `antigravity`,
    }

    const probe = createAgyProbe()
    acpMock = {
      listAgents: vi.fn(async () => [
        {
          id: `antigravity`,
          name: `Antigravity CLI`,
          builtin: true,
          installed: true,
          command: `agy`,
          args: [`acp`],
          avatar: { letter: `A`, color: `#0F9D8A` },
          isDefault: true,
        },
      ]),
      detectAgents: vi.fn(async () => []),
      getSettings: vi.fn(async () => structuredClone(currentSettings)),
      updateSettings: vi.fn(async (patch: Partial<AcpSettings>) => {
        currentSettings = {
          ...currentSettings,
          ...patch,
          lastModelByAgent: { ...currentSettings.lastModelByAgent, ...(patch.lastModelByAgent ?? {}) },
          lastThinkingLevelByAgent: {
            ...currentSettings.lastThinkingLevelByAgent,
            ...(patch.lastThinkingLevelByAgent ?? {}),
          },
        }
        return structuredClone(currentSettings)
      }),
      addCustomAgent: vi.fn(async () => []),
      removeCustomAgent: vi.fn(async () => []),
      installAgent: vi.fn(async () => ({ ok: true })),
      cancelInstall: vi.fn(async () => undefined),
      probeAgent: vi.fn(async () => probe),
      startSession: vi.fn(async params => ({
        sessionId: `sess-1`,
        modelId: params.modelId ?? `gemini-4-neon`,
        models: probe.models,
        thinkingLevel: params.thinkingLevel ?? `high`,
        thinkingOptions: [],
        modes: probe.modes,
        currentModeId: `default`,
        permissionLevel: params.permissionLevel ?? `ask`,
        commands: [],
      })),
      prompt: vi.fn(async () => ({ stopReason: `end_turn` })),
      cancelTurn: vi.fn(async () => undefined),
      setModel: vi.fn(async params => ({
        modelId: params.modelId,
        thinkingLevel: params.thinkingLevel ?? null,
      })),
      setThinkingLevel: vi.fn(async params => ({
        thinkingLevel: params.thinkingLevel,
        modelId: `gemini-4-neon`,
      })),
      setPermissionMode: vi.fn(async params => ({
        permissionLevel: params.permissionLevel ?? `ask`,
        modeId: params.modeId ?? null,
      })),
      respondPermission: vi.fn(async () => undefined),
      respondQuestion: vi.fn(async () => undefined),
      closeSession: vi.fn(async () => undefined),
      readWorkspaceImage: vi.fn(async () => ({ data: new Uint8Array(), mimeType: `image/png`, filename: `x.png` })),
      onEvent: vi.fn((listener) => {
        eventListener = listener
        return () => {
          eventListener = null
        }
      }),
    }

    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: acpMock,
      ai: {} as never,
      wechat: {} as never,
      updates: {} as never,
      marketplace: {} as never,
      ipCharacters: {} as never,
      skills: {} as never,
      pickFiles: vi.fn(async () => []),
      pickImage: vi.fn(async () => null),
      openExternal: vi.fn(async () => undefined),
      setLocale: vi.fn(async () => undefined),
    }
  })

  afterEach(() => {
    window.mdDesktop = originalDesktop
  })

  it(`supports draft selection, model-switch fallback, standalone hiding, host sync, and error rollback`, async () => {
    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    await agentStore.probeAgent(`antigravity`)

    // Initial state from probe: gemini-4-neon with 4 thinking levels and default level high.
    expect(agentStore.selectedModel?.id).toBe(`gemini-4-neon`)
    expect(agentStore.availableThinkingOptions.map(o => o.id)).toEqual([`low`, `medium`, `high`, `xhigh`])
    expect(agentStore.selectedThinkingLevel).toBe(`high`)

    // Draft thinking level selection before session starts persists and forwards to startSession.
    await agentStore.setSessionThinkingLevel(`xhigh`)
    expect(agentStore.selectedThinkingLevel).toBe(`xhigh`)
    expect(acpMock.updateSettings).toHaveBeenCalledWith({
      lastThinkingLevelByAgent: { antigravity: `xhigh` },
    })

    await agentStore.sendPrompt(`Write outline`)
    expect(acpMock.startSession).toHaveBeenCalledWith(expect.objectContaining({
      agentId: `antigravity`,
      modelId: `gemini-4-neon`,
      thinkingLevel: `xhigh`,
    }))

    // Switching to gemini-3.8-flash (no xhigh) falls back to medium and sends it to setModel.
    await agentStore.selectAgentAndModel(`antigravity`, `gemini-3.8-flash`)
    expect(agentStore.selectedModel?.id).toBe(`gemini-3.8-flash`)
    expect(agentStore.selectedThinkingLevel).toBe(`medium`)
    expect(acpMock.setModel).toHaveBeenCalledWith({
      sessionId: `sess-1`,
      modelId: `gemini-3.8-flash`,
      thinkingLevel: `medium`,
    })

    // Switching to standalone gpt-oss-120b-medium hides thinking options (length 0) and sets level null.
    await agentStore.selectAgentAndModel(`antigravity`, `gpt-oss-120b-medium`)
    expect(agentStore.availableThinkingOptions).toEqual([])
    expect(agentStore.selectedThinkingLevel).toBeNull()

    // Switching back restores remembered level (`medium`).
    await agentStore.selectAgentAndModel(`antigravity`, `gemini-3.8-flash`)
    expect(agentStore.selectedThinkingLevel).toBe(`medium`)

    // Agent-pushed thinking_changed event updates session and computed level.
    eventListener?.({
      type: `thinking_changed`,
      sessionId: `sess-1`,
      thinkingLevel: `low`,
    })
    expect(agentStore.selectedThinkingLevel).toBe(`low`)

    // Failed setThinkingLevel rolls back UI state and surfaces an error toast.
    vi.mocked(acpMock.setThinkingLevel).mockRejectedValueOnce(new Error(`Invalid level`))
    await agentStore.setSessionThinkingLevel(`high`)
    expect(agentStore.selectedThinkingLevel).toBe(`low`)
    expect(toastErrorMock).toHaveBeenCalledWith(`Invalid level`)

    // Starting a new session remembers the per-agent thinking level (`low`).
    await agentStore.startNewSession()
    expect(agentStore.selectedThinkingLevel).toBe(`low`)
  })

  it(`keeps announced slash commands per ACP session across startup races, probes, and session_closed`, async () => {
    let probeCommands: AcpSlashCommand[] = [{ name: `probe-skill` }]
    vi.mocked(acpMock.probeAgent).mockImplementation(async () => ({ ...createAgyProbe(), commands: probeCommands }))
    // The host forwards `available_commands_update` before the `startSession` reply reaches the renderer,
    // and the reply carries an older snapshot that must not replace the fresher announcement.
    vi.mocked(acpMock.startSession).mockImplementationOnce(async () => {
      eventListener?.({ type: `commands_updated`, sessionId: `sess-1`, commands: [{ name: `wechat-minsheng` }] })
      return {
        sessionId: `sess-1`,
        modelId: `gemini-4-neon`,
        models: [],
        thinkingLevel: `high`,
        thinkingOptions: [],
        modes: [],
        currentModeId: `default`,
        permissionLevel: `ask`,
        commands: [{ name: `stale-snapshot` }],
      }
    })

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    await agentStore.probeAgent(`antigravity`)
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`probe-skill`])

    await agentStore.sendPrompt(`Write outline`)
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`wechat-minsheng`])

    // A later probe of the same agent and another session's announcement leave the active list alone.
    probeCommands = [{ name: `probe-skill-v2` }]
    await agentStore.probeAgent(`antigravity`, true)
    eventListener?.({ type: `commands_updated`, sessionId: `sess-other`, commands: [{ name: `other` }] })
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`wechat-minsheng`])

    // An announced empty list is authoritative while the session is active.
    eventListener?.({ type: `commands_updated`, sessionId: `sess-1`, commands: [] })
    expect(agentStore.availableCommands).toEqual([])

    eventListener?.({ type: `session_closed`, sessionId: `sess-1` })
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`probe-skill-v2`])

    // A start reply that only carries commands (no models/modes/thinking) still seeds the session list.
    vi.mocked(acpMock.startSession).mockResolvedValueOnce({
      sessionId: `sess-2`,
      modelId: null,
      models: [],
      thinkingLevel: null,
      thinkingOptions: [],
      modes: [],
      currentModeId: null,
      permissionLevel: `ask`,
      commands: [{ name: `only-cmd` }],
    })
    await agentStore.sendPrompt(`Next`)
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`only-cmd`])
  })

  it(`lists the selected agent's probe commands after switching away from the live session's agent`, async () => {
    const [agy] = await acpMock.listAgents()
    vi.mocked(acpMock.listAgents).mockResolvedValueOnce([agy, { ...agy, id: `codex`, name: `Codex`, isDefault: false }])
    vi.mocked(acpMock.probeAgent).mockImplementation(async agentId => ({
      ...createAgyProbe(),
      agentId,
      commands: [{ name: `${agentId}-probe` }],
    }))

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    await agentStore.probeAgent(`antigravity`)
    await agentStore.probeAgent(`codex`)
    await agentStore.sendPrompt(`Write outline`)
    eventListener?.({ type: `commands_updated`, sessionId: `sess-1`, commands: [{ name: `agy-session` }] })
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`agy-session`])

    // The Antigravity session is only closed on the next send, but `/` must already offer Codex commands.
    await agentStore.selectAgentAndModel(`codex`)
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`codex-probe`])

    await agentStore.selectAgentAndModel(`antigravity`)
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`agy-session`])
  })

  it(`refreshes a slash list read while the first session start is pending`, async () => {
    vi.mocked(acpMock.probeAgent).mockImplementation(async () => ({ ...createAgyProbe(), commands: [{ name: `probe-skill` }] }))
    let resolveStart!: (result: AcpStartSessionResult) => void
    vi.mocked(acpMock.startSession).mockImplementationOnce(() => new Promise((resolve) => {
      resolveStart = resolve
    }))

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    await agentStore.probeAgent(`antigravity`)

    const sending = agentStore.sendPrompt(`Write outline`)
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`probe-skill`])

    resolveStart({
      sessionId: `sess-new`,
      modelId: null,
      models: [],
      thinkingLevel: null,
      thinkingOptions: [],
      modes: [],
      currentModeId: null,
      permissionLevel: `ask`,
      commands: [{ name: `start-cmd` }],
    })
    await sending
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`start-cmd`])

    eventListener?.({ type: `commands_updated`, sessionId: `sess-new`, commands: [{ name: `announced` }] })
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`announced`])
  })

  it(`keeps probe-sourced draft commands when a start reply carries session commands`, async () => {
    vi.mocked(acpMock.probeAgent).mockImplementation(async () => ({ ...createAgyProbe(), commands: [{ name: `probe-skill` }] }))
    vi.mocked(acpMock.startSession).mockResolvedValueOnce({
      sessionId: `sess-1`,
      modelId: `gemini-4-neon`,
      models: createAgyProbe().models,
      thinkingLevel: `high`,
      thinkingOptions: [],
      modes: createAgyProbe().modes,
      currentModeId: `default`,
      permissionLevel: `ask`,
      commands: [{ name: `session-only` }],
    })

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    await agentStore.probeAgent(`antigravity`)

    await agentStore.sendPrompt(`Write outline`)
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`session-only`])
    expect(agentStore.probeByAgent.antigravity.commands.map(c => c.name)).toEqual([`probe-skill`])

    await agentStore.startNewSession()
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`probe-skill`])
  })

  it(`re-requests a cached probe only while its commands were not announced`, async () => {
    vi.mocked(acpMock.probeAgent)
      .mockResolvedValueOnce({ ...createAgyProbe(), commandsAnnounced: false })
      .mockResolvedValueOnce({ ...createAgyProbe(), commands: [{ name: `late-skill` }], commandsAnnounced: true })

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    await vi.waitFor(() => expect(agentStore.probeByAgent.antigravity?.commandsAnnounced).toBe(false))

    await agentStore.probeAgent(`antigravity`)
    expect(acpMock.probeAgent).toHaveBeenCalledTimes(2)
    expect(acpMock.probeAgent).toHaveBeenLastCalledWith(`antigravity`, { force: false })
    expect(agentStore.availableCommands.map(c => c.name)).toEqual([`late-skill`])

    // Announced (`true`) and legacy entries without the flag are served from memory.
    await agentStore.probeAgent(`antigravity`)
    agentStore.probeByAgent.antigravity = createAgyProbe()
    await agentStore.probeAgent(`antigravity`)
    expect(acpMock.probeAgent).toHaveBeenCalledTimes(2)
  })

  it(`probes the agent of a historical session when switching to it`, async () => {
    const [agy] = await acpMock.listAgents()
    vi.mocked(acpMock.listAgents).mockResolvedValueOnce([agy, { ...agy, id: `codex`, name: `Codex`, isDefault: false }])

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    agentStore.sessions.push({
      id: `old`,
      acpSessionId: null,
      agentId: `codex`,
      modelId: null,
      postId: `post-1`,
      title: `Old`,
      items: [],
      updatedAt: 1,
    })
    vi.mocked(acpMock.probeAgent).mockClear()

    await agentStore.switchSession(`old`)
    expect(acpMock.probeAgent).toHaveBeenCalledWith(`codex`, { force: false })
  })

  it(`re-probes a historical session's agent on switch only while its commands were not announced`, async () => {
    const [agy] = await acpMock.listAgents()
    vi.mocked(acpMock.listAgents).mockResolvedValueOnce([agy, { ...agy, id: `codex`, name: `Codex`, isDefault: false }])
    vi.mocked(acpMock.probeAgent).mockImplementation(async agentId => ({ ...createAgyProbe(), agentId, commandsAnnounced: true }))

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    agentStore.sessions.push({
      id: `old`,
      acpSessionId: null,
      agentId: `codex`,
      modelId: null,
      postId: `post-1`,
      title: `Old`,
      items: [],
      updatedAt: 1,
    })
    agentStore.probeByAgent.codex = { ...createAgyProbe(), agentId: `codex`, commandsAnnounced: false }
    vi.mocked(acpMock.probeAgent).mockClear()

    await agentStore.switchSession(`old`)
    expect(acpMock.probeAgent).toHaveBeenCalledWith(`codex`, { force: false })
    await vi.waitFor(() => expect(agentStore.probeByAgent.codex.commandsAnnounced).toBe(true))

    vi.mocked(acpMock.probeAgent).mockClear()
    await agentStore.switchSession(`old`)
    expect(acpMock.probeAgent).not.toHaveBeenCalled()
  })

  it(`coalesces concurrent non-forced probes of one agent into a single IPC request`, async () => {
    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()

    const [first, second] = await Promise.all([
      agentStore.probeAgent(`antigravity`),
      agentStore.probeAgent(`antigravity`),
    ])
    expect(acpMock.probeAgent).toHaveBeenCalledTimes(1)
    expect(first).toBe(second)

    // Force-refresh still issues its own request.
    agentStore.probeByAgent.antigravity = { ...createAgyProbe(), commandsAnnounced: false }
    await Promise.all([agentStore.probeAgent(`antigravity`), agentStore.probeAgent(`antigravity`, true)])
    expect(acpMock.probeAgent).toHaveBeenCalledTimes(3)
    expect(acpMock.probeAgent).toHaveBeenLastCalledWith(`antigravity`, { force: true })
  })

  it(`flags agents whose probe is missing, failed, or not announced as needing a probe`, async () => {
    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()

    expect(agentStore.needsProbe(`antigravity`)).toBe(true)
    agentStore.probeByAgent.antigravity = { ...createAgyProbe(), error: `spawn failed` }
    expect(agentStore.needsProbe(`antigravity`)).toBe(true)
    agentStore.probeByAgent.antigravity = { ...createAgyProbe(), commandsAnnounced: false }
    expect(agentStore.needsProbe(`antigravity`)).toBe(true)
    agentStore.probeByAgent.antigravity = { ...createAgyProbe(), commandsAnnounced: true }
    expect(agentStore.needsProbe(`antigravity`)).toBe(false)
    agentStore.probeByAgent.antigravity = createAgyProbe()
    expect(agentStore.needsProbe(`antigravity`)).toBe(false)
  })

  it(`hides thinking options on Claude Haiku and restores remembered level when switching back to Sonnet`, async () => {
    const claudeProbe: AcpProbeResult = {
      agentId: `claude`,
      currentModelId: `default`,
      currentThinkingLevel: `xhigh`,
      thinkingOptions: [
        { id: `default`, name: `Default` },
        { id: `low`, name: `Low` },
        { id: `medium`, name: `Medium` },
        { id: `high`, name: `High` },
        { id: `xhigh`, name: `Xhigh` },
        { id: `max`, name: `Max` },
      ],
      modes: [{ id: `default`, name: `Manual` }],
      currentModeId: `default`,
      commands: [],
      probedAt: Date.now(),
      models: [
        { id: `default`, name: `Default (recommended)` },
        { id: `opus[1m]`, name: `Opus 5.5` },
        { id: `sonnet`, name: `Sonnet 5` },
        { id: `haiku`, name: `Haiku 4.5` },
      ],
    }

    currentSettings.defaultAgentId = `claude`
    vi.mocked(acpMock.listAgents).mockResolvedValueOnce([
      {
        id: `claude`,
        name: `Claude Code`,
        builtin: true,
        installed: true,
        command: `claude-agent-acp`,
        args: [],
        avatar: { letter: `C`, color: `#D97757` },
        isDefault: true,
      },
    ])
    vi.mocked(acpMock.probeAgent).mockResolvedValueOnce(claudeProbe)
    vi.mocked(acpMock.startSession).mockResolvedValueOnce({
      sessionId: `sess-claude`,
      modelId: `default`,
      models: claudeProbe.models,
      thinkingLevel: `default`,
      thinkingOptions: claudeProbe.thinkingOptions!,
      modes: claudeProbe.modes,
      currentModeId: `default`,
      permissionLevel: `ask`,
      commands: [],
    })

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    await agentStore.probeAgent(`claude`)

    expect(agentStore.availableThinkingOptions.map(o => o.id)).toEqual([`default`, `low`, `medium`, `high`, `xhigh`, `max`])
    await agentStore.setSessionThinkingLevel(`default`)
    await agentStore.sendPrompt(`Hello`)

    // Switching to Haiku emits thinking_changed with empty options (no effort config on Haiku).
    vi.mocked(acpMock.setModel).mockImplementationOnce(async () => {
      eventListener?.({
        type: `thinking_changed`,
        sessionId: `sess-claude`,
        thinkingLevel: null,
        thinkingOptions: [],
      })
      return { modelId: `haiku`, thinkingLevel: null }
    })
    await agentStore.selectAgentAndModel(`claude`, `haiku`)
    expect(agentStore.availableThinkingOptions).toEqual([])
    expect(agentStore.selectedThinkingLevel).toBeNull()

    // Starting a brand-new draft session after Haiku must NOT lose Claude's probed thinking options!
    await agentStore.startNewSession()
    await agentStore.selectAgentAndModel(`claude`, `sonnet`)
    expect(agentStore.availableThinkingOptions.map(o => o.id)).toEqual([`default`, `low`, `medium`, `high`, `xhigh`, `max`])
    expect(agentStore.selectedThinkingLevel).toBe(`default`)

    // Switch back to the live Haiku session (`sess-claude`) and verify switching back to Sonnet restores `'default'`.
    const liveSess = agentStore.sessions.find(s => s.id !== agentStore.activeSessionId)!
    liveSess.acpSessionId = `sess-claude`
    await agentStore.switchSession(liveSess.id)
    expect(agentStore.availableThinkingOptions).toEqual([])

    // Failed setModel in a live session must NOT persist rejected model via updateSettings and must roll back cleanly.
    vi.mocked(acpMock.updateSettings).mockClear()
    vi.mocked(acpMock.setModel).mockRejectedValueOnce(new Error(`Model unavailable`))
    await agentStore.selectAgentAndModel(`claude`, `opus[1m]`)
    expect(acpMock.updateSettings).not.toHaveBeenCalled()
    expect(agentStore.selectedModel?.id).toBe(`haiku`)
    expect(toastErrorMock).toHaveBeenCalledWith(`Model unavailable`)

    // Switching back to Sonnet forwards the remembered level (`default`) so the host re-applies it.
    vi.mocked(acpMock.setModel).mockImplementationOnce(async (params) => {
      eventListener?.({
        type: `thinking_changed`,
        sessionId: `sess-claude`,
        thinkingLevel: params.thinkingLevel ?? `xhigh`,
        thinkingOptions: claudeProbe.thinkingOptions,
      })
      return { modelId: `sonnet`, thinkingLevel: params.thinkingLevel ?? `xhigh` }
    })
    await agentStore.selectAgentAndModel(`claude`, `sonnet`)
    expect(acpMock.setModel).toHaveBeenLastCalledWith({
      sessionId: `sess-claude`,
      modelId: `sonnet`,
      thinkingLevel: `default`,
    })
    expect(agentStore.availableThinkingOptions.map(o => o.id)).toEqual([`default`, `low`, `medium`, `high`, `xhigh`, `max`])
    expect(agentStore.selectedThinkingLevel).toBe(`default`)
  })
})

describe(`useAgentStore workspace image upload`, () => {
  const originalDesktop = window.mdDesktop

  afterEach(() => {
    window.mdDesktop = originalDesktop
    postMock.content = `# Test`
    uploadMock.mockClear()
  })

  it(`names a placeholder document after the synced article title and follows later title edits`, async () => {
    setActivePinia(createPinia())
    let emit: ((event: AcpHostEvent) => void) | null = null
    window.mdDesktop = {
      acp: {
        listAgents: vi.fn(async () => []),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        onEvent: vi.fn((listener) => {
          emit = listener
          return () => {}
        }),
      } as unknown as DesktopAcpApi,
    } as never
    const { useAgentStore } = await import(`./agent`)
    await useAgentStore().init()
    postMock.title = `agent.newArticle.untitled`
    postMock.content = ``

    emit!({ type: `article_synced`, sessionId: `sess-t`, postId: `post-1`, content: `# 第一版标题\n\n正文` })
    expect(postMock.title).toBe(`第一版标题`)
    emit!({ type: `article_synced`, sessionId: `sess-t`, postId: `post-1`, content: `# 第二版标题\n\n正文` })
    expect(postMock.title).toBe(`第二版标题`)

    // A title the user picked is kept.
    postMock.title = `我自己的名字`
    emit!({ type: `article_synced`, sessionId: `sess-t`, postId: `post-1`, content: `# 第三版标题\n\n正文` })
    expect(postMock.title).toBe(`我自己的名字`)
    postMock.title = `Test Post`
    postMock.content = `# Test`
  })

  it(`uploads agent-saved images on article sync, rewrites paths, and reports read failures once`, async () => {
    setActivePinia(createPinia())
    let emit: ((event: AcpHostEvent) => void) | null = null
    const readWorkspaceImage = vi.fn(async ({ path }: { path: string }) => {
      if (path.includes(`missing`))
        throw new Error(`ENOENT`)
      return { data: new Uint8Array([1, 2]), mimeType: `image/png`, filename: path.split(`/`).pop()! }
    })
    window.mdDesktop = {
      acp: {
        listAgents: vi.fn(async () => []),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        onEvent: vi.fn((listener) => {
          emit = listener
          return () => {}
        }),
        readWorkspaceImage,
      } as unknown as DesktopAcpApi,
    } as never
    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    agentStore.sessions.push({ id: `local-1`, acpSessionId: `sess-1`, items: [] } as never)

    const content = `![chart](images/chart.png) ![gone](images/missing.png) ![web](https://x.com/a.png)`
    emit!({ type: `article_synced`, sessionId: `sess-1`, postId: `post-1`, content })
    await vi.waitFor(() => expect(postMock.content).toContain(`https://cdn.test/chart.png`))
    expect(postMock.content).toBe(`![chart](https://cdn.test/chart.png) ![gone](images/missing.png) ![web](https://x.com/a.png)`)
    expect(readWorkspaceImage).toHaveBeenCalledWith({ sessionId: `sess-1`, path: `images/chart.png` })
    expect(uploadMock).toHaveBeenCalledTimes(1)

    // A second sync retries the broken path but does not repeat the same error item.
    emit!({ type: `article_synced`, sessionId: `sess-1`, postId: `post-1`, content })
    await vi.waitFor(() => expect(readWorkspaceImage).toHaveBeenCalledTimes(4))
    await new Promise(resolve => setTimeout(resolve, 0))
    const errors = agentStore.sessions[0].items.filter(i => i.type === `error`)
    expect(errors).toHaveLength(1)
  })

  it(`fails fast on uploadDefaultImage in desktop mode instead of sending CORS-blocked md-api requests`, async () => {
    const fetchSpy = vi.spyOn(globalThis, `fetch`).mockResolvedValue(new Response(`{}`, { status: 200 }))
    window.mdDesktop = { isDesktop: true } as never
    try {
      const { uploadDefaultImage } = await import(`@/services/upload/client`)
      const file = new File([new Uint8Array([1, 2, 3])], `cover.png`, { type: `image/png` })
      await expect(uploadDefaultImage(file)).rejects.toThrow(`store.uploader.defaultHostRequiresApi`)
      expect(fetchSpy).not.toHaveBeenCalled()
    }
    finally {
      fetchSpy.mockRestore()
    }
  })

  it(`surfaces imageUploadFailed on empty upload URL, preserves errors across session_closed, and persists sessions`, async () => {
    setActivePinia(createPinia())
    const { store: storageMock } = await import(`@/storage`)
    vi.mocked(storageMock.setJSON).mockClear()

    let emit: ((event: AcpHostEvent) => void) | undefined
    const readWorkspaceImage = vi.fn(async ({ path }: { path: string }) => ({
      data: new Uint8Array([1, 2, 3]),
      mimeType: `image/png`,
      filename: path.split(`/`).pop()!,
    }))
    let rejectSlowUpload!: (err: Error) => void
    uploadMock.mockImplementation((file: File) => {
      if (file.name === `empty.png`)
        return Promise.resolve(``)
      return new Promise<string>((_resolve, reject) => {
        rejectSlowUpload = reject
      })
    })

    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => []),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        onEvent: vi.fn((listener: (event: AcpHostEvent) => void) => {
          emit = listener
          return () => {}
        }),
        readWorkspaceImage,
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    agentStore.sessions.push({
      id: `local-race`,
      acpSessionId: `sess-race`,
      agentId: `api-model`,
      modelId: `gpt-5`,
      postId: `post-1`,
      title: `Race Test`,
      items: [],
      updatedAt: 1,
    })

    emit!({
      type: `article_synced`,
      sessionId: `sess-race`,
      postId: `post-1`,
      content: `![e](images/empty.png) ![s](images/slow.png)`,
    })

    // Empty upload URL must surface an error item and persist.
    await vi.waitFor(() => {
      const errs = agentStore.sessions[0].items.filter(i => i.type === `error`)
      expect(errs).toHaveLength(1)
    })

    // Close the ACP session BEFORE slow.png upload rejects; error must still attach to local-race and persist.
    emit!({ type: `session_closed`, sessionId: `sess-race`, reason: `closed` })
    expect(agentStore.sessions[0].acpSessionId).toBeNull()
    vi.mocked(storageMock.setJSON).mockClear()

    rejectSlowUpload(new Error(`No host configured`))
    await vi.waitFor(() => {
      const errs = agentStore.sessions[0].items.filter(i => i.type === `error`)
      expect(errs).toHaveLength(2)
    })
    expect(storageMock.setJSON).toHaveBeenCalled()
  })

  it(`updates selectedModelByAgent when force-probing removes a previously selected model`, async () => {
    setActivePinia(createPinia())
    const probeAgentMock = vi.fn()
      .mockResolvedValueOnce({
        agentId: `api-model`,
        models: [
          { id: `gpt-old`, name: `gpt-old`, isDefault: true },
          { id: `gpt-keep`, name: `gpt-keep` },
        ],
        currentModelId: `gpt-old`,
        modes: [],
        currentModeId: null,
        commands: [],
        probedAt: Date.now(),
      } satisfies AcpProbeResult)
      .mockResolvedValueOnce({
        agentId: `api-model`,
        models: [
          { id: `gpt-new`, name: `gpt-new`, isDefault: true },
        ],
        currentModelId: `gpt-new`,
        modes: [],
        currentModeId: null,
        commands: [],
        probedAt: Date.now(),
      } satisfies AcpProbeResult)

    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => [{
          id: `api-model`,
          name: `API Model`,
          command: `node`,
          args: [],
          installed: true,
          builtin: true,
          avatar: { letter: `M`, color: `#0284C7` },
        }]),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        probeAgent: probeAgentMock,
        onEvent: vi.fn(() => () => {}),
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    agentStore.selectedAgentId = `api-model`

    await agentStore.probeAgent(`api-model`, false)
    expect(agentStore.selectedModel?.id).toBe(`gpt-old`)

    // User removes `gpt-old` in Model API Settings and force-reprobes:
    await agentStore.probeAgent(`api-model`, true)
    expect(agentStore.selectedModel?.id).toBe(`gpt-new`)
  })
})

describe(`useAgentStore post session isolation`, () => {
  const originalDesktop = window.mdDesktop

  afterEach(() => {
    window.mdDesktop = originalDesktop
    postMock.id = `post-1`
    postMock.title = `Test Post`
    postMock.content = `# Test`
    editorMock.editor = null
    editorMock.activePostId = null
    editorMock.content = `# Test`
    editorMock.flushContentToPostStore.mockClear()
    editorMock.applyMinimalContent.mockClear()
  })

  it(`syncs active session to the selected post and creates a fresh session instead of reusing another post's session`, async () => {
    setActivePinia(createPinia())
    const startSession = vi.fn(async () => ({
      sessionId: `acp-post-2`,
      modelId: `sonnet`,
      models: [],
      thinkingLevel: null,
      thinkingOptions: [],
      modes: [],
      currentModeId: null,
      permissionLevel: `ask` as const,
      commands: [],
    }))
    const prompt = vi.fn(async () => ({ stopReason: `end_turn` }))
    const closeSession = vi.fn(async () => undefined)

    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => [{
          id: `claude`,
          name: `Claude Code`,
          command: `claude`,
          args: [],
          installed: true,
          builtin: true,
          avatar: { letter: `C`, color: `#D97757` },
        }]),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        probeAgent: vi.fn(async () => ({
          agentId: `claude`,
          models: [],
          currentModelId: null,
          modes: [],
          currentModeId: null,
          commands: [],
          probedAt: Date.now(),
        })),
        startSession,
        prompt,
        closeSession,
        onEvent: vi.fn(() => () => {}),
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()

    agentStore.sessions.push({
      id: `sess-post-1`,
      acpSessionId: `acp-post-1`,
      agentId: `claude`,
      modelId: `sonnet`,
      postId: `post-1`,
      title: `Post 1 Chat`,
      items: [{ type: `user`, id: `u1`, text: `Write post 1`, timestamp: 1 }],
      updatedAt: 100,
    })
    agentStore.activeSessionId = `sess-post-1`

    // Switching to post-2 (no session yet) clears activeSessionId instead of showing post-1's chat.
    agentStore.syncSessionForPost(`post-2`)
    expect(agentStore.activeSessionId).toBeNull()

    // Switching back to post-1 restores post-1's chat.
    agentStore.syncSessionForPost(`post-1`)
    expect(agentStore.activeSessionId).toBe(`sess-post-1`)

    // Even if activeSession still points to post-1 when sending a prompt for post-2,
    // sendPrompt must create a new session for post-2 and ignore a stale editor bound to post-1.
    postMock.id = `post-2`
    postMock.title = `Untitled`
    postMock.content = ``
    editorMock.editor = { stale: true }
    editorMock.activePostId = `post-1`
    editorMock.content = `# Old Post 1 Content`

    otherPostsMock.push(
      { id: `old`, title: `旧文章`, content: ``, updateDatetime: new Date(1) },
      { id: `new`, title: `新文章`, content: ``, updateDatetime: new Date(2) },
      { id: `blank`, title: `agent.newArticle.untitled`, content: ``, updateDatetime: new Date(3) },
    )
    await agentStore.sendPrompt(`Draft post 2`)
    otherPostsMock.length = 0

    expect(closeSession).not.toHaveBeenCalled()
    expect(startSession).toHaveBeenCalledWith(expect.objectContaining({
      postId: `post-2`,
      postTitle: `Untitled`,
      content: ``,
    }))
    expect(prompt).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: `acp-post-2`,
      content: ``,
      otherTitles: [`新文章`, `旧文章`],
    }))
    expect(agentStore.activeSession?.postId).toBe(`post-2`)
    expect(agentStore.activeSession?.id).not.toBe(`sess-post-1`)
  })
  it(`interrupts a running turn when a new message is sent and sends it after the turn settles`, async () => {
    setActivePinia(createPinia())
    let emit: ((event: AcpHostEvent) => void) | null = null
    let finishFirst!: () => void
    const prompt = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => {
        finishFirst = () => resolve({ stopReason: `cancelled` })
      }))
      .mockResolvedValue({ stopReason: `end_turn` })
    const cancelTurn = vi.fn(async () => {
      emit!({ type: `turn_finished`, sessionId: `acp-1`, stopReason: `cancelled` })
      finishFirst()
    })
    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => [{
          id: `claude`,
          name: `Claude Code`,
          command: `claude`,
          args: [],
          installed: true,
          builtin: true,
          avatar: { letter: `C`, color: `#D97757` },
        }]),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        probeAgent: vi.fn(async () => ({
          agentId: `claude`,
          models: [],
          currentModelId: null,
          modes: [],
          currentModeId: null,
          commands: [],
          probedAt: Date.now(),
        })),
        startSession: vi.fn(async () => ({
          sessionId: `acp-1`,
          modelId: null,
          models: [],
          thinkingLevel: null,
          thinkingOptions: [],
          modes: [],
          currentModeId: null,
          permissionLevel: `ask` as const,
          commands: [],
        })),
        prompt,
        cancelTurn,
        closeSession: vi.fn(async () => undefined),
        onEvent: vi.fn((listener) => {
          emit = listener
          return () => {}
        }),
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()

    const first = agentStore.sendPrompt(`Write the article`)
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1))
    emit!({ type: `turn_started`, sessionId: `acp-1` })
    expect(agentStore.canInterruptCurrentTurn).toBe(true)

    await agentStore.sendPrompt(`Make it shorter`)
    await first
    expect(cancelTurn).toHaveBeenCalledWith(`acp-1`)
    expect(prompt).toHaveBeenCalledTimes(2)
    expect(prompt).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: `acp-1`, text: `Make it shorter` }))
  })
})

describe(`useAgentStore lifecycle, streaming, probes, and migration regressions`, () => {
  const originalDesktop = window.mdDesktop
  const originalRaf = globalThis.requestAnimationFrame
  const originalCaf = globalThis.cancelAnimationFrame

  afterEach(() => {
    window.mdDesktop = originalDesktop
    globalThis.requestAnimationFrame = originalRaf
    globalThis.cancelAnimationFrame = originalCaf
    postMock.id = `post-1`
    postMock.title = `Test Post`
    postMock.content = `# Test`
  })

  it(`honors configured defaultAgentId on init even when claude is installed, and normalizes interrupted persisted sessions`, async () => {
    setActivePinia(createPinia())
    const { store: storageMock } = await import(`@/storage`)
    vi.mocked(storageMock.getJSON).mockResolvedValueOnce([
      {
        id: `persisted-1`,
        acpSessionId: `stale-acp-id`,
        agentId: `codex`,
        modelId: `gpt-5`,
        thinkingLevel: `high`,
        postId: `post-1`,
        title: `Interrupted Session`,
        updatedAt: 500,
        items: [
          {
            type: `assistant`,
            id: `a-1`,
            text: ``,
            thought: `Partial thought`,
            thoughtStartedAt: 100,
            streaming: true,
            timestamp: 100,
          },
          {
            type: `tool_call`,
            id: `tc-1`,
            timestamp: 200,
            tool: {
              id: `tc-1`,
              title: `Edit article.md`,
              toolKind: `edit`,
              status: `in_progress`,
              oldText: `old line\n`,
              newText: `new line\n`,
            },
          },
          {
            type: `permission`,
            id: `perm-1`,
            timestamp: 300,
            request: {
              requestId: `perm-1`,
              sessionId: `stale-acp-id`,
              toolCallId: `tc-2`,
              title: `Run bash`,
              toolKind: `execute`,
              options: [],
            },
          },
        ],
      },
    ] as never)

    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => [
          {
            id: `claude`,
            name: `Claude Code`,
            builtin: true,
            installed: true,
            command: `claude`,
            args: [],
            avatar: { letter: `C`, color: `#D97757` },
            isDefault: false,
          },
          {
            id: `codex`,
            name: `Codex`,
            builtin: true,
            installed: true,
            command: `codex`,
            args: [],
            avatar: { letter: `O`, color: `#10A37F` },
            isDefault: true,
          },
        ]),
        getSettings: vi.fn(async () => ({
          ...createDefaultAcpSettings(),
          defaultAgentId: `codex`,
        })),
        probeAgent: vi.fn(async agentId => ({
          agentId,
          models: [{ id: `gpt-5`, name: `GPT-5` }],
          currentModelId: `gpt-5`,
          modes: [],
          currentModeId: null,
          commands: [],
          probedAt: Date.now(),
        })),
        onEvent: vi.fn(() => () => {}),
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()

    expect(agentStore.selectedAgentId).toBe(`codex`)
    expect(agentStore.selectedModel?.id).toBe(`gpt-5`)
    expect(agentStore.isWaitingPermission).toBe(false)

    const restored = agentStore.activeSession!
    expect(restored.acpSessionId).toBeNull()
    expect(restored.items[0]).toMatchObject({ type: `assistant`, streaming: false })
    if (restored.items[0].type === `assistant`)
      expect(restored.items[0].thoughtDurationMs).toBeGreaterThanOrEqual(0)
    if (restored.items[1].type === `tool_call`) {
      expect(restored.items[1].tool.status).toBe(`failed`)
      expect(restored.items[1].tool.oldText).toBeUndefined()
      expect(restored.items[1].tool.diffStats?.hasChanges).toBe(true)
    }
    if (restored.items[2].type === `permission`)
      expect(restored.items[2].resolvedOutcome).toBe(`cancelled`)
  })

  it(`preserves chunk ordering across interleaved text/thought frames, finalizes thought duration on tool_call, and cleans up on session_closed`, async () => {
    setActivePinia(createPinia())
    const rafHolder: { current: FrameRequestCallback | null } = { current: null }
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafHolder.current = cb
      return 1
    })
    globalThis.cancelAnimationFrame = vi.fn()

    let emit!: (event: AcpHostEvent) => void
    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => []),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        onEvent: vi.fn((listener) => {
          emit = listener
          return () => {}
        }),
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    agentStore.sessions.push({
      id: `s-stream`,
      acpSessionId: `acp-stream`,
      agentId: `claude`,
      modelId: `sonnet`,
      postId: `post-1`,
      title: `Stream`,
      items: [],
      updatedAt: 1,
    })
    agentStore.activeSessionId = `s-stream`

    // Same-frame interleaved chunks: thought -> text -> second thought -> second text.
    emit({ type: `thought_chunk`, sessionId: `acp-stream`, text: `First thought` })
    emit({ type: `message_chunk`, sessionId: `acp-stream`, text: `First answer` })
    emit({ type: `thought_chunk`, sessionId: `acp-stream`, text: `Second thought` })
    rafHolder.current?.(16)

    const items = agentStore.activeSession!.items
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      type: `assistant`,
      thought: `First thought`,
      text: `First answer`,
      streaming: false,
    })
    expect(items[1]).toMatchObject({
      type: `assistant`,
      thought: `Second thought`,
      text: ``,
      streaming: true,
    })

    // Tool call arriving right after thought finalizes thoughtDurationMs.
    emit({
      type: `tool_call`,
      sessionId: `acp-stream`,
      tool: { id: `t-run`, title: `Run check`, toolKind: `execute`, status: `in_progress` },
    })
    if (items[1].type === `assistant`) {
      expect(items[1].streaming).toBe(false)
      expect(items[1].thoughtDurationMs).toBeGreaterThanOrEqual(0)
    }

    // Pending permission followed by unexpected session_closed cancels permission and unblocks composer.
    emit({
      type: `permission_requested`,
      sessionId: `acp-stream`,
      request: {
        requestId: `req-1`,
        sessionId: `acp-stream`,
        toolCallId: `t-run`,
        title: `Allow?`,
        toolKind: `execute`,
        options: [],
      },
    })
    expect(agentStore.isWaitingPermission).toBe(true)

    emit({ type: `session_closed`, sessionId: `acp-stream` })
    expect(agentStore.isWaitingPermission).toBe(false)
    const closedTool = items.find(i => i.type === `tool_call`)
    if (closedTool?.type === `tool_call`)
      expect(closedTool.tool.status).toBe(`failed`)
  })

  it(`shows agent questions as cards, sends the answer, and cancels open ones on session_closed`, async () => {
    setActivePinia(createPinia())
    let emit!: (event: AcpHostEvent) => void
    const respondQuestion = vi.fn(async () => undefined)
    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => []),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        respondQuestion,
        onEvent: vi.fn((listener) => {
          emit = listener
          return () => {}
        }),
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    agentStore.sessions.push({
      id: `s-ask`,
      acpSessionId: `acp-ask`,
      agentId: `md-api`,
      modelId: null,
      postId: `post-1`,
      title: `Ask`,
      items: [],
      updatedAt: 1,
    })
    agentStore.activeSessionId = `s-ask`

    const request = (requestId: string) => ({
      requestId,
      sessionId: `acp-ask`,
      message: `Which topic?`,
      fields: [{ name: `choice`, required: false, options: [{ value: `A`, title: `A` }] }],
    })
    emit({ type: `question_requested`, sessionId: `acp-ask`, request: request(`q-1`) })
    expect(agentStore.activeSession!.items).toMatchObject([{ type: `question`, id: `q-1`, request: { message: `Which topic?` } }])
    expect(agentStore.isWaitingPermission).toBe(true)

    await agentStore.respondQuestion(`q-1`, { action: `accept`, content: { choice: `A` } })
    expect(respondQuestion).toHaveBeenCalledWith({ sessionId: `acp-ask`, requestId: `q-1`, outcome: { action: `accept`, content: { choice: `A` } } })

    emit({ type: `question_resolved`, sessionId: `acp-ask`, requestId: `q-1`, outcome: { action: `accept`, content: { choice: `A` } } })
    expect(agentStore.isWaitingPermission).toBe(false)

    emit({ type: `question_requested`, sessionId: `acp-ask`, request: request(`q-2`) })
    expect(agentStore.isWaitingPermission).toBe(true)
    emit({ type: `session_closed`, sessionId: `acp-ask` })
    expect(agentStore.isWaitingPermission).toBe(false)
    expect(agentStore.activeSession!.items[1]).toMatchObject({ type: `question`, outcome: { action: `cancel` } })
  })

  it(`isolates historical agent switches, empty-draft agent switches, permission modes, startSession cancellation, and post-scoped deletion`, async () => {
    setActivePinia(createPinia())
    let emit!: (event: AcpHostEvent) => void
    let resolveStart!: (res: AcpStartSessionResult) => void
    const startSession = vi.fn(() => new Promise<AcpStartSessionResult>((resolve) => {
      resolveStart = resolve
    }))
    const prompt = vi.fn(async () => ({ stopReason: `end_turn` }))
    const closeSession = vi.fn(async () => undefined)
    const setPermissionMode = vi.fn(async ({ permissionLevel, modeId }) => ({
      permissionLevel: permissionLevel ?? `ask`,
      modeId: modeId ?? null,
    }))

    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => [
          {
            id: `claude`,
            name: `Claude`,
            builtin: true,
            installed: true,
            command: `claude`,
            args: [],
            avatar: { letter: `C`, color: `#D97757` },
            isDefault: true,
          },
          {
            id: `codex`,
            name: `Codex`,
            builtin: true,
            installed: true,
            command: `codex`,
            args: [],
            avatar: { letter: `O`, color: `#10A37F` },
            isDefault: false,
          },
        ]),
        getSettings: vi.fn(async () => ({
          ...createDefaultAcpSettings(),
          lastThinkingLevelByAgent: { claude: `xhigh`, codex: `low` },
        })),
        updateSettings: vi.fn(async patch => ({ ...createDefaultAcpSettings(), ...patch })),
        probeAgent: vi.fn(async agentId => ({
          agentId,
          models: [{
            id: `${agentId}-m1`,
            name: `${agentId}-m1`,
            thinkingOptions: [{ id: `low` }, { id: `xhigh` }],
            thinkingVariantIds: { low: `${agentId}-m1-low`, xhigh: `${agentId}-m1-xhigh` },
          }],
          currentModelId: `${agentId}-m1`,
          modes: [{ id: `${agentId}-custom`, name: `${agentId} Custom` }],
          currentModeId: null,
          commands: [],
          commandsAnnounced: true,
          probedAt: Date.now(),
        })),
        startSession,
        prompt,
        closeSession,
        setPermissionMode,
        cancelTurn: vi.fn(async () => undefined),
        onEvent: vi.fn((listener) => {
          emit = listener
          return () => {}
        }),
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()
    await agentStore.init()
    await agentStore.probeAgent(`claude`)
    await agentStore.probeAgent(`codex`)

    // Live claude session should NOT receive codex custom mode when user switches picker to codex.
    agentStore.sessions.push({
      id: `hist-claude`,
      acpSessionId: `live-claude`,
      agentId: `claude`,
      modelId: `claude-m1`,
      thinkingLevel: `xhigh`,
      permissionLevel: `ask`,
      postId: `post-1`,
      title: `Claude Chat`,
      items: [{ type: `user`, id: `u1`, text: `Hi`, timestamp: 1 }],
      updatedAt: 10,
    })
    agentStore.activeSessionId = `hist-claude`

    await agentStore.selectAgentAndModel(`codex`, `codex-m1`)
    await agentStore.setSessionPermissionMode({ modeId: `codex-custom` })
    expect(setPermissionMode).not.toHaveBeenCalled()
    expect(agentStore.currentModeId).toBe(`codex-custom`)

    // Historical (acpSessionId: null) claude session must not be reused when sending with codex.
    agentStore.sessions[0].acpSessionId = null
    const firstSend = agentStore.sendPrompt(`Hello Codex`)
    expect(agentStore.activeSession?.id).not.toBe(`hist-claude`)
    expect(agentStore.activeSession?.agentId).toBe(`codex`)
    expect(agentStore.isCurrentSessionRunning).toBe(true)
    expect(agentStore.writingPostIds.has(`post-1`)).toBe(true)

    // Duplicate send while startSession is in flight is ignored; stopTurn aborts before prompt().
    await agentStore.sendPrompt(`Duplicate while starting`)
    expect(startSession).toHaveBeenCalledTimes(1)
    await agentStore.stopTurn()
    expect(agentStore.isCurrentSessionRunning).toBe(false)

    resolveStart({
      sessionId: `aborted-acp`,
      modelId: `codex-m1`,
      models: [],
      thinkingLevel: `low`,
      thinkingOptions: [],
      modes: [],
      currentModeId: `codex-custom`,
      permissionLevel: `ask`,
      commands: [],
    })
    await firstSend
    expect(closeSession).toHaveBeenCalledWith(`aborted-acp`)
    expect(prompt).not.toHaveBeenCalled()

    // Empty draft created under claude then switched to codex forwards codex's thinking level (`low`), not claude's (`xhigh`).
    await agentStore.selectAgentAndModel(`claude`, `claude-m1`)
    await agentStore.startNewSession()
    await agentStore.selectAgentAndModel(`codex`, `codex-m1`)
    startSession.mockResolvedValueOnce({
      sessionId: `codex-live-2`,
      modelId: `codex-m1`,
      models: [],
      thinkingLevel: `low`,
      thinkingOptions: [],
      modes: [],
      currentModeId: null,
      permissionLevel: `ask`,
      commands: [],
    })
    prompt.mockImplementationOnce(async () => {
      emit({ type: `turn_error`, sessionId: `codex-live-2`, message: `Auth failed` })
      throw new Error(`Error invoking remote method 'md-desktop:acp:prompt': Error: Auth failed`)
    })
    await agentStore.sendPrompt(`Draft under codex`)
    expect(startSession).toHaveBeenLastCalledWith(expect.objectContaining({
      agentId: `codex`,
      modelId: `codex-m1`,
      thinkingLevel: `low`,
    }))
    // Electron IPC prefix stripped so turn_error and rejected invoke deduplicate to 1 error item.
    const errorItems = agentStore.activeSession!.items.filter(i => i.type === `error`)
    expect(errorItems).toHaveLength(1)

    // Deleting the only session on post-2 must not fall back to post-1's session.
    postMock.id = `post-2`
    agentStore.syncSessionForPost(`post-2`)
    await agentStore.startNewSession()
    const post2SessionId = agentStore.activeSessionId!
    await agentStore.deleteSession(post2SessionId)
    expect(agentStore.activeSessionId).toBeNull()
  })

  it(`prevents a slow stale probe or invalidated probe from overwriting fresher forced probe state`, async () => {
    setActivePinia(createPinia())
    let resolveSlow!: (res: AcpProbeResult) => void
    let resolveFast!: (res: AcpProbeResult) => void
    const probeAgentMock = vi.fn()
      .mockImplementationOnce(() => new Promise<AcpProbeResult>((r) => { resolveSlow = r }))
      .mockImplementationOnce(() => new Promise<AcpProbeResult>((r) => { resolveFast = r }))

    window.mdDesktop = {
      isDesktop: true,
      platform: `darwin`,
      acp: {
        listAgents: vi.fn(async () => []),
        getSettings: vi.fn(async () => createDefaultAcpSettings()),
        probeAgent: probeAgentMock,
        onEvent: vi.fn(() => () => {}),
      } as unknown as DesktopAcpApi,
    } as never

    const { useAgentStore } = await import(`./agent`)
    const agentStore = useAgentStore()

    const slowPromise = agentStore.probeAgent(`claude`, false)
    const fastForcedPromise = agentStore.probeAgent(`claude`, true)
    expect(agentStore.probingAgents.claude).toBe(true)

    resolveFast({
      agentId: `claude`,
      models: [{ id: `fresh-model`, name: `Fresh` }],
      currentModelId: `fresh-model`,
      modes: [],
      currentModeId: null,
      commands: [],
      commandsAnnounced: true,
      probedAt: 200,
    })
    await fastForcedPromise
    // Still probing until slow request also settles, and slow result must not overwrite fresh-model.
    expect(agentStore.probingAgents.claude).toBe(true)

    resolveSlow({
      agentId: `claude`,
      models: [{ id: `stale-model`, name: `Stale` }],
      currentModelId: `stale-model`,
      modes: [],
      currentModeId: null,
      commands: [],
      commandsAnnounced: false,
      probedAt: 100,
    })
    await slowPromise
    expect(agentStore.probingAgents.claude).toBeUndefined()
    expect(agentStore.probeByAgent.claude.models.map(m => m.id)).toEqual([`fresh-model`])
  })
})
