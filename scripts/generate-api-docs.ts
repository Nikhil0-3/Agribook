import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('../server/node_modules/typescript/lib/typescript.js') as typeof import('typescript');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const serverSrc = path.join(repoRoot, 'server', 'src');
const docsDir = path.join(repoRoot, 'docs');

interface FieldSpec {
  name: string;
  type: string;
  required: boolean;
  details: string;
}

interface EndpointSpec {
  method: string;
  fullPath: string;
  auth: string;
  schemas: Array<{
    name: string;
    sourceFile: string;
    fields: FieldSpec[];
  }>;
}

function readSource(filePath: string) {
  const text = fs.readFileSync(filePath, 'utf8');
  return ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);
}

function summarizeZodExpression(node: ts.Expression, sf: ts.SourceFile): { type: string; required: boolean; details: string } {
  let current: ts.Expression = node;
  let required = true;
  const details: string[] = [];

  // Unwrap chained calls: z.string().trim().min(1).optional().default('x')
  const calls: Array<{ name: string; argsText: string[] }> = [];
  while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
    const methodName = current.expression.name.text;
    const argsText = current.arguments.map((a) => a.getText(sf));
    calls.unshift({ name: methodName, argsText });
    current = current.expression.expression;
  }

  // Handle z.coerce.number() / z.string() / z.enum(...)
  let baseType = 'unknown';
  if (ts.isPropertyAccessExpression(current)) {
    baseType = current.name.text;
  } else {
    const firstCall = calls.shift();
    if (firstCall) {
      baseType = firstCall.name;
      if (firstCall.name === 'enum' && firstCall.argsText.length > 0) {
        details.push(`enum ${firstCall.argsText[0]}`);
      } else if (firstCall.name === 'literal' && firstCall.argsText.length > 0) {
        details.push(`literal ${firstCall.argsText[0]}`);
      } else if (firstCall.name === 'array') {
        baseType = 'array';
      } else if (firstCall.name === 'object') {
        baseType = 'object';
      }
    } else {
      baseType = current.getText(sf);
    }
  }

  for (const call of calls) {
    if (call.name === 'optional' || call.name === 'nullish') {
      required = false;
    } else if (call.name === 'nullable') {
      details.push('nullable');
    } else if (call.name === 'default') {
      required = false;
      details.push(`default=${call.argsText[0] ?? ''}`);
    } else if (['int', 'positive', 'nonnegative', 'email', 'url', 'trim'].includes(call.name)) {
      details.push(call.name);
    } else if (['min', 'max', 'length', 'regex'].includes(call.name)) {
      details.push(`${call.name}(${call.argsText[0] ?? ''})`);
    }
  }

  return { type: baseType, required, details: details.join(', ') };
}

function extractFieldsFromObjectLiteral(
  objLiteral: ts.ObjectLiteralExpression,
  sf: ts.SourceFile
): FieldSpec[] {
  const fields: FieldSpec[] = [];
  for (const prop of objLiteral.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const fieldName = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)
      ? prop.name.text
      : prop.name.getText(sf);
    const info = summarizeZodExpression(prop.initializer, sf);
    fields.push({
      name: fieldName,
      type: info.type,
      required: info.required,
      details: info.details
    });
  }
  return fields;
}

