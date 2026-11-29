import { parseFrontMatter } from '@md/core/utils'

/** Front matter `title`, else the first `# ` heading outside fenced code blocks, else ``. */
export function markdownTitle(content: string): string {
  const { attributes, body } = parseFrontMatter(content)
  if (typeof attributes.title === `string` && attributes.title.trim())
    return attributes.title.trim()
  let fence: string | null = null
  for (const line of body.split(`\n`)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence)
        fence = marker
      else if (marker[0] === fence[0] && marker.length >= fence.length)
        fence = null
      continue
    }
    if (fence)
      continue
    const heading = /^ {0,3}#[ \t](.*)$/.exec(line)?.[1]
      .trim()
      .replace(/(?:^|\s)#+$/, ``)
      .replace(/\*\*|__/g, ``)
      .trim()
    if (heading)
      return heading
  }
  return ``
}
