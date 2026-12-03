import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, inHours, summary } from './lib.mjs'

const rows = [
  { id: 'false_a', mine: false, meta: '[10:00, 12/3/2026] Ana: ', text: 'hi' },
  { id: 'true_b', mine: true, meta: '[10:01, 12/3/2026] Me: ', text: 'hey' },
  { id: 'false_c', mine: false, meta: '[10:05, 12/3/2026] Ana: ', text: 'is Thursday still on?' },
  { id: 'false_d', mine: false, meta: '', text: '' },
]

test('only new messages that aren\'t mine', () => {
  assert.deepEqual(fresh(rows, 'false_a').map(r => r.id), ['false_c', 'false_d'])
  assert.deepEqual(fresh(rows, 'false_d'), [])
  assert.deepEqual(fresh(rows, 'not-loaded').map(r => r.id), ['false_a', 'false_c', 'false_d'])
})

test('quiet hours', () => {
  assert.equal(inHours(23, '23-8'), true)
  assert.equal(inHours(3, '23-8'), true)
  assert.equal(inHours(8, '23-8'), false)
  assert.equal(inHours(14, '13-15'), true)
  assert.equal(inHours(15, '13-15'), false)
  assert.equal(inHours(3, ''), false)
})

test('summary', () => {
  assert.equal(summary('Book club', rows.slice(2)),
    'New WhatsApp messages in Book club:\n[10:05, 12/3/2026] Ana: is Thursday still on?\n(media)')
  assert.equal(summary('Book club', [rows[0]]), 'New WhatsApp message in Book club:\n[10:00, 12/3/2026] Ana: hi')
})
