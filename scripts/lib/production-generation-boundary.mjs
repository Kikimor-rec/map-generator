import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'

import ts from 'typescript'

const MODULE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]

const GENERATOR_RUNTIME_EXTENSIONS = new Set(['.ts', '.tsx'])

export async function scanProductionGenerationBoundary({
  rootDir,
  productionRoots = [],
  forbiddenResolvedModules = [],
  forbiddenSymbols = [],
  forbiddenLiterals = [],
  generatorRuntime,
  requiredFactories = [],
}) {
  const absoluteRoot = path.resolve(rootDir)
  const aliases = readPathAliases(absoluteRoot)
  const adjacency = new Map()
  const sourceFiles = new Map()
  const violations = []
  const exactForbiddenModules = new Set(
    forbiddenResolvedModules.map(normalizeModulePath),
  )

  for (const productionRoot of [...productionRoots].sort()) {
    const rootFile = await resolveEntryPoint(absoluteRoot, productionRoot)
    const reachable = await collectReachableFiles({
      absoluteRoot,
      aliases,
      adjacency,
      rootFile,
    })

    for (const { file, chain } of reachable) {
      const repositoryFile = toRepositoryPath(absoluteRoot, file)
      if (exactForbiddenModules.has(normalizeModulePath(repositoryFile))) {
        violations.push({
          kind: 'forbidden-module',
          root: toRepositoryPath(absoluteRoot, rootFile),
          file: repositoryFile,
          importChain: chain.map((chainFile) =>
            toRepositoryPath(absoluteRoot, chainFile),
          ),
        })
      }

      const sourceFile = await getSourceFile(sourceFiles, file)
      const findings = findAstFindings(
        sourceFile,
        new Set(forbiddenSymbols),
        new Set(forbiddenLiterals),
      )
      for (const finding of findings) {
        violations.push({
          ...finding,
          root: toRepositoryPath(absoluteRoot, rootFile),
          file: repositoryFile,
          importChain: chain.map((chainFile) =>
            toRepositoryPath(absoluteRoot, chainFile),
          ),
        })
      }
    }
  }

  if (generatorRuntime !== undefined) {
    const runtimeFiles = await collectGeneratorRuntimeFiles(
      absoluteRoot,
      generatorRuntime.roots,
    )
    const forbiddenRoots = generatorRuntime.forbiddenRoots.map(normalizeRootPath)

    for (const rootFile of runtimeFiles) {
      const reachable = await collectReachableFiles({
        absoluteRoot,
        aliases,
        adjacency,
        rootFile,
        includeFile: (file) =>
          !isExcludedRuntimeFile(toRepositoryPath(absoluteRoot, file)),
      })
      const runtimeViolations = reachable.filter(({ file }) => {
        const repositoryFile = normalizePath(
          toRepositoryPath(absoluteRoot, file),
        )
        return forbiddenRoots.some(
          (forbiddenRoot) =>
            repositoryFile === forbiddenRoot ||
            repositoryFile.startsWith(`${forbiddenRoot}/`),
        )
      })
      for (const violation of runtimeViolations) {
        violations.push({
          kind: 'generator-runtime-import',
          root: toRepositoryPath(absoluteRoot, rootFile),
          file: toRepositoryPath(absoluteRoot, violation.file),
          importChain: violation.chain.map((chainFile) =>
            toRepositoryPath(absoluteRoot, chainFile),
          ),
        })
      }
    }
  }

  for (const requirement of requiredFactories) {
    const rootFile = await resolveEntryPoint(absoluteRoot, requirement.root)
    const program = ts.createProgram({
      rootNames: [rootFile],
      options: { allowJs: true, noResolve: true },
    })
    const sourceFile = program.getSourceFile(rootFile)
    if (sourceFile === undefined) {
      throw new Error(
        `Production entry point cannot be parsed: ${requirement.root}`,
      )
    }
    const checker = program.getTypeChecker()
    const expectedModule = normalizeModulePath(requirement.module)
    const importedSymbols = await findNamedImportSymbols({
      absoluteRoot,
      aliases,
      importer: rootFile,
      sourceFile,
      checker,
      importedName: requirement.name,
      expectedModule,
    })
    const baseViolation = {
      root: toRepositoryPath(absoluteRoot, rootFile),
      factory: requirement.name,
      module: normalizePath(requirement.module),
    }

    if (importedSymbols.size === 0) {
      violations.push({ kind: 'missing-factory-import', ...baseViolation })
    } else if (!hasCallToImportedSymbol(sourceFile, checker, importedSymbols)) {
      violations.push({ kind: 'missing-factory-call', ...baseViolation })
    }
  }

  return violations.sort(compareBoundaryViolations)
}

