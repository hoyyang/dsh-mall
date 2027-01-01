import test from 'node:test'
import assert from 'node:assert/strict'
import { visiblePlugins } from '../src/client/market-data.ts'

const entry = {
  owner: 'Example', name: 'board', npm: '@studio/kanban', description: 'Task planner',
  category: 'workflow', isPlugin: true, stars: 5, descriptions: { zh: '任务面板' },
}
function search(query, options = {}, plugins = [entry]) {
  return visiblePlugins(plugins, {
    category: 'all', kind: 'plugin', sort: 'stars-desc', sinceDays: 0, lang: 'en',
    query, ...options,
  })
}

test('paste an exact npm name or repository slug, independent of case and surrounding spaces', () => {
  assert.deepEqual(search('  @Studio/Kanban  '), [entry])
  assert.deepEqual(search('example/BOARD'), [entry])
  assert.deepEqual(search('kanban-cli', {}, [{ ...entry, npm: 'kanban-cli' }]).length, 1)
  assert.deepEqual(search('@example/board'), [])
  assert.deepEqual(search('@studio/kan'), [])
  assert.deepEqual(search('example/board', {}, [{ ...entry, local: true }]), [])
})

test('match the active card description while preserving the original text search', () => {
  assert.deepEqual(search('面板', { lang: 'zh' }), [entry])
  assert.deepEqual(search('面板'), [])
  const tagged = [{ ...entry, tagDescriptions: { zh: '团队协作' } }]
  assert.deepEqual(search('协作', { lang: 'zh' }, tagged), tagged)
  assert.deepEqual(search('面板', { lang: 'zh' }, tagged), [])
  assert.deepEqual(search('PLANNER', { lang: 'zh' }, tagged), tagged)
  assert.deepEqual(search('任务', { lang: 'zh' }, [{ ...entry, tagDescriptions: { zh: '' } }]).length, 1)
})

test('identifier matches still respect filters, null packages and sort order', () => {
  assert.deepEqual(search('@studio/kanban', { category: 'other' }), [])
  assert.deepEqual(search('example/board', { verifiedOnly: true }), [])
  const other = { ...entry, owner: 'Other', stars: 42, npm: null, descriptions: null }
  assert.deepEqual(search('@studio/kanban', {}, [entry, other]), [entry])
  assert.deepEqual(search('  ', {}, [entry, other]), [other, entry])
  assert.deepEqual(search('board', {}, [entry, other]), [other, entry])
})

test('match complete detail topics with hyphens or spaces, without substring hits', () => {
  const tagged = [{ ...entry, topics: ['team-workflow'] }]
  assert.deepEqual(search(' TEAM   workflow ', {}, tagged), tagged)
  assert.deepEqual(search('team-workflow', {}, tagged), tagged)
  assert.deepEqual(search('workflo', {}, tagged), [])
  assert.deepEqual(search('team', {}, tagged), [])
})
