import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { prismaMock, poolQuery } = vi.hoisted(() => ({
  prismaMock: { operator_profiles: { findUnique: vi.fn() } },
  poolQuery: vi.fn(),
}));
vi.mock('../src/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../src/db', () => ({ pool: { query: poolQuery } }));
vi.mock('../src/middlewares/auth', () => ({
  authenticateAdmin: (req: any, _r: any, next: any) => { req.admin = { id: 'sa', role: 'SUPER_ADMIN', email: 'a@x.com' }; next(); },
  requireSuperAdmin: (_r: any, _s: any, next: any) => next(),
}));
vi.mock('../src/utils/audit', () => ({ audit: vi.fn(), auditCtx: () => ({ adminId: 'sa', adminEmail: 'a@x.com', ip: '1' }) }));

import payoutsRouter from '../src/routes/admin-payouts';

const app = express();
app.use(express.json());
app.use('/p', payoutsRouter);

describe('GET /operators/:id/contract-history', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.operator_profiles.findUnique.mockResolvedValue({ id: 'op1', contract_template_url: 'k2', terms_version: 'v1.2', submissions: [{ id: 's1' }] });
  });

  it('lists every generated template with version and hash, flags the current one and lists submissions', async () => {
    poolQuery.mockResolvedValue({ rows: [
      { created_at: '2026-11-16', action: 'generate_contract_template', entity_id: 'op1', new_value: { contract_template_url: 'k1', template_sha256: 'h1', contract_version: 'v1.2' } },
      { created_at: '2026-12-07', action: 'generate_contract_template', entity_id: 'op1', new_value: JSON.stringify({ contract_template_url: 'k2', template_sha256: 'h2', contract_version: 'v1.2' }) },
      { created_at: '2026-12-16', action: 'submit_contract', entity_id: 's1', new_value: { document_hash: 'd1', contract_version: 'v1.2', template_s3_key: 'k2', template_sha256: 'h2' } },
      { created_at: '2026-12-16', action: 'submit_contract_orphan_object', entity_id: 'op1', new_value: { s3_key: 'o1' } },
    ] });
    const res = await request(app).get('/p/operators/op1/contract-history');
    expect(res.status).toBe(200);
    expect(res.body.data.templates.map((t: any) => [t.s3_key, t.template_sha256, t.current])).toEqual([['k1', 'h1', false], ['k2', 'h2', true]]);
    expect(res.body.data.submissions[0]).toMatchObject({ submission_id: 's1', document_hash: 'd1', template_sha256: 'h2' });
    expect(res.body.data.incidents).toHaveLength(1);
    expect(poolQuery.mock.calls[0][0]).toMatch(/^\s*SELECT/);
  });

  it('returns 404 for an unknown operator', async () => {
    prismaMock.operator_profiles.findUnique.mockResolvedValue(null);
    expect((await request(app).get('/p/operators/nope/contract-history')).status).toBe(404);
  });
});
