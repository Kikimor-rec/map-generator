/* global URL, console, process */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const configPath = path.join(repoRoot, 'tsconfig.json')
const maintainedScripts = [
  'scripts/test_skeleton.ts',
  'scripts/test_grid.ts',
  'scripts/test_generation_variants.ts',
  'scripts/test_features.ts',
  'scripts/reproduce_freeze.ts',
  'scripts/test_station.ts',
]
const formatHost = {
  getCanonicalFileName: file => file,
  getCurrentDirectory: () => repoRoot,
  getNewLine: () => ts.sys.newLine,
}
const fail = diagnostics => {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, formatHost))
  process.exit(1)
}
const config = ts.readConfigFile(configPath, ts.sys.readFile)
if (config.error) fail([config.error])
const parsedConfig = ts.parseJsonConfigFileContent(
  config.config,
  ts.sys,
  repoRoot,
  undefined,
  configPath,
)
if (parsedConfig.errors.length > 0) fail(parsedConfig.errors)
const rootNames = [
  'scripts/maintained-script-globals.d.ts',
  ...maintainedScripts,
].map(file => path.join(repoRoot, file))
const program = ts.createProgram({
  rootNames,
  options: {
    ...parsedConfig.options,
    noEmit: true,
    composite: false,
    incremental: false,
    tsBuildInfoFile: undefined,
  },
})
const diagnostics = ts.getPreEmitDiagnostics(program)
if (diagnostics.length > 0) fail(diagnostics)