export async function findForbiddenProductionImports({
  rootDir,
  entryPoints,
  forbiddenFragments,
}) {
  const absoluteRoot = path.resolve(rootDir)
  const aliases = readPathAliases(absoluteRoot)
  const adjacency = new Map()
  const violations = []

  for (const entryPoint of [...entryPoints].sort()) {
    const entryFile = await resolveEntryPoint(absoluteRoot, entryPoint)
    const queue = [{ file: entryFile, chain: [entryFile] }]
    const visited = new Set([entryFile])

    while (queue.length > 0) {
      const current = queue.shift()
      const forbiddenFragment = forbiddenFragments.find((fragment) =>
        matchesForbiddenModule(
          toRepositoryPath(absoluteRoot, current.file),
          fragment,
        ),
      )

      if (forbiddenFragment !== undefined) {
        violations.push({
          entryPoint: toRepositoryPath(absoluteRoot, entryFile),
          forbiddenModule: toRepositoryPath(absoluteRoot, current.file),
          importChain: current.chain.map((file) =>
            toRepositoryPath(absoluteRoot, file),
          ),
        })
        continue
      }

      const importedFiles = await getImportedFiles({
        absoluteRoot,
        aliases,
        adjacency,
        file: current.file,
      })

      for (const importedFile of importedFiles) {
        if (visited.has(importedFile)) continue
        visited.add(importedFile)
        queue.push({
          file: importedFile,
          chain: [...current.chain, importedFile],
        })
      }
    }
  }

  return violations.sort(compareViolations)
}

async function getImportedFiles({
  absoluteRoot,
  aliases,
  adjacency,
  file,
}) {
  const cached = adjacency.get(file)
  if (cached !== undefined) return cached

  const source = await readFile(file, 'utf8')
  const preprocessed = ts.preProcessFile(source, true, true)
  const importedFiles = []

  for (const imported of preprocessed.importedFiles) {
    const resolved = await resolveLocalModule({
      absoluteRoot,
      aliases,
      importer: file,
      specifier: imported.fileName,
    })
    if (resolved !== undefined) importedFiles.push(resolved)
  }

  const stableImports = [...new Set(importedFiles)].sort((left, right) =>
    toRepositoryPath(absoluteRoot, left).localeCompare(
      toRepositoryPath(absoluteRoot, right),
    ),
  )
  adjacency.set(file, stableImports)
  return stableImports
}

async function collectReachableFiles({
  absoluteRoot,
  aliases,
  adjacency,
  rootFile,
  includeFile = () => true,
}) {
  const queue = [{ file: rootFile, chain: [rootFile] }]
  const visited = new Set([rootFile])
  const reachable = []

  while (queue.length > 0) {
    const current = queue.shift()
    reachable.push(current)
    const importedFiles = await getImportedFiles({
      absoluteRoot,
      aliases,
      adjacency,
      file: current.file,
    })
    for (const importedFile of importedFiles) {
      if (visited.has(importedFile) || !includeFile(importedFile)) continue
      visited.add(importedFile)
      queue.push({
        file: importedFile,
        chain: [...current.chain, importedFile],
      })
    }
  }

  return reachable
}

async function getSourceFile(sourceFiles, file) {
  const cached = sourceFiles.get(file)
  if (cached !== undefined) return cached
  const source = await readFile(file, 'utf8')
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindForFile(file),
  )
  sourceFiles.set(file, sourceFile)
  return sourceFile
}

