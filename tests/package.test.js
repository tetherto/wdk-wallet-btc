import { describe, expect, test } from '@jest/globals'

import { readFileSync, readdirSync } from 'fs'
import { isBuiltin } from 'module'
import { join } from 'path'
import { fileURLToPath } from 'url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

const DECLARED = new Set(Object.keys({
  ...pkg.dependencies,
  ...pkg.peerDependencies,
  ...pkg.optionalDependencies
}))

const IMPORT_PATTERN = /(?:\bfrom\s+|\bimport\s*\(\s*(?:\/\*[^*]*\*\/\s*)?)'([^'.][^']*)'/g

function listSourceFiles (dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return listSourceFiles(path)
    return entry.name.endsWith('.js') ? [path] : []
  })
}

function getImportedPackages (file) {
  const code = readFileSync(file, 'utf8')
    .replace(/\/\*\*[\s\S]*?\*\//g, '') // JSDoc blocks, which only import types
    .replace(/^\s*\/\/.*$/gm, '')

  return [...code.matchAll(IMPORT_PATTERN)]
    .map(([, specifier]) => specifier)
    .filter((specifier) => !isBuiltin(specifier))
    .map((specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/'))
}

describe('package.json', () => {
  test('should declare every package the source imports', () => {
    const files = [join(ROOT, 'index.js'), ...listSourceFiles(join(ROOT, 'src'))]

    const undeclared = files.flatMap((file) => getImportedPackages(file)
      .filter((name) => !DECLARED.has(name))
      .map((name) => `${name} (${file.slice(ROOT.length)})`))

    expect(undeclared).toEqual([])
  })
})
