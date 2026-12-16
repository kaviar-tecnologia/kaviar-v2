import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { prismaMock, auditMock } = vi.hoisted(() => ({
  prismaMock: {
    operator_profiles: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    territory_manager_assignments: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
  auditMock: vi.fn(),
}));

vi.mock('../src/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../src/middlewares/auth', () => ({
  authenticateAdmin: (req: any, _res: any, next: any) => { req.admin = { id: 'super-admin-id', role: 'SUPER_ADMIN', email: 'admin@example.com' }; next(); },
  requireSuperAdmin: (_req: any, _res: any, next: any) => next(),
}));
vi.mock('../src/utils/audit', () => ({
  audit: auditMock,
  auditCtx: () => ({ adminId: 'super-admin-id', adminEmail: 'admin@example.com', ip: '127.0.0.1' }),
}));

import payoutsRouter from '../src/routes/admin-payouts';
import {
  checkManagerPixPair,
  detectManagerPixKeyType,
  planManagerSelfRegistration,
} from '../src/services/territory/manager-self-registration';

const app = express();
app.use(express.json());
app.use('/api/admin/territorial-payouts', payoutsRouter);
const base = '/api/admin/territorial-payouts/operators/profile-id';
const address = 'Rua Exemplo, 123, Centro, Rio de Janeiro/RJ, CEP 20000-000';
const profile = (over: Record<string, unknown> = {}) => ({
  id: 'profile-id', admin_id: 'manager-id', territory_id: 'territory-id',
  relationship_type: 'territorial_manager', recipient_type: 'individual',
  display_name: 'Gestora Exemplo', full_name: 'Gestora Exemplo', email: 'gestora@example.com', phone: '21999990000',
  document_cpf: '52998224725', document_rg: '123', address,
  pix_key: 'gestora@example.com', pix_key_type: 'cpf',
  document_status: 'pending', contract_status: 'available', is_active: false,
  contract_url: null, contract_signed_at: null, contract_template_url: 'tpl.pdf', terms_version: 'v1.2',
  updated_at: new Date('2026-01-01T00:00:00Z'),
  ...over,
});

describe('Pix key/type pair rules', () => {
  it('detects the likely type without applying it', () => {
    expect(detectManagerPixKeyType('gestora@example.com')).toBe('email');
    expect(detectManagerPixKeyType('52998224725')).toBe('cpf');
    expect(detectManagerPixKeyType('123e4567-e89b-42d3-a456-426614174000')).toBe('random');
    expect(detectManagerPixKeyType('???')).toBeNull();
  });

  it('rejects an e-mail key typed as CPF and names the suggestion in Portuguese', () => {
    const r = checkManagerPixPair('gestora@example.com', 'cpf');
    expect(r).toMatchObject({ ok: false, code: 'PIX_KEY_TYPE_MISMATCH', suggested_type: 'email' });
    expect((r as any).error).toContain('parece ser e-mail');
  });

  it('accepts a matching pair and an empty optional Pix', () => {
    expect(checkManagerPixPair('gestora@example.com', 'email').ok).toBe(true);
    expect(checkManagerPixPair('', '').ok).toBe(true);
    expect(checkManagerPixPair(null, null).ok).toBe(true);
  });

  it('requires a type when a key is present and a key when a type is present', () => {
    expect(checkManagerPixPair('gestora@example.com', '')).toMatchObject({ ok: false, code: 'PIX_KEY_TYPE_REQUIRED', suggested_type: 'email' });
    expect(checkManagerPixPair('', 'cpf')).toMatchObject({ ok: false, code: 'PIX_KEY_INVALID' });
  });

  it('self-registration refuses a mismatched pair and does not correct it', () => {
    const current = { full_name: 'Gestora Exemplo', email: 'g@example.com', phone: '21999990000', document_cpf: '52998224725', address, document_rg: null, pix_key: null, pix_key_type: null };
    const plan = planManagerSelfRegistration({ address, pix_key: 'g@example.com', pix_key_type: 'cpf', confirm_identity: true }, current);
    expect(plan.ok).toBe(false);
    expect((plan as any).error).toContain('parece ser e-mail');
    const ok = planManagerSelfRegistration({ address, pix_key: 'g@example.com', pix_key_type: 'email', confirm_identity: true }, current);
    expect(ok).toMatchObject({ ok: true, changes: { pix_key: 'g@example.com', pix_key_type: 'email' } });
  });
});

describe('PATCH /operators/:id Pix validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.operator_profiles.findUnique.mockResolvedValue(profile());
    prismaMock.operator_profiles.update.mockImplementation(async ({ data }: any) => ({ ...profile(), ...data }));
  });

  it('rejects a mismatched pair with 400, code and suggestion, without writing', async () => {
    const res = await request(app).patch(base).send({ pix_key: 'gestora@example.com', pix_key_type: 'cpf' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'PIX_KEY_TYPE_MISMATCH', suggested_pix_key_type: 'email', missing_fields: ['pix_key'] });
    expect(prismaMock.operator_profiles.update).not.toHaveBeenCalled();
  });

  it('validates the new type against the stored key when only the type is sent', async () => {
    const bad = await request(app).patch(base).send({ pix_key_type: 'cpf' });
    expect(bad.status).toBe(400);
    const good = await request(app).patch(base).send({ pix_key_type: 'email' });
    expect(good.status).toBe(200);
    expect(prismaMock.operator_profiles.update).toHaveBeenCalledWith(expect.objectContaining({ data: { pix_key_type: 'email' } }));
  });

  it('accepts a corrected pair and leaves contract, assignment and activation untouched', async () => {
    const res = await request(app).patch(base).send({ pix_key: 'gestora@example.com', pix_key_type: 'email' });
    expect(res.status).toBe(200);
    const data = prismaMock.operator_profiles.update.mock.calls[0][0].data;
    expect(data).toEqual({ pix_key: 'gestora@example.com', pix_key_type: 'email' });
    expect(data).not.toHaveProperty('contract_status');
    expect(data).not.toHaveProperty('is_active');
  });

  it('does not touch Pix validation for unrelated edits, even if the stored pair is legacy-invalid', async () => {
    const res = await request(app).patch(base).send({ phone: '21988887777' });
    expect(res.status).toBe(200);
  });

  it('still blocks document verification for an invalid stored pair and reports the field', async () => {
    const res = await request(app).patch(base).send({ document_status: 'verified', verification_confirmations: Array(8).fill(true) });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('MANAGER_DOCUMENT_REVIEW_INCOMPLETE');
    expect(res.body.missing_fields).toEqual(['pix_key']);
  });
});