function findAstFindings(sourceFile, forbiddenSymbols, forbiddenLiterals) {
  const symbols = new Set()
  const literals = new Set()

  function visit(node) {
    if (
      ts.isIdentifier(node) &&
      forbiddenSymbols.has(node.text) &&
      !isDeclarationName(node)
    ) {
      symbols.add(node.text)
    }
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      forbiddenLiterals.has(node.text)
    ) {
      literals.add(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  return [
    ...[...literals].sort().map((value) => ({
      kind: 'forbidden-literal',
      value,
    })),
    ...[...symbols].sort().map((symbol) => ({
      kind: 'forbidden-symbol',
      symbol,
    })),
  ]
}

function isDeclarationName(node) {
  const parent = node.parent
  return (
    ((ts.isVariableDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isEnumDeclaration(parent)) &&
      parent.name === node) ||
    ((ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)) &&
      parent.name === node)
  )
}

async function collectGeneratorRuntimeFiles(absoluteRoot, roots) {
  const files = []
  for (const root of [...roots].sort()) {
    const absoluteRuntimeRoot = path.resolve(absoluteRoot, root)
    if (
      !isWithinRoot(absoluteRoot, absoluteRuntimeRoot) ||
      !(await isDirectory(absoluteRuntimeRoot))
    ) {
      throw new Error(`Generator runtime root cannot be read: ${root}`)
    }
    await collectRuntimeDirectory(absoluteRoot, absoluteRuntimeRoot, files)
  }
  return [...new Set(files)].sort((left, right) =>
    toRepositoryPath(absoluteRoot, left).localeCompare(
      toRepositoryPath(absoluteRoot, right),
    ),
  )
}

async function collectRuntimeDirectory(absoluteRoot, directory, files) {
  const entries = await readdir(directory, { withFileTypes: true })

  for (const entry of entries.sort((left, right) =>
    left.name.localeCompare(right.name),
  )) {
    const candidate = path.join(directory, entry.name)
    const repositoryPath = toRepositoryPath(absoluteRoot, candidate)
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') {
        await collectRuntimeDirectory(absoluteRoot, candidate, files)
      }
      continue
    }
    if (
      entry.isFile() &&
      GENERATOR_RUNTIME_EXTENSIONS.has(path.extname(entry.name)) &&
      !isExcludedRuntimeFile(repositoryPath)
    ) {
      files.push(path.resolve(candidate))
    }
  }
}

function isExcludedRuntimeFile(repositoryPath) {
  const normalized = normalizePath(repositoryPath)
  return (
    normalized.startsWith('src/testing/') ||
    normalized.includes('/__tests__/') ||
    /\.(?:test|spec)\.[^/]+$/.test(normalized)
  )
}

async function findNamedImportSymbols({
  absoluteRoot,
  aliases,
  importer,
  sourceFile,
  checker,
  importedName,
  expectedModule,
}) {
  const symbols = new Set()
  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.importClause?.namedBindings === undefined ||
      !ts.isNamedImports(statement.importClause.namedBindings)
    ) {
      continue
    }
    const resolved = await resolveLocalModule({
      absoluteRoot,
      aliases,
      importer,
      specifier: statement.moduleSpecifier.text,
    })
    if (
      resolved === undefined ||
      normalizeModulePath(toRepositoryPath(absoluteRoot, resolved)) !==
        expectedModule
    ) {
      continue
    }
    for (const element of statement.importClause.namedBindings.elements) {
      const sourceName = element.propertyName?.text ?? element.name.text
      if (sourceName !== importedName) continue
      const symbol = checker.getSymbolAtLocation(element.name)
      if (symbol !== undefined) symbols.add(symbol)
    }
  }
  return symbols
}

function hasCallToImportedSymbol(sourceFile, checker, importedSymbols) {
  let found = false
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      importedSymbols.has(checker.getSymbolAtLocation(node.expression))
    ) {
      found = true
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return found
}

function scriptKindForFile(file) {
  switch (path.extname(file)) {
    case '.tsx':
      return ts.ScriptKind.TSX
    case '.jsx':
      return ts.ScriptKind.JSX
    case '.js':
    case '.mjs':
    case '.cjs':
      return ts.ScriptKind.JS
    default:
      return ts.ScriptKind.TS
  }
}

async function resolveEntryPoint(absoluteRoot, entryPoint) {
  const entryFile = path.resolve(absoluteRoot, entryPoint)
  if (!isWithinRoot(absoluteRoot, entryFile) || !(await isFile(entryFile))) {
    throw new Error(`Production entry point does not exist: ${entryPoint}`)
  }
  return entryFile
}

