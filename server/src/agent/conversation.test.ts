import assert from 'node:assert/strict'
import { appendFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileConversation } from './conversation.ts'
import { say } from './testing.ts'

test('F2: a line cut short by a crash is skipped and later lines survive', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'slug-')), 'c.jsonl')
  const conversation = fileConversation(path)
  assert.deepEqual(await conversation.load(), [])
  await conversation.append([say('one')])
  await appendFile(path, '[{"type":"model_ou')
  await conversation.append([say('two')])
  assert.deepEqual(await conversation.load(), [say('one'), say('two')])
  await conversation.restart([say('summary')])
  await conversation.append([say('three')])
  assert.deepEqual(await conversation.load(), [say('summary'), say('three')])
})