function collectZodSchemasInFile(filePath: string): Map<string, { sourceFile: string; fields: FieldSpec[] }> {
  const map = new Map<string, { sourceFile: string; fields: FieldSpec[] }>();
  if (!fs.existsSync(filePath)) return map;
  const sf = readSource(filePath);
  const rel = path.relative(repoRoot, filePath).replace(/\\/g, '/');

  function visit(node: ts.Node) {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        const name = decl.name.text;
        // Look for z.object({ ... }) anywhere as root or base call
        let expr: ts.Expression = decl.initializer;
        while (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
          if (
            expr.expression.name.text === 'object' &&
            ts.isIdentifier(expr.expression.expression) &&
            expr.expression.expression.text === 'z' &&
            expr.arguments[0] &&
            ts.isObjectLiteralExpression(expr.arguments[0])
          ) {
            map.set(name, {
              sourceFile: rel,
              fields: extractFieldsFromObjectLiteral(expr.arguments[0], sf)
            });
            break;
          }
          expr = expr.expression.expression;
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return map;
}

function resolveImportMap(sf: ts.SourceFile, dir: string): Map<string, string> {
  const imports = new Map<string, string>();
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const spec = stmt.moduleSpecifier.text;
    if (!spec.startsWith('.')) continue;
    const resolvedTs = path.resolve(dir, spec.replace(/\.js$/, '.ts'));
    if (!stmt.importClause) continue;
    if (stmt.importClause.name) {
      imports.set(stmt.importClause.name.text, resolvedTs);
    }
    if (stmt.importClause.namedBindings && ts.isNamedImports(stmt.importClause.namedBindings)) {
      for (const el of stmt.importClause.namedBindings.elements) {
        imports.set(el.name.text, resolvedTs);
      }
    }
  }
  return imports;
}

function generate(): void {
  const indexFile = path.join(serverSrc, 'index.ts');
  const indexSf = readSource(indexFile);
  const indexImports = resolveImportMap(indexSf, serverSrc);

  // Discover mounted route modules from v1.use('/prefix', routeVar)
  const mounts: Array<{ prefix: string; routeFile: string }> = [];
  function scanMounts(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'v1' &&
      node.expression.name.text === 'use' &&
      node.arguments.length >= 2 &&
      ts.isStringLiteral(node.arguments[0]) &&
      ts.isIdentifier(node.arguments[1])
    ) {
      const mountPath = node.arguments[0].text;
      const routeVar = node.arguments[1].text;
      const routeFile = indexImports.get(routeVar);
      if (routeFile) {
        mounts.push({ prefix: `/api/v1${mountPath}`, routeFile });
      }
    }
    ts.forEachChild(node, scanMounts);
  }
  scanMounts(indexSf);

  // Deduplicate identical prefix + file entries if aliased, preserving both mounts in output
  const endpoints: EndpointSpec[] = [];

  for (const { prefix, routeFile } of mounts) {
    if (!fs.existsSync(routeFile)) continue;
    const sf = readSource(routeFile);
    const localSchemas = collectZodSchemasInFile(routeFile);
    const routeImports = resolveImportMap(sf, path.dirname(routeFile));

    // Also inspect imported service schemas referenced in validate()/parse()
    const importedSchemaCache = new Map<string, Map<string, { sourceFile: string; fields: FieldSpec[] }>>();
    const lookupSchema = (schemaName: string) => {
      if (localSchemas.has(schemaName)) return localSchemas.get(schemaName)!;
      const impPath = routeImports.get(schemaName);
      if (!impPath) return null;
      if (!importedSchemaCache.has(impPath)) {
        importedSchemaCache.set(impPath, collectZodSchemasInFile(impPath));
      }
      return importedSchemaCache.get(impPath)!.get(schemaName) ?? null;
    };

    const httpMethods = new Set(['get', 'post', 'put', 'patch', 'delete']);
    function visitRoute(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'router' &&
        httpMethods.has(node.expression.name.text) &&
        node.arguments.length >= 2 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const method = node.expression.name.text.toUpperCase();
        const subPath = node.arguments[0].text;
        const fullPath = subPath === '/' ? prefix : `${prefix}${subPath}`;
        const argsText = node.arguments.slice(1).map((a) => a.getText(sf)).join(' | ');

        // Derive auth / capability summary from middleware arguments
        const authTokens: string[] = [];
        if (argsText.includes('requireCapability(')) {
          for (const m of argsText.matchAll(/requireCapability\(([^)]+)\)/g)) {
            authTokens.push(`capability(${m[1]!.trim()})`);
          }
        }
        if (argsText.includes('authorize(')) {
          for (const m of argsText.matchAll(/authorize\(([^)]+)\)/g)) {
            authTokens.push(`roles(${m[1]!.trim()})`);
          }
        }
        if (argsText.includes('requireJobSecret')) authTokens.push('job-secret');
        if (authTokens.length === 0) {
          authTokens.push(argsText.includes('authenticate') ? 'authenticated' : 'public');
        }

        // Collect referenced Zod schemas from validate(X) or X.parse(...)
        const foundSchemaNames = new Set<string>();
        for (const m of argsText.matchAll(/validate\(\s*([A-Za-z0-9_]+)/g)) {
          foundSchemaNames.add(m[1]!);
        }
        for (const m of argsText.matchAll(/([A-Za-z0-9_]+)\.(?:safeParse|parse)\(/g)) {
          foundSchemaNames.add(m[1]!);
        }

        const resolvedSchemas: EndpointSpec['schemas'] = [];
        for (const name of foundSchemaNames) {
          const hit = lookupSchema(name);
          if (hit) {
            resolvedSchemas.push({ name, sourceFile: hit.sourceFile, fields: hit.fields });
          }
        }

        endpoints.push({
          method,
          fullPath,
          auth: authTokens.join(', '),
          schemas: resolvedSchemas
        });
      }
      ts.forEachChild(node, visitRoute);
    }
    visitRoute(sf);
  }

  const lines: string[] = [
    '# AgriBook v2.0 — Generated API & Zod Schema Reference',
    '',
    '> **Auto-generated** from `server/src/index.ts`, `server/src/routes/*.ts`, and `server/src/services/*.ts` Zod definitions via `npm run docs:api`. Do not edit by hand.',
    '',
    `Total mounted endpoints documented: **${endpoints.length}**`,
    '',
    '## Endpoint Index',
    '',
    '| Method | Path | Auth / Capability | Zod Schema(s) |',
    '| --- | --- | --- | --- |'
  ];

  for (const ep of endpoints) {
    const schemaCell =
      ep.schemas.length > 0
        ? ep.schemas.map((s) => `\`${s.name}\``).join(', ')
        : '—';
    lines.push(`| \`${ep.method}\` | \`${ep.fullPath}\` | ${ep.auth} | ${schemaCell} |`);
  }

  lines.push('', '## Zod Schema Specifications', '');

  const seenSchemas = new Set<string>();
  for (const ep of endpoints) {
    for (const schema of ep.schemas) {
      const key = `${schema.sourceFile}:${schema.name}`;
      if (seenSchemas.has(key)) continue;
      seenSchemas.add(key);

      lines.push(`### \`${schema.name}\` (\`${schema.sourceFile}\`)`, '');
      if (schema.fields.length === 0) {
        lines.push('_Empty object schema or dynamic definition._', '');
        continue;
      }
      lines.push('| Field | Type | Required | Constraints / Default |');
      lines.push('| --- | --- | --- | --- |');
      for (const f of schema.fields) {
        lines.push(
          `| \`${f.name}\` | \`${f.type}\` | ${f.required ? 'Yes' : 'No'} | ${f.details || '—'} |`
        );
      }
      lines.push('');
    }
  }

  const outPath = path.join(docsDir, 'api.generated.md');
  fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
  console.log(`Generated ${outPath} with ${endpoints.length} endpoints and ${seenSchemas.size} Zod schemas.`);
}

generate();
