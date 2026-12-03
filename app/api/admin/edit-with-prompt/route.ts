import { NextResponse } from 'next/server'
import { verifyAdmin } from '@/lib/auth'
import { kimiChatToolCall, type KimiTool } from '@/lib/kimi'
import { validateAiEdit, isHtmlArticleContent } from '@/lib/ai-edit'

function checkAuth(request: Request) {
  return verifyAdmin(request)
}

export const maxDuration = 300

// Tool the model must call — guarantees parseable structured output and lets it
// return ONLY the fields the instruction actually changed (body, pros/cons, SEO…).
const APPLY_EDITS_TOOL: KimiTool = {
  name: 'apply_edits',
  description:
    'Return the article fields you modified. Include ONLY the fields the instruction changed; omit every field you left unchanged.',
  parameters: {
    type: 'object',
    properties: {
      content: {
        type: 'string',
        description: 'The FULL modified article body (not a fragment) in the SAME format (HTML or Markdown) as the original.',
      },
      excerpt: { type: 'string', description: 'Short article summary/excerpt.' },
      pros: { type: 'array', items: { type: 'string' }, description: 'Complete replacement list of pros.' },
      cons: { type: 'array', items: { type: 'string' }, description: 'Complete replacement list of cons.' },
      meta_title: { type: 'string', description: 'SEO meta title.' },
      meta_description: { type: 'string', description: 'SEO meta description.' },
      meta_keywords: { type: 'string', description: 'SEO keywords, comma-separated.' },
      faqs: {
        type: 'array',
        description: 'Complete replacement list of FAQs.',
        items: {
          type: 'object',
          properties: { question: { type: 'string' }, answer: { type: 'string' } },
          required: ['question', 'answer'],
        },
      },
    },
  },
}

export async function POST(request: Request) {
  if (!(await checkAuth(request))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const { content, prompt, mode = 'targeted' } = body
    const { title, excerpt, meta_title, meta_description, meta_keywords, pros, cons, faqs } = body

    if (!content?.trim()) {
      return NextResponse.json({ error: 'Content is required' }, { status: 400 })
    }
    if (!prompt?.trim()) {
      return NextResponse.json({ error: 'Prompt is required' }, { status: 400 })
    }
    if (mode !== 'targeted' && mode !== 'expand') {
      return NextResponse.json({ error: 'Invalid editing mode' }, { status: 400 })
    }

    const contentIsHtml = isHtmlArticleContent(content)
    const formatNote = contentIsHtml
      ? 'The article body is HTML — preserve all HTML tags and structure, and return valid HTML.'
      : 'The article body is Markdown — preserve all Markdown syntax (headings, bold, italic, tables, lists, code blocks, horizontal rules).'
    const modeInstructions = mode === 'expand'
      ? `DEPTH MODE:
- Expand the article substantively according to the instruction; do not merely make cosmetic edits.
- Add useful explanations, mechanisms, practical implications, concrete examples, steps, comparisons, trade-offs, risks, or limitations where they serve the instruction.
- Preserve the existing article and its links unless a change is needed for the requested expansion.
- Add depth, not padding: no repetition, generic filler, or restating the same point in different words.
- Never invent hands-on experience, testing, measurements, statistics, sources, or current facts. Use facts already present in the article or write qualitatively when certainty is unavailable.`
      : `TARGETED EDIT MODE:
- Only change what the instruction explicitly asks for. Leave every other field untouched — and OMIT unchanged fields from the tool call.
- Preserve all content, formatting, links, and structure not covered by the instruction.`

    const currentFields = `CURRENT ARTICLE FIELDS
Title: ${title ?? ''}
Excerpt: ${excerpt ?? ''}
SEO meta title: ${meta_title ?? ''}
SEO meta description: ${meta_description ?? ''}
SEO meta keywords: ${meta_keywords ?? ''}
Pros: ${JSON.stringify(pros ?? [])}
Cons: ${JSON.stringify(cons ?? [])}
FAQs: ${JSON.stringify(faqs ?? [])}

ARTICLE BODY (${contentIsHtml ? 'HTML' : 'Markdown'}):
${content}`

    const { args, finishReason } = await kimiChatToolCall(
      [
        {
          role: 'user',
          content: `You are an article editor for a trading and finance website. Apply the instruction below to the article, then call apply_edits with ONLY the fields you changed.

INSTRUCTION: ${prompt}

${modeInstructions}

${formatNote}

Rules:
- If the instruction targets the pros/cons or the SEO meta fields, update those fields (not just the body).
- "pros", "cons" and "faqs" are full-list replacements — include the complete updated list, not just the delta.
- When you return "content", return the entire body in the same format, with only the requested changes applied.
- Never abbreviate, truncate, or summarise the existing article to reduce output length.

${currentFields}`,
        },
      ],
      APPLY_EDITS_TOOL,
      { maxTokens: mode === 'expand' ? 24000 : 16000 }
    )

    const proposal = validateAiEdit(args, {
      originalContent: content,
      prompt,
      contentIsHtml,
      finishReason,
      mode,
    })
    return NextResponse.json(proposal)
  } catch (error: any) {
    console.error('edit-with-prompt error:', error)
    return NextResponse.json({ error: error.message ?? 'Edit failed' }, { status: 500 })
  }
}
