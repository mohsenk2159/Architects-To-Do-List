const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const SwaggerParser = require('@apidevtools/swagger-parser');

async function main() {
  const root = path.resolve(__dirname, '..');
  const file = path.join(root, 'api/openapi.json');
  const bytes = fs.readFileSync(file);
  const spec = JSON.parse(bytes);
  await SwaggerParser.validate(structuredClone(spec), { resolve: { external: false } });
  const ops = [], ids = new Set(), covered = new Set();
  let refs = 0;
  function walk(value) {
    if (!value || typeof value !== 'object') return;
    if (value.$ref) {
      assert(value.$ref.startsWith('#/'), 'No unresolved external reference');
      let current = spec;
      for (const key of value.$ref.slice(2).split('/')) current = current?.[key.replace(/~1/g, '/').replace(/~0/g, '~')];
      assert(current, `Missing ref ${value.$ref}`); refs++;
    }
    for (const child of Object.values(value)) walk(child);
  }
  walk(spec);
  for (const [route, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (!['get','post','put','patch','delete'].includes(method)) continue;
      assert(op.operationId && !ids.has(op.operationId), `Duplicate operationId ${op.operationId}`);
      ids.add(op.operationId);
      assert(op['x-policy'], `Missing policy ${op.operationId}`);
      assert(op['x-requirements']?.length, `Missing FR ${op.operationId}`);
      for (const fr of op['x-requirements']) covered.add(fr);
      const params = [...(item.parameters || []), ...(op.parameters || [])].map(p => p.$ref ? spec.components.parameters[p.$ref.split('/').pop()] : p);
      for (const match of route.matchAll(/\{([^}]+)\}/g)) assert(params.some(p => p.in === 'path' && p.name === match[1] && p.required), `Path param ${route}`);
      if (method !== 'get') {
        assert(params.some(p => p.in === 'header' && p.name.toLowerCase() === 'idempotency-key' && p.required), `Idempotency missing ${op.operationId}`);
        const csrfScheme = spec.components.securitySchemes.CsrfToken;
        const securedCsrf = op.security?.length && op.security.every(requirements => Object.hasOwn(requirements, 'CsrfToken'));
        assert((securedCsrf && csrfScheme?.in === 'header' && csrfScheme.name.toLowerCase() === 'x-csrf-token') || params.some(p => p.in === 'header' && p.name.toLowerCase() === 'x-csrf-token' && p.required), `CSRF missing ${op.operationId}`);
      }
      ops.push({ method: method.toUpperCase(), route, operationId: op.operationId });
    }
  }
  const traceFile = path.join(root, 'docs/07-traceability.json');
  if (fs.existsSync(traceFile)) {
    const trace = JSON.parse(fs.readFileSync(traceFile));
    const rows = Array.isArray(trace) ? trace : (trace.requirements || trace.rows || []);
    assert.equal(rows.length, 30, 'All FRs traced');
    const prisma = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
    const models = new Set([...prisma.matchAll(/^model (\w+)/gm)].map(m => m[1]));
    for (const row of rows) {
      for (const id of row.operationIds || row.apiOperations || []) assert(ids.has(typeof id === 'string' ? id : id.operationId), `Trace unknown operation ${id}`);
      for (const model of row.models || row.prismaModels || []) assert(models.has(model), `Trace unknown model ${model}`);
    }
  }
  const result = { status: 'passed', checkedAt: new Date().toISOString(), validator: '@apidevtools/swagger-parser@13.1.0', openapi: spec.openapi, paths: Object.keys(spec.paths).length, operations: ops.length, schemas: Object.keys(spec.components.schemas).length, resolvedLocalRefs: refs, mutations: ops.filter(o => o.method !== 'GET').length, requirementTags: [...covered].sort(), sha256: crypto.createHash('sha256').update(bytes).digest('hex'), limitations: ['Static contract validation; no HTTP backend or authorization runtime has been implemented or tested.'] };
  fs.mkdirSync(path.join(root, 'verification'), { recursive: true });
  fs.writeFileSync(path.join(root, 'verification/api.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
