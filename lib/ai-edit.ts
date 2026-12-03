export type AiArticleEdits = {
  content?: string
  excerpt?: string
  pros?: string[]
  cons?: string[]
  meta_title?: string
  meta_description?: string
  meta_keywords?: string
  faqs?: { question: string; answer: string }[]
}

type ValidationOptions = {
  originalContent: string
  prompt: string
  contentIsHtml: boolean
  finishReason?: string
  mode?: 'targeted' | 'expand'
}

const STRING_FIELDS = ['content', 'excerpt', 'meta_title', 'meta_description', 'meta_keywords'] as const
const STRING_LIST_FIELDS = ['pros', 'cons'] as const

export function isHtmlArticleContent(content: string): boolean {
  return /<(p|div|h[1-6]|ul|ol|li|table|thead|tbody|tr|th|td|strong|em|br|blockquote|a|span|pre|code|hr|img)\b/i.test(content)
}

export function countArticleWords(content: string, contentIsHtml = true): number {
  const text = contentIsHtml ? content.replace(/<[^>]+>/g, ' ') : content
  return text
    .split(/\s+/)
    .filter(Boolean).length
}

export function validateAiEdit(
  value: unknown,
  { originalContent, prompt, contentIsHtml, finishReason, mode = 'targeted' }: ValidationOptions,
): {
  edits: AiArticleEdits
  changedFields: string[]
  wordCounts: { before: number; after: number }
} {
  if (finishReason === 'length') {
    throw new Error('AI response was truncated. No changes were applied; please try again.')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('AI did not return structured article edits. No changes were applied.')
  }

  const input = value as Record<string, unknown>
  const edits: AiArticleEdits = {}

  for (const field of STRING_FIELDS) {
    const fieldValue = input[field]
    if (fieldValue === undefined) continue
    if (typeof fieldValue !== 'string') throw new Error(`AI returned an invalid ${field} field.`)
    if (field !== 'content' && !fieldValue.trim()) {
      throw new Error(`AI returned an empty ${field}. Omit unchanged fields instead.`)
    }
    edits[field] = fieldValue
  }

  for (const field of STRING_LIST_FIELDS) {
    const fieldValue = input[field]
    if (fieldValue === undefined) continue
    if (!Array.isArray(fieldValue) || fieldValue.some((item) => typeof item !== 'string')) {
      throw new Error(`AI returned an invalid ${field} list.`)
    }
    edits[field] = fieldValue
  }

  if (input.faqs !== undefined) {
    if (
      !Array.isArray(input.faqs) ||
      input.faqs.some(
        (item) =>
          !item ||
          typeof item !== 'object' ||
          typeof item.question !== 'string' ||
          typeof item.answer !== 'string',
      )
    ) {
      throw new Error('AI returned an invalid FAQs list.')
    }
    edits.faqs = input.faqs
  }

  const changedFields = Object.keys(edits)
  if (changedFields.length === 0) {
    throw new Error('AI returned no article changes.')
  }

  const before = countArticleWords(originalContent, contentIsHtml)
  let after = before
  if (edits.content !== undefined) {
    if (!edits.content.trim()) throw new Error('AI returned an empty article body.')
    if (isHtmlArticleContent(edits.content) !== contentIsHtml) {
      throw new Error('AI changed the article format. No changes were applied; please try again.')
    }
    after = countArticleWords(edits.content, contentIsHtml)
    const shorteningRequested = /\b(shorten|condense|summari[sz]e|trim|reduce|cut|remove)\b/i.test(prompt)
    if (!shorteningRequested && after < before * 0.7) {
      throw new Error('AI unexpectedly shortened the article. Review the result by trying a more specific prompt.')
    }
  }

  if (mode === 'expand' && after <= before) {
    throw new Error('AI did not expand the article body. Try a prompt that names the section and detail you want added.')
  }

  return { edits, changedFields, wordCounts: { before, after } }
}

export type AiArticleState = {
  content: string
  excerpt: string
  meta_title: string
  meta_description: string
  meta_keywords: string
  pros: string[]
  cons: string[]
  faqs: { question: string; answer: string }[]
}

export function mergeAiArticleState<T extends AiArticleState>(current: T, edits: AiArticleEdits): T {
  return { ...current, ...edits }
}