async function resolveLocalModule({
  absoluteRoot,
  aliases,
  importer,
  specifier,
}) {
  const cleanSpecifier = specifier.split(/[?#]/, 1)[0]
  const candidateBases = []

  if (cleanSpecifier.startsWith('.')) {
    candidateBases.push(path.resolve(path.dirname(importer), cleanSpecifier))
  } else {
    for (const alias of aliases) {
      const match = matchAlias(alias.pattern, cleanSpecifier)
      if (match === undefined) continue
      for (const target of alias.targets) {
        candidateBases.push(
          path.resolve(alias.baseUrl, target.replaceAll('*', match)),
        )
      }
    }
  }

  for (const candidateBase of candidateBases) {
    if (!isWithinRoot(absoluteRoot, candidateBase)) continue
    const resolved = await resolveModuleFile(candidateBase)
    if (resolved !== undefined && isWithinRoot(absoluteRoot, resolved)) {
      return resolved
    }
  }

  return undefined
}

async function resolveModuleFile(candidateBase) {
  const extension = path.extname(candidateBase)
  const candidates = []

  if (MODULE_EXTENSIONS.includes(extension)) {
    candidates.push(candidateBase)
  } else if (extension === '') {
    for (const supportedExtension of MODULE_EXTENSIONS) {
      candidates.push(`${candidateBase}${supportedExtension}`)
    }
    for (const supportedExtension of MODULE_EXTENSIONS) {
      candidates.push(path.join(candidateBase, `index${supportedExtension}`))
    }
  }

  for (const candidate of candidates) {
    if (await isFile(candidate)) return path.resolve(candidate)
  }
  return undefined
}

function readPathAliases(absoluteRoot) {
  const defaultAliases = [
    {
      pattern: '@/*',
      targets: ['src/*'],
      baseUrl: absoluteRoot,
    },
  ]
  const configPath = ts.findConfigFile(
    absoluteRoot,
    ts.sys.fileExists,
    'tsconfig.json',
  )
  if (configPath === undefined) return defaultAliases

  const config = ts.readConfigFile(configPath, ts.sys.readFile)
  if (config.error !== undefined) return defaultAliases

  const compilerOptions = config.config.compilerOptions ?? {}
  const baseUrl = path.resolve(
    path.dirname(configPath),
    compilerOptions.baseUrl ?? '.',
  )
  const configuredAliases = Object.entries(compilerOptions.paths ?? {}).map(
    ([pattern, targets]) => ({
      pattern,
      targets,
      baseUrl,
    }),
  )

  const hasRootAlias = configuredAliases.some(
    (alias) => alias.pattern === '@/*',
  )
  return hasRootAlias
    ? configuredAliases
    : [...configuredAliases, ...defaultAliases]
}

function matchAlias(pattern, specifier) {
  const wildcardIndex = pattern.indexOf('*')
  if (wildcardIndex === -1) return pattern === specifier ? '' : undefined

  const prefix = pattern.slice(0, wildcardIndex)
  const suffix = pattern.slice(wildcardIndex + 1)
  if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) {
    return undefined
  }
  return specifier.slice(prefix.length, specifier.length - suffix.length)
}

function matchesForbiddenModule(repositoryPath, forbiddenFragment) {
  const modulePath = removeModuleExtension(normalizePath(repositoryPath))
  const fragment = removeModuleExtension(normalizePath(forbiddenFragment))
  return modulePath === fragment || modulePath.startsWith(`${fragment}/`)
}

function removeModuleExtension(filePath) {
  const extension = MODULE_EXTENSIONS.find((candidate) =>
    filePath.endsWith(candidate),
  )
  return extension === undefined
    ? filePath.replace(/\/$/, '')
    : filePath.slice(0, -extension.length)
}

function normalizeModulePath(filePath) {
  return removeModuleExtension(normalizePath(filePath))
}

function normalizeRootPath(filePath) {
  return normalizePath(filePath).replace(/\/$/, '')
}

function toRepositoryPath(absoluteRoot, file) {
  return normalizePath(path.relative(absoluteRoot, file))
}

function normalizePath(filePath) {
  return filePath.replaceAll('\\', '/').replace(/^\.\//, '')
}

function isWithinRoot(absoluteRoot, candidate) {
  const relative = path.relative(absoluteRoot, candidate)
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) && relative !== '..')
  )
}

async function isFile(file) {
  try {
    return (await stat(file)).isFile()
  } catch {
    return false
  }
}

async function isDirectory(directory) {
  try {
    return (await stat(directory)).isDirectory()
  } catch {
    return false
  }
}

function compareViolations(left, right) {
  return (
    left.entryPoint.localeCompare(right.entryPoint) ||
    left.forbiddenModule.localeCompare(right.forbiddenModule) ||
    left.importChain.join('\0').localeCompare(right.importChain.join('\0'))
  )
}

function compareBoundaryViolations(left, right) {
  return (
    left.root.localeCompare(right.root) ||
    left.kind.localeCompare(right.kind) ||
    (left.file ?? '').localeCompare(right.file ?? '') ||
    (left.factory ?? '').localeCompare(right.factory ?? '') ||
    (left.symbol ?? '').localeCompare(right.symbol ?? '') ||
    (left.value ?? '').localeCompare(right.value ?? '')
  )
}
