<script setup lang="ts">
import type { AcpQuestionOutcome, AcpQuestionRequest } from '@md/shared/types'
import { MessageCircleQuestionMark } from '@lucide/vue'

const props = defineProps<{
  request: AcpQuestionRequest
  outcome?: AcpQuestionOutcome
}>()

const emit = defineEmits<{
  respond: [outcome: Exclude<AcpQuestionOutcome, { action: `cancel` }>]
}>()

const { t, locale } = useI18n()
const values = reactive<Record<string, string>>({})

const hasChoice = computed(() => props.request.fields.some(f => f.options?.length))

const canSubmit = computed(() =>
  props.request.fields.some(f => values[f.name]?.trim())
  && props.request.fields.every(f => !f.required || values[f.name]?.trim()),
)

function placeholderFor(field: AcpQuestionRequest[`fields`][number]): string {
  void locale.value
  return field.description || (hasChoice.value ? t(`agent.question.otherPlaceholder`) : t(`agent.question.answerPlaceholder`))
}

function submit() {
  if (!canSubmit.value)
    return
  const content: Record<string, string> = {}
  for (const field of props.request.fields) {
    const value = values[field.name]?.trim()
    if (value)
      content[field.name] = value
  }
  emit(`respond`, { action: `accept`, content })
}

// What the user answered, shown once the card is resolved.
const answerLines = computed(() => {
  if (props.outcome?.action !== `accept`)
    return []
  const content = props.outcome.content
  return props.request.fields
    .filter(f => content[f.name])
    .map(f => f.options?.find(o => o.value === content[f.name])?.title ?? content[f.name])
})

const statusLabel = computed(() => {
  void locale.value
  switch (props.outcome?.action) {
    case `accept`:
      return t(`agent.question.statusAnswered`)
    case `decline`:
      return t(`agent.question.statusSkipped`)
    case `cancel`:
      return t(`agent.question.statusCancelled`)
    default:
      return ``
  }
})
</script>

<template>
  <div
    class="flex w-full flex-col gap-3 rounded-xl p-3.5"
    style="
      background-color: var(--dt-surface);
      border: 1px solid var(--dt-line);
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);
    "
  >
    <div class="flex items-start justify-between gap-2">
      <div class="flex min-w-0 items-start gap-2">
        <MessageCircleQuestionMark class="mt-0.5 size-[15px] shrink-0" style="color: var(--dt-amber)" />
        <span class="whitespace-pre-wrap break-words text-[13px] font-semibold leading-5" style="color: var(--dt-ink)">
          {{ request.message }}
        </span>
      </div>
      <span
        v-if="outcome"
        class="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium"
        :style="{
          backgroundColor: outcome.action === 'accept' ? 'var(--dt-green-soft)' : 'var(--dt-red-soft)',
          color: outcome.action === 'accept' ? 'var(--dt-green)' : 'var(--dt-red)',
        }"
      >
        {{ statusLabel }}
      </span>
    </div>

    <div v-if="outcome" class="flex flex-col gap-1">
      <div
        v-for="(line, idx) in answerLines"
        :key="idx"
        class="whitespace-pre-wrap break-words rounded-lg px-2.5 py-2 text-[12.5px] leading-[19px]"
        style="background-color: var(--dt-canvas); color: var(--dt-ink2)"
      >
        {{ line }}
      </div>
    </div>

    <template v-else>
      <div v-for="field in request.fields" :key="field.name" class="flex flex-col gap-1.5">
        <span v-if="field.title" class="text-[12px] font-medium" style="color: var(--dt-ink2)">
          {{ field.title }}
        </span>
        <template v-if="field.options?.length">
          <button
            v-for="(option, idx) in field.options"
            :key="idx"
            type="button"
            class="flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left transition-colors"
            :style="{
              backgroundColor: values[field.name] === option.value ? 'var(--dt-canvas)' : 'var(--dt-surface)',
              border: `1px solid ${values[field.name] === option.value ? 'var(--dt-ink)' : 'var(--dt-line)'}`,
            }"
            :aria-pressed="values[field.name] === option.value"
            @click="values[field.name] = option.value"
          >
            <span class="text-[12.5px] font-medium" style="color: var(--dt-ink)">{{ option.title }}</span>
            <span v-if="option.description" class="text-[11.5px] leading-[17px]" style="color: var(--dt-ink2)">
              {{ option.description }}
            </span>
          </button>
        </template>
        <input
          v-else
          v-model="values[field.name]"
          type="text"
          class="h-8 w-full rounded-lg px-2.5 text-[12.5px] outline-none"
          style="background-color: var(--dt-canvas); color: var(--dt-ink); border: 1px solid var(--dt-line)"
          :placeholder="placeholderFor(field)"
          @keydown.enter.prevent="submit"
        >
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          class="inline-flex h-[30px] cursor-pointer items-center justify-center rounded-lg px-3 text-[12.5px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          style="background-color: var(--dt-ink); color: var(--dt-on-ink)"
          :disabled="!canSubmit"
          @click="submit"
        >
          {{ t('agent.question.submit') }}
        </button>
        <span class="flex-1" />
        <button
          type="button"
          class="inline-flex h-[30px] cursor-pointer items-center justify-center rounded-lg px-3 text-[12.5px] font-semibold transition-colors hover:opacity-80"
          style="color: var(--dt-ink2)"
          @click="emit('respond', { action: 'decline' })"
        >
          {{ t('agent.question.skip') }}
        </button>
      </div>
    </template>
  </div>
</template>
