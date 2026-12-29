// Code editor: a textarea over a highlight layer. The text helpers are pure;
// only createEditor touches the DOM.
const KEYWORDS = new Set(['tempo', 'loop', 'play', 'sleep', 'sample', 'synth'])
const SOUNDS = new Set(['kick', 'snare', 'clap', 'hat', 'open', 'rim', 'bass', 'lead', 'pluck'])
const UNIT = '  '

/** Split one line into {type, text} tokens whose texts rebuild the line. */
export function tokenize(line) {
  const tokens = []
  const parts = line.match(/\s+|\S+/g) ?? []
  let previous = ''
  let offset = 0
  for (const text of parts) {
    if (/^\s/.test(text)) tokens.push({ type: 'space', text })
    else if (text.startsWith('#')) {
      tokens.push({ type: 'comment', text: line.slice(offset) })
      break
    } else {
      let type = 'text'
      if (previous === 'loop') type = 'name'
      else if (KEYWORDS.has(text)) type = 'keyword'
      else if (SOUNDS.has(text)) type = 'sound'
      else if (/^[a-g][#b]?[0-7]$/.test(text)) type = 'note'
      else if (/^\d+(\.\d+)?$/.test(text)) type = 'number'
      tokens.push({ type, text })
      previous = text
    }
    offset += text.length
  }
  return tokens
}

// Each edit is {from, to, text, selStart, selEnd}: replace [from, to) with text.
const lineStart = (value, pos) => value.lastIndexOf('\n', pos - 1) + 1

function lineBlock(value, start, end) {
  const from = pos0(value, start)
  // A selection that ends at column 0 does not include that line.
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end
  const next = value.indexOf('\n', last)
  const to = next === -1 ? value.length : next
  return { from, to, lines: value.slice(from, to).split('\n') }
}
const pos0 = (value, pos) => (pos === 0 ? 0 : lineStart(value, pos))

export function indent(value, start, end) {
  if (!value.slice(start, end).includes('\n')) {
    const caret = start + UNIT.length
    return { from: start, to: end, text: UNIT, selStart: caret, selEnd: caret }
  }
  const { from, to, lines } = lineBlock(value, start, end)
  const text = lines.map(line => UNIT + line).join('\n')
  return { from, to, text, selStart: start + UNIT.length, selEnd: end + text.length - (to - from) }
}

export function outdent(value, start, end) {
  const { from, to, lines } = lineBlock(value, start, end)
  const cut = lines.map(line => line.match(/^ {0,2}/)[0].length)
  if (!cut.some(Boolean)) return null
  const text = lines.map((line, i) => line.slice(cut[i])).join('\n')
  const selStart = Math.max(from, start - cut[0])
  const selEnd = Math.max(selStart, end - (to - from - text.length))
  return { from, to, text, selStart, selEnd }
}

export function newline(value, start, end) {
  const before = value.slice(pos0(value, start), start)
  const extra = /^\s*loop\s/.test(before) ? UNIT : ''
  const text = '\n' + before.match(/^[ \t]*/)[0] + extra
  const caret = start + text.length
  return { from: start, to: end, text, selStart: caret, selEnd: caret }
}

export function createEditor({ textarea, highlight, gutter, onInput }) {
  let errorLine = null

  function render() {
    const lines = textarea.value.split('\n')
    highlight.replaceChildren(...lines.map((line, i) => {
      const row = document.createElement('div')
      row.className = i + 1 === errorLine ? 'row bad' : 'row'
      for (const { type, text } of tokenize(line)) {
        if (type === 'space') row.append(text)
        else {
          const span = document.createElement('span')
          span.className = 't-' + type
          span.textContent = text
          row.append(span)
        }
      }
      return row
    }))
    gutter.replaceChildren(...lines.map((_, i) => {
      const number = document.createElement('div')
      number.className = i + 1 === errorLine ? 'row bad' : 'row'
      number.textContent = i + 1
      return number
    }))
    sync()
  }

  function sync() {
    highlight.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`
    gutter.style.transform = `translateY(${-textarea.scrollTop}px)`
  }

  // execCommand is deprecated but is still the only way to keep native undo.
  function apply(edit) {
    if (!edit) return
    textarea.setSelectionRange(edit.from, edit.to)
    const done = edit.text
      ? document.execCommand('insertText', false, edit.text)
      : document.execCommand('delete')
    if (!done) {
      textarea.setRangeText(edit.text, edit.from, edit.to, 'end')
      textarea.dispatchEvent(new Event('input'))
    }
    textarea.setSelectionRange(edit.selStart, edit.selEnd)
  }

  textarea.addEventListener('input', () => {
    render()
    onInput(textarea.value)
  })
  textarea.addEventListener('scroll', sync)
  textarea.addEventListener('keydown', event => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const { value, selectionStart: start, selectionEnd: end } = textarea
    if (event.key === 'Tab') {
      event.preventDefault()
      apply((event.shiftKey ? outdent : indent)(value, start, end))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      apply(newline(value, start, end))
    } else if (event.key === 'Escape') {
      textarea.blur()
    }
  })

  return {
    get value() { return textarea.value },
    /** Replace the program without firing onInput. With undoable, Ctrl+Z brings the old one back. */
    set(value, { undoable = false } = {}) {
      let done = false
      if (undoable) {
        const listener = onInput
        onInput = () => {}
        const focused = document.activeElement
        textarea.focus({ preventScroll: true })
        textarea.select()
        done = document.execCommand('insertText', false, value)
        textarea.blur()
        focused?.focus?.({ preventScroll: true })
        onInput = listener
      }
      if (!done) textarea.value = value
      textarea.setSelectionRange(0, 0)
      textarea.scrollTop = textarea.scrollLeft = 0
      errorLine = null
      render()
    },
    markError(line) {
      if (line === errorLine) return
      errorLine = line
      render()
    },
    /** Scroll a line into view without moving the caret. */
    reveal(line) {
      const height = parseFloat(getComputedStyle(textarea).lineHeight)
      const top = (line - 1) * height
      if (top < textarea.scrollTop || top + height * 2 > textarea.scrollTop + textarea.clientHeight) {
        textarea.scrollTop = Math.max(0, top - textarea.clientHeight / 2)
        sync()
      }
    },
  }
}
