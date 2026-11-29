import { describe, expect, it } from 'vitest'
import { markdownTitle } from './article-title'

describe(`markdownTitle`, () => {
  it(`returns the first h1 outside code fences`, () => {
    expect(markdownTitle(`# 为什么年轻人宁愿送外卖\n\n正文`)).toBe(`为什么年轻人宁愿送外卖`)
    expect(markdownTitle(`\`\`\`md\n# not this\n\`\`\`\n## sub\n# **Real** title ##\n`)).toBe(`Real title`)
    expect(markdownTitle(`## only h2\n#nospace`)).toBe(``)
  })
})
