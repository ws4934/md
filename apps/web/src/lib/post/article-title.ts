/** First `# ` heading outside fenced code blocks, or `` when the article has none. */
export function markdownTitle(content: string): string {
  let fence: string | null = null
  for (const line of content.split(`\n`)) {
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
