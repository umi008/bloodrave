import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenize, indent, outdent, newline, createEditor, createDrafts } from '../web/editor.js'

const kinds = line => tokenize(line).filter(t => t.type !== 'space').map(t => [t.type, t.text])
const apply = (value, e) => value.slice(0, e.from) + e.text + value.slice(e.to)

test('keywords, loop names, sounds, notes and numbers are told apart', () => {
  assert.deepEqual(kinds('loop drums'), [['keyword', 'loop'], ['name', 'drums']])
  assert.deepEqual(kinds('  sample kick 0.5'), [['keyword', 'sample'], ['sound', 'kick'], ['number', '0.5']])
  assert.deepEqual(kinds('  play c2 eb4 f#3'), [['keyword', 'play'], ['note', 'c2'], ['note', 'eb4'], ['note', 'f#3']])
  assert.deepEqual(kinds('tempo 128'), [['keyword', 'tempo'], ['number', '128']])
  assert.deepEqual(kinds('synth pluck'), [['keyword', 'synth'], ['sound', 'pluck']])
  assert.deepEqual(kinds('wat'), [['text', 'wat']])
})

test('a comment starts at line start or after a space, never inside a note', () => {
  assert.deepEqual(kinds('# loop'), [['comment', '# loop']])
  assert.deepEqual(kinds('  sleep 1 # c2'), [['keyword', 'sleep'], ['number', '1'], ['comment', '# c2']])
  assert.deepEqual(kinds('play c#2'), [['keyword', 'play'], ['note', 'c#2']])
})

test('tokens rebuild the line exactly', () => {
  const line = '   play  c2\te3   # x  '
  assert.equal(tokenize(line).map(t => t.text).join(''), line)
})

test('tab inserts two spaces at the cursor', () => {
  const e = indent('ab', 1, 1)
  assert.equal(apply('ab', e), 'a  b')
  assert.deepEqual([e.selStart, e.selEnd], [3, 3])
})

test('tab over several lines indents each of them', () => {
  const v = 'a\nb\nc'
  const e = indent(v, 0, 3)
  assert.equal(apply(v, e), '  a\n  b\nc')
  assert.deepEqual([e.selStart, e.selEnd], [2, 7])
})

test('shift tab removes up to two leading spaces per line', () => {
  const v = '  a\n b\nc'
  const e = outdent(v, 0, v.length)
  assert.equal(apply(v, e), 'a\nb\nc')
  const one = outdent('    x', 5, 5)
  assert.equal(apply('    x', one), '  x')
  assert.equal(one.selStart, 3)
  assert.equal(outdent('x', 0, 0), null)
})

test('enter keeps indentation and indents after a loop line', () => {
  for (const [value, want] of [
    ['  sleep 1', '  sleep 1\n  '],
    ['loop drums', 'loop drums\n  '],
    ['loop d # hi', 'loop d # hi\n  '],
    ['tempo 120', 'tempo 120\n'],
  ]) {
    const e = newline(value, value.length, value.length)
    assert.equal(apply(value, e), want)
    assert.equal(e.selStart, want.length)
  }
})

test('beat is a keyword and its pattern is coloured by hit, soft hit and rest', () => {
  assert.deepEqual(kinds('  beat kick x..xo. 1/8'), [
    ['keyword', 'beat'], ['sound', 'kick'], ['hit', 'x'], ['rest', '..'], ['hit', 'x'], ['soft', 'o'], ['rest', '.'], ['number', '1/8'],
  ])
  assert.equal(tokenize('beat hat x.o  # y').map(t => t.text).join(''), 'beat hat x.o  # y')
  assert.deepEqual(kinds('loop xo'), [['keyword', 'loop'], ['name', 'xo']])
})

function fakeEditor() {
  const node = () => ({
    children: [], style: {}, listeners: {},
    append(...items) { this.children.push(...items) },
    replaceChildren(...items) { this.children = items },
    addEventListener(type, fn) { this.listeners[type] = fn },
  })
  globalThis.document = { createElement: node }
  globalThis.getComputedStyle = () => ({ lineHeight: '20px', fontSize: '10px', paddingTop: '8px', paddingLeft: '8px' })
  const textarea = Object.assign(node(), { value: '', scrollTop: 0, scrollLeft: 0, clientHeight: 400, setSelectionRange() {} })
  const highlight = node()
  const gutter = node()
  const editor = createEditor({ textarea, highlight, gutter, onInput() {} })
  return { editor, textarea, highlight, gutter }
}

