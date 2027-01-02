import React from 'react'

type TableAlign = 'left' | 'center' | 'right'

/**
 * Parse inline markdown safely into React nodes:
 * **bold**, __bold__, *italic*, `code`, ~~strikethrough~~, <br>
 */
function parseInline(text: string): React.ReactNode[] {
  const regex = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|~~[^~]+~~|\*[^*\s][^*]*\*|\*[^*\s]\*|<br\s*\/?>)/gi
  const parts = text.split(regex)

  return parts.map((part, index) => {
    if (!part) return null
    if (part.startsWith('***') && part.endsWith('***') && part.length >= 6) {
      return (
        <strong key={index}>
          <em>{part.slice(3, -3)}</em>
        </strong>
      )
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('__') && part.endsWith('__') && part.length >= 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 3) {
      return <em key={index}>{part.slice(1, -1)}</em>
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return <code key={index}>{part.slice(1, -1)}</code>
    }
    if (part.startsWith('~~') && part.endsWith('~~') && part.length >= 4) {
      return <del key={index}>{part.slice(2, -2)}</del>
    }
    if (/^<br\s*\/?>$/i.test(part)) {
      return <br key={index} />
    }
    return part
  })
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1)

  const cells: string[] = []
  let current = ''
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|'
      i++
      continue
    }
    if (ch === '|') {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  cells.push(current.trim())
  return cells
}

function parseTableAlignments(line: string): TableAlign[] | null {
  const trimmed = line.trim()
  if (!trimmed.includes('|') && !/^:?-{3,}:?$/.test(trimmed)) return null
  const cells = splitTableRow(trimmed)
  if (cells.length === 0) return null
  const aligns: TableAlign[] = []
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) return null
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    if (left && right) aligns.push('center')
    else if (right) aligns.push('right')
    else aligns.push('left')
  }
  return aligns
}

function isTableRowCandidate(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.length > 0 && trimmed.includes('|')
}

interface MarkdownContentProps {
  content: string
}

export default function MarkdownContent({ content }: MarkdownContentProps) {
  if (!content) return null

  const rawLines = content.replace(/\r\n/g, '\n').split('\n')
  const nodes: React.ReactNode[] = []

  let currentList: { type: 'ul' | 'ol'; items: React.ReactNode[] } | null = null

  const flushList = () => {
    if (!currentList) return
    const key = `${currentList.type}-${nodes.length}`
    if (currentList.type === 'ul') {
      nodes.push(
        <ul key={key}>
          {currentList.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )
    } else {
      nodes.push(
        <ol key={key}>
          {currentList.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ol>
      )
    }
    currentList = null
  }

  for (let idx = 0; idx < rawLines.length; idx++) {
    const line = rawLines[idx]
    const trimmed = line.trim()

    if (!trimmed) {
      flushList()
      continue
    }

    // Fenced code block (``` ... ```)
    if (trimmed.startsWith('```')) {
      flushList()
      const codeLines: string[] = []
      let j = idx + 1
      while (j < rawLines.length && !rawLines[j].trim().startsWith('```')) {
        codeLines.push(rawLines[j])
        j++
      }
      nodes.push(
        <pre key={`pre-${idx}`} className="md-code-block">
          <code>{codeLines.join('\n')}</code>
        </pre>
      )
      idx = j
      continue
    }

    // GFM table: header row + separator row (| --- | --- |) + body rows
    if (idx + 1 < rawLines.length && isTableRowCandidate(line)) {
      const aligns = parseTableAlignments(rawLines[idx + 1])
      const headerCells = aligns ? splitTableRow(line) : null
      if (aligns && headerCells && headerCells.length > 0) {
        flushList()
        const colCount = Math.max(headerCells.length, aligns.length)
        const bodyRows: string[][] = []
        let j = idx + 2
        while (j < rawLines.length && isTableRowCandidate(rawLines[j])) {
          bodyRows.push(splitTableRow(rawLines[j]))
          j++
        }
        nodes.push(
          <div
            key={`tbl-${idx}`}
            className="md-table-wrap"
            role="region"
            aria-label="Tabel data"
            tabIndex={0}
          >
            <table className="md-table">
              <thead>
                <tr>
                  {Array.from({ length: colCount }, (_, c) => (
                    <th key={c} scope="col" data-align={aligns[c] ?? 'left'}>
                      {parseInline(headerCells[c] ?? '')}
                    </th>
                  ))}
                </tr>
              </thead>
              {bodyRows.length > 0 && (
                <tbody>
                  {bodyRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {Array.from({ length: colCount }, (_, c) => (
                        <td key={c} data-align={aligns[c] ?? 'left'}>
                          {parseInline(row[c] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        )
        idx = j - 1
        continue
      }
    }

    // Horizontal rule (---, ***, ___)
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      flushList()
      nodes.push(<hr key={`hr-${idx}`} className="md-hr" />)
      continue
    }

    // Blockquote (> text)
    if (trimmed.startsWith('>')) {
      flushList()
      const quoteLines: string[] = [trimmed.replace(/^>\s?/, '')]
      let j = idx + 1
      while (j < rawLines.length && rawLines[j].trim().startsWith('>')) {
        quoteLines.push(rawLines[j].trim().replace(/^>\s?/, ''))
        j++
      }
      nodes.push(
        <blockquote key={`bq-${idx}`} className="md-blockquote">
          {quoteLines.map((qLine, qIdx) => (
            <p key={qIdx}>{parseInline(qLine)}</p>
          ))}
        </blockquote>
      )
      idx = j - 1
      continue
    }

    // Bullet list (* item, - item, + item)
    const bulletMatch = line.match(/^(\s*)(?:[-*+])\s+(.+)$/)
    if (bulletMatch) {
      const itemContent = parseInline(bulletMatch[2])
      if (currentList && currentList.type === 'ul') {
        currentList.items.push(itemContent)
      } else {
        flushList()
        currentList = { type: 'ul', items: [itemContent] }
      }
      continue
    }

    // Numbered list (1. item, 2) item)
    const numberMatch = line.match(/^(\s*)(?:\d+)[.)]\s+(.+)$/)
    if (numberMatch) {
      const itemContent = parseInline(numberMatch[2])
      if (currentList && currentList.type === 'ol') {
        currentList.items.push(itemContent)
      } else {
        flushList()
        currentList = { type: 'ol', items: [itemContent] }
      }
      continue
    }

    flushList()

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/)
    if (headingMatch) {
      const level = headingMatch[1].length
      const contentNode = parseInline(headingMatch[2])
      if (level === 1) nodes.push(<h2 key={`h2-${idx}`}>{contentNode}</h2>)
      else if (level === 2) nodes.push(<h3 key={`h3-${idx}`}>{contentNode}</h3>)
      else nodes.push(<h4 key={`h4-${idx}`}>{contentNode}</h4>)
      continue
    }

    // Regular paragraph line
    nodes.push(<p key={`p-${idx}`}>{parseInline(line)}</p>)
  }

  flushList()

  return <div className="markdown-render-body">{nodes}</div>
}