describe('GET /operators/:id/contract-data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.operator_profiles.findUnique.mockResolvedValue({
      ...profile(), contract_status: 'pending', contract_template_url: null,
      admin: { name: 'G', email: 'gestora@example.com', phone: '21999990000' },
      territory: { id: 'territory-id', name: 'Realengo', city_name: 'Rio de Janeiro', uf: 'RJ', updated_at: new Date(), neighborhoods: [] },
    });
    prismaMock.territory_manager_assignments.findMany.mockResolvedValue([
      { id: 'a1', territory_id: 'territory-id', operator_profile_id: 'profile-id', status: 'pending_approval', started_at: new Date(), ended_at: null, updated_at: new Date() },
    ]);
  });

  it('lets the contract be generated yet still reports Pix and edit availability', async () => {
    const res = await request(app).get(`${base}/contract-data`);
    expect(res.status).toBe(200);
    expect(res.body.data.canGenerateContract).toBe(true);
    expect(res.body.data.canEditRegistration).toBe(true);
    expect(res.body.data.verificationMissingFields).toEqual(['pix_key']);
    expect(res.body.data.availableFields).toMatchObject({ pixKeyType: 'cpf', pixKeyValid: false, pixKeySuggestedType: 'email' });
    expect(res.body.data.warnings.pixInvalidNote).toContain('parece ser e-mail');
  });
});