test('only the visible lines are drawn, with their right numbers, however long the program', () => {
  const { editor, textarea, highlight, gutter } = fakeEditor()
  editor.set('sleep 1\n'.repeat(65535) + 'sleep 2')
  assert.ok(highlight.children.length < 60)
  assert.equal(gutter.children[0].textContent, 1)
  textarea.scrollTop = 20 * 30000
  textarea.listeners.scroll()
  assert.equal(editor.firstLine, 30000)
  assert.ok(gutter.children.some(row => row.textContent === 30001))
  assert.ok(gutter.children.length < 60)
  editor.markError(30002)
  assert.equal(gutter.children.find(row => row.textContent === 30002).className, 'row bad')
})

test('a short program is drawn whole', () => {
  const { editor, highlight } = fakeEditor()
  editor.set('a\nb\nc')
  assert.equal(highlight.children.length, 3)
})

function store(initial = {}) {
  const map = new Map(Object.entries(initial))
  return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }
}

test('editing a shared program keeps the own draft, across reloads and a second link', () => {
  const storage = store({ 'bloodrave.draft': 'mine' })
  let drafts = createDrafts(storage)
  drafts.shared()
  assert.equal(drafts.restorable('link A'), 'mine')
  drafts.save('link A!')
  assert.equal(drafts.read(), 'link A!')
  drafts = createDrafts(storage)
  assert.equal(drafts.restorable('link A!'), 'mine')
  drafts.shared()
  drafts.save('link B!')
  assert.equal(drafts.restore(), 'link A!')
  assert.equal(drafts.restorable('link A!'), 'mine')
  assert.equal(drafts.restore(), 'mine')
  assert.equal(drafts.read(), 'mine')
  assert.equal(drafts.restorable('mine'), null)
})

test('work done after editing a shared program survives a second link, before and after it is edited', () => {
  const storage = store({ 'bloodrave.draft': 'mine' })
  const drafts = createDrafts(storage)
  drafts.shared('link A')
  drafts.save('link A!')
  drafts.save('hours of work')
  drafts.shared('link B')
  assert.equal(drafts.restorable('link B'), 'hours of work')
  assert.equal(drafts.restore(), 'hours of work')
  assert.equal(drafts.read(), 'hours of work')
  assert.equal(drafts.restorable('hours of work'), 'mine')
  drafts.shared('link B')
  drafts.save('link B!')
  assert.equal(drafts.restorable('link B!'), 'hours of work')
})

test('a backup kept by an earlier version of the page is still restored', () => {
  const drafts = createDrafts(store({ 'bloodrave.draft': 'link A!', 'bloodrave.backup': 'mine' }))
  assert.equal(drafts.restore(), 'mine')
  assert.equal(drafts.restorable('mine'), null)
})

test('a full disk never costs the draft that could not be backed up', () => {
  const storage = store({ 'bloodrave.draft': 'mine' })
  const { setItem } = storage
  const drafts = createDrafts(storage)
  drafts.shared('link A')
  storage.setItem = () => { throw new Error('full') }
  drafts.save('link A!')
  storage.setItem = setItem
  assert.equal(drafts.read(), 'mine')
  assert.equal(drafts.restorable('link A!'), 'mine')
})

test('a restore that could not be stored does not cost the current draft', () => {
  const storage = store({ 'bloodrave.draft': 'link A!', 'bloodrave.backup': 'mine' })
  const { setItem } = storage
  const drafts = createDrafts(storage)
  storage.setItem = () => { throw new Error('full') }
  assert.equal(drafts.restore(), 'mine')
  storage.setItem = setItem
  drafts.save('mine!')
  assert.equal(drafts.read(), 'mine!')
  assert.equal(drafts.restorable('mine!'), 'link A!')
})

test('a link that is only looked at does not freeze an old draft as the backup', () => {
  const drafts = createDrafts(store({ 'bloodrave.draft': 'old' }))
  drafts.shared()
  drafts.own()
  drafts.save('newer')
  drafts.shared()
  drafts.save('link!')
  assert.equal(drafts.restorable('link!'), 'newer')
})

test('nothing to restore without an own draft, and broken storage is survived', () => {
  const drafts = createDrafts(store())
  drafts.shared()
  drafts.save('x')
  assert.equal(drafts.restorable('x'), null)
  const broken = createDrafts({ getItem() { throw 1 }, setItem() { throw 1 }, removeItem() { throw 1 } })
  broken.shared()
  broken.save('x')
  assert.equal(broken.restorable('y'), null)
})
