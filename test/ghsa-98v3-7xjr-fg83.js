'use strict'
// An entry whose linkpath is a parent or child of its own path reserved the
// same path twice, as the path itself and as a parent directory of itself, so
// the async extraction waited for itself and never ended. GHSA-98v3-7xjr-fg83.
const t = require('tap')
const fs = require('fs')
const { resolve } = require('path')
const Header = require('../lib/header.js')
const pathReservations = require('../lib/path-reservations.js')
const Unpack = require('../lib/unpack.js')

const ent = (h, body = '') => {
  const data = Buffer.from(body)
  const block = Buffer.alloc(512)
  new Header({ mode: 0o644, ...h, size: data.length }).encode(block, 0)
  const pad = Buffer.alloc((512 - (data.length % 512)) % 512)
  return Buffer.concat([block, data, pad])
}
const EOA = Buffer.alloc(1024)

const unpack = (t, chunks) =>
  new Promise((res, rej) => {
    const cwd = t.testdir()
    // fail the test instead of hanging if the extraction never ends
    const timer = setTimeout(() => {
      rej(new Error('extraction did not end'))
    }, 10000)
    const fail = er => {
      clearTimeout(timer)
      rej(er)
    }
    const u = new Unpack({ cwd, onwarn: () => {} })
    u.on('error', fail)
    u.on('end', () => {
      clearTimeout(timer)
      res({ cwd })
    })
    try {
      u.end(Buffer.concat([...chunks, EOA]))
    } catch (er) {
      fail(er)
    }
  })

t.test('a task that reserves a path and its parent directory runs', t => {
  const reservations = pathReservations()
  const order = []
  reservations.reserve(['a/b', 'a'], done => {
    order.push('first')
    done()
  })
  t.strictSame(order, ['first'], 'the task does not wait for itself')
  reservations.reserve(['a/b/c'], done => {
    order.push('second')
    done()
  })
  t.strictSame(order, ['first', 'second'], 'the next task runs after it')
  t.end()
})

const related = {
  'a link to its parent directory': {
    path: 'a/b',
    type: 'Link',
    linkpath: 'a',
  },
  'a symlink to its child': {
    path: 'a',
    type: 'SymbolicLink',
    linkpath: 'a/b',
  },
  'a symlink to its parent directory': {
    path: 'a/b',
    type: 'SymbolicLink',
    linkpath: 'a',
  },
  'a symlink to its own path': {
    path: 'a',
    type: 'SymbolicLink',
    linkpath: './a',
  },
}

// Only the async extraction reserves paths, so only it can wait for itself.
for (const [name, header] of Object.entries(related)) {
  t.test(`extraction continues after ${name}`, async t => {
    const { cwd } = await unpack(t, [
      ent(header),
      ent({ path: 'after.txt', type: 'File' }, 'ok'),
    ])
    t.equal(fs.readFileSync(resolve(cwd, 'after.txt'), 'utf8'), 'ok')
  })
}
