import katex from 'katex'
import {
  extractPreparedMathSegments,
  repairInvalidLatexCommands,
  repairMathSegment,
  repairMathSegmentTrailingBackslashes,
  repairMcqOptionsLine,
  repairStrayTextBraces,
  repairTrailingDelimiters,
  splitMathSegments,
} from './amit-math-text'
import { plainReportText } from '../reports/reportText'

function tryRenderLatex(content: string, display: boolean): boolean {
  try {
    katex.renderToString(content, {
      displayMode: display,
      throwOnError: true,
      strict: 'ignore',
    })
    return true
  } catch {
    return false
  }
}

function fallbackRepairChain(content: string): string {
  let result = content
  result = repairTrailingDelimiters(result)
  result = repairInvalidLatexCommands(result)
  result = repairMathSegmentTrailingBackslashes(result)
  result = repairStrayTextBraces(result)
  result = repairMcqOptionsLine(result)
  result = repairMathSegment(result)
  return result
}

function splitForRetry(content: string): string[] {
  const parts = content
    .split(/\\qquad+|\\quad+/)
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.length >= 2 ? parts : [content]
}

function repairMathSegmentContent(content: string, display: boolean): string | null {
  let repaired = repairMathSegment(content)
  if (tryRenderLatex(repaired, display)) return repaired

  repaired = fallbackRepairChain(content)
  if (tryRenderLatex(repaired, display)) return repaired

  const parts = splitForRetry(repaired)
  if (parts.length > 1) {
    const renderedParts = parts
      .map((part) => repairMathSegmentContent(part, false))
      .filter((part): part is string => Boolean(part))
    if (renderedParts.length === parts.length) {
      return renderedParts.join(' \\qquad ')
    }
  }

  return null
}

/** Validate and repair prepared math text before KaTeX auto-render. */
export function validateAndRepairPreparedText(prepared: string): string {
  const lines = prepared.split('\n')

  return lines
    .map((line) => {
      const segments = splitMathSegments(line)
      if (segments.length === 1 && segments[0].kind === 'text') {
        return line
      }

      return segments
        .map((segment) => {
          if (segment.kind === 'text') return segment.content
          const display = segment.display === 'display'
          const repaired = repairMathSegmentContent(segment.content, display)
          if (!repaired) {
            return plainReportText(segment.content) || segment.content
          }
          const mcq = repairMcqOptionsLine(repaired)
          if (mcq.includes('\\(') && mcq !== `\\(${repaired}\\)`) {
            return mcq
          }
          return display ? `\\[${repaired}\\]` : `\\(${repaired}\\)`
        })
        .join('')
    })
    .join('\n')
}

export function allPreparedSegmentsRender(prepared: string): boolean {
  return extractPreparedMathSegments(prepared).every((segment) =>
    tryRenderLatex(segment.content, segment.display),
  )
}

export { tryRenderLatex }
