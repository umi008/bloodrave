import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenize, indent, outdent, newline } from '../web/editor.js'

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
