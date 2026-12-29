// Code editor: a textarea over a highlight layer. The text helpers are pure;
// only createEditor touches the DOM.
const KEYWORDS = new Set(['tempo', 'loop', 'play', 'sleep', 'sample', 'synth', 'beat'])
const SOUNDS = new Set(['kick', 'snare', 'clap', 'hat', 'open', 'rim', 'bass', 'lead', 'pluck'])
const UNIT = '  '
const OVERSCAN = 10
const HITS = { x: 'hit', o: 'soft', '.': 'rest' }

/** Split one line into {type, text} tokens whose texts rebuild the line. */
export function tokenize(line) {
  const tokens = []
  const parts = line.match(/\s+|\S+/g) ?? []
  let previous = ''
  let offset = 0
  let first = ''
  let word = 0
  for (const text of parts) {
    if (/^\s/.test(text)) tokens.push({ type: 'space', text })
    else if (text.startsWith('#')) {
      tokens.push({ type: 'comment', text: line.slice(offset) })
      break
    } else if (first === 'beat' && word === 2 && /^[xo.]+$/.test(text)) {
      for (const [run] of text.matchAll(/x+|o+|\.+/g)) tokens.push({ type: HITS[run[0]], text: run })
      word++
    } else {
      let type = 'text'
      if (previous === 'loop') type = 'name'
      else if (KEYWORDS.has(text)) type = 'keyword'
      else if (SOUNDS.has(text)) type = 'sound'
      else if (/^[a-g][#b]?[0-7]$/.test(text)) type = 'note'
      else if (/^\d+(\.\d+)?(\/\d+)?$/.test(text)) type = 'number'
      tokens.push({ type, text })
      previous = text
      first ||= text
      word++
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

// The visitor's program in storage. A link's program only takes the draft's place
// once it is edited, and every draft replaced that way is kept until it is restored,
// newest first.
export function createDrafts(storage, key = 'bloodrave.draft') {
  const slot = n => 'bloodrave.backup' + (n ? '.' + n : '')
  let linked = false
  // Private mode or a full disk: keep going without storage.
  const get = name => { try { return storage.getItem(name) } catch { return null } }
  const set = (name, value) => { try { storage.setItem(name, value); return true } catch { return false } }
  const backups = () => {
    let count = 0
    while (get(slot(count)) !== null) count++
    return count
  }
  // Before a link's program is edited, the draft itself is still the newest work.
  const waiting = () => (linked ? get(key) : null)

  return {
    read: () => get(key),
    /** A link's program is now in the editor. */
    shared(source) { linked = get(key) !== source },
    /** The draft itself is in the editor. */
    own() { linked = false },
    save(source) {
      const draft = get(key)
      if (linked && draft !== null && draft !== source && !set(slot(backups()), draft)) return
      linked = false
      set(key, source)
    },
    /** The text "Restore my draft" would bring back, or null when there is none. */
    restorable(current) {
      const text = waiting() ?? get(slot(Math.max(0, backups() - 1)))
      return text === current ? null : text
    },
    restore() {
      const draft = waiting()
      linked = false
      if (draft !== null) return draft
      const last = slot(Math.max(0, backups() - 1))
      const text = get(last)
      // If it could not be stored, the draft still is, and must be backed up like any other.
      linked = text !== null && !set(key, text)
      if (text !== null && !linked) {
        try { storage.removeItem(last) } catch { /* kept, offered again */ }
      }
      return text
    },
  }
}

export function createEditor({ textarea, highlight, gutter, onInput }) {
  let errorLine = null
  let lines = ['']
  let from = 0
  let to = 0

  const lineHeight = () => parseFloat(getComputedStyle(textarea).lineHeight) || 22
  const firstLine = height => Math.min(lines.length - 1, Math.max(0, Math.floor(textarea.scrollTop / height)))

  // Only the lines near the viewport exist in the DOM, so a huge program types like a small one.
  function range(height) {
    const first = firstLine(height)
    return [Math.max(0, first - OVERSCAN), Math.min(lines.length, first + Math.ceil(textarea.clientHeight / height) + OVERSCAN)]
  }

  function render() {
    lines = textarea.value.split('\n')
    // Room for the longest number, so the gutter does not change width while scrolling.
    gutter.style.minWidth = `calc(${String(lines.length).length}ch + 8px)`
    draw()
  }

  function draw() {
    const height = lineHeight()
    ;[from, to] = range(height)
    highlight.replaceChildren(...lines.slice(from, to).map((line, i) => {
      const row = document.createElement('div')
      row.className = from + i + 1 === errorLine ? 'row bad' : 'row'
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
    gutter.replaceChildren(...lines.slice(from, to).map((_, i) => {
      const number = document.createElement('div')
      number.className = from + i + 1 === errorLine ? 'row bad' : 'row'
      number.textContent = from + i + 1
      return number
    }))
    place(height)
  }

  function place(height) {
    const y = from * height - textarea.scrollTop
    highlight.style.transform = `translate(${-textarea.scrollLeft}px, ${y}px)`
    gutter.style.transform = `translateY(${y}px)`
  }

  function sync() {
    const height = lineHeight()
    const [a, b] = range(height)
    if (a !== from || b !== to) draw()
    else place(height)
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
  if (globalThis.ResizeObserver) new ResizeObserver(sync).observe(textarea)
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
    get firstLine() { return firstLine(lineHeight()) },
    /** Roughly where the caret is on screen, in client pixels. */
    caret() {
      const { value, selectionEnd, scrollLeft, scrollTop } = textarea
      let line = 0
      for (let at = value.indexOf('\n'); at !== -1 && at < selectionEnd; at = value.indexOf('\n', at + 1)) line++
      const column = selectionEnd - pos0(value, selectionEnd)
      const style = getComputedStyle(textarea)
      const box = textarea.getBoundingClientRect()
      const x = box.left + parseFloat(style.paddingLeft) + column * parseFloat(style.fontSize) * 0.6 - scrollLeft
      const y = box.top + parseFloat(style.paddingTop) + (line + 0.5) * lineHeight() - scrollTop
      return { x: Math.min(box.right, Math.max(box.left, x)), y: Math.min(box.bottom, Math.max(box.top, y)) }
    },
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
