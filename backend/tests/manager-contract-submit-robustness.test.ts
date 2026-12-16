import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  prisma: {
    operator_profiles: { findUnique: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn() },
    contract_submissions: { updateMany: vi.fn(), create: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  send: vi.fn(),
  audit: vi.fn(),
}));

vi.mock('../src/lib/prisma', () => ({ prisma: mocks.prisma }));
vi.mock('../src/middlewares/auth', () => ({
  authenticateAdmin: (req: any, _res: any, next: any) => { req.admin = { id: 'manager-admin', email: 'g@example.com', role: 'TERRITORIAL_MANAGER' }; next(); },
}));
vi.mock('../src/utils/audit', () => ({ audit: mocks.audit, auditCtx: () => ({ adminId: 'x', adminEmail: 'x', ip: '1' }) }));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class { send = mocks.send; },
  PutObjectCommand: class { constructor(public input: any) {} },
  DeleteObjectCommand: class { constructor(public input: any) {} },
  HeadObjectCommand: class { constructor(public input: any) {} },
}));

import router from '../src/routes/admin-my-operator-profile';

const app = express();
app.use(express.json());
app.use('/m', router);
const pdf = Buffer.from('%PDF-1.4\nsynthetic signed document');
const profile = () => ({
  id: '00000000-0000-4000-8000-000000000001', admin_id: 'manager-admin', relationship_type: 'territorial_manager', recipient_type: 'individual',
  display_name: 'Gestora', full_name: 'Gestora Exemplo', document_cpf: '52998224725', email: 'g@example.com',
  contract_status: 'available', terms_version: 'v1.2', contract_template_url: 'manager-contract-templates/00000000-0000-4000-8000-000000000001/v1.2/11111111-1111-4111-8111-111111111111.pdf',
  contract_url: null, contract_signed_at: null, updated_at: new Date('2026-01-01T00:00:00Z'),
});
const sent = (cls: string) => mocks.send.mock.calls.filter(c => c[0]?.constructor?.name === cls);
const actions = () => mocks.audit.mock.calls.map(c => c[0].action);

describe('manager submit-contract robustness', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.operator_profiles.findUnique.mockResolvedValue(profile());
    mocks.send.mockImplementation(async (cmd: any) => (cmd.constructor.name === 'HeadObjectCommand' ? { Metadata: { sha256: 'abc123' } } : {}));
    mocks.prisma.$transaction.mockImplementation(async (fn: any) => fn({
      operator_profiles: { updateMany: mocks.prisma.operator_profiles.updateMany },
      contract_submissions: mocks.prisma.contract_submissions,
    }));
    mocks.prisma.operator_profiles.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.contract_submissions.updateMany.mockResolvedValue({ count: 0 });
    mocks.prisma.contract_submissions.create.mockResolvedValue({ id: 'sub-1' });
    mocks.prisma.contract_submissions.findFirst.mockResolvedValue(null);
    mocks.prisma.operator_profiles.findFirst.mockResolvedValue(null);
  });

  it('accepts a PDF that a mobile browser labels application/octet-stream when the name ends in .pdf', async () => {
    const res = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'contrato.pdf', contentType: 'application/octet-stream' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(sent('PutObjectCommand')[0][0].input.ContentType).toBe('application/pdf');
  });

  it('still rejects a non-PDF name with a generic mime type, and a fake PDF by content', async () => {
    const wrongName = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'foto.jpg', contentType: 'application/octet-stream' });
    expect(wrongName.status).toBe(400);
    expect(wrongName.body.code).toBe('INVALID_FILE_TYPE');
    const fake = await request(app).post('/m/submit-contract').attach('file', Buffer.from('not a pdf'), { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(fake.status).toBe(400);
    expect(fake.body.code).toBe('INVALID_PDF_CONTENT');
    expect(sent('PutObjectCommand')).toHaveLength(0);
  });

  it('reports an oversized file as 413 FILE_TOO_LARGE in Portuguese', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024 + 10)]);
    const res = await request(app).post('/m/submit-contract').attach('file', big, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({ code: 'FILE_TOO_LARGE', stage: 'upload_parse' });
    expect(res.body.error).toContain('10 MB');
  });

  it('identifies an S3 failure, registers nothing and tries to discard the key', async () => {
    mocks.send.mockImplementation(async (cmd: any) => {
      if (cmd.constructor.name === 'PutObjectCommand') throw Object.assign(new Error('boom'), { name: 'AccessDenied' });
      return {};
    });
    const res = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ code: 'S3_UPLOAD_FAILED', stage: 's3_upload' });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
    expect(sent('DeleteObjectCommand')).toHaveLength(1);
    expect(actions()).toContain('submit_contract_failed');
  });

  it('removes the uploaded PDF when the database transaction throws', async () => {
    mocks.prisma.$transaction.mockRejectedValue(Object.assign(new Error('db down'), { code: 'P1001' }));
    const res = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ code: 'SUBMISSION_PERSIST_FAILED', stage: 'db_transaction' });
    const put = sent('PutObjectCommand')[0][0].input.Key;
    expect(sent('DeleteObjectCommand')[0][0].input.Key).toBe(put);
    expect(actions()).not.toContain('submit_contract_orphan_object');
  });

  it('removes the uploaded PDF when the profile changed during upload', async () => {
    mocks.prisma.operator_profiles.updateMany.mockResolvedValue({ count: 0 });
    const res = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PROFILE_CHANGED_DURING_UPLOAD');
    expect(sent('DeleteObjectCommand')).toHaveLength(1);
    expect(mocks.prisma.contract_submissions.create).not.toHaveBeenCalled();
  });

  it('leaves an auditable recovery record with key and hash when cleanup itself fails', async () => {
    mocks.prisma.$transaction.mockRejectedValue(new Error('db down'));
    mocks.send.mockImplementation(async (cmd: any) => {
      if (cmd.constructor.name === 'DeleteObjectCommand') throw Object.assign(new Error('denied'), { name: 'AccessDenied' });
      return {};
    });
    const res = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(500);
    const orphan = mocks.audit.mock.calls.map(c => c[0]).find(a => a.action === 'submit_contract_orphan_object');
    expect(orphan.newValue.s3_key).toMatch(/^contract-submissions\/00000000-0000-4000-8000-000000000001\/.+\.pdf$/);
    expect(orphan.newValue.document_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(orphan.newValue.cleanup_error).toBe('AccessDenied');
  });

  it('records which template (key and sha256) the signed PDF refers to', async () => {
    const res = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(200);
    const submit = mocks.audit.mock.calls.map(c => c[0]).find(a => a.action === 'submit_contract');
    expect(submit.newValue).toMatchObject({
      contract_version: 'v1.2',
      template_s3_key: 'manager-contract-templates/00000000-0000-4000-8000-000000000001/v1.2/11111111-1111-4111-8111-111111111111.pdf',
      template_sha256: 'abc123',
    });
    expect(sent('DeleteObjectCommand')).toHaveLength(0);
  });

  it('never deletes a key that a submission or contract record already references', async () => {
    mocks.prisma.$transaction.mockRejectedValue(new Error('connection lost after commit'));
    mocks.prisma.contract_submissions.findFirst.mockResolvedValue({ id: 'sub-committed' });
    const res = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(500);
    expect(sent('DeleteObjectCommand')).toHaveLength(0);
    const orphan = mocks.audit.mock.calls.map(c => c[0]).find(a => a.action === 'submit_contract_orphan_object');
    expect(orphan.newValue.cleanup_error).toBe('KEY_REFERENCED_BY_RECORD');
  });

  it('treats a failed reference lookup as referenced and does not delete', async () => {
    mocks.prisma.$transaction.mockRejectedValue(new Error('db down'));
    mocks.prisma.contract_submissions.findFirst.mockRejectedValue(new Error('db down'));
    await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(sent('DeleteObjectCommand')).toHaveLength(0);
  });

  it('keeps refusing a second submission and does not touch S3', async () => {
    mocks.prisma.operator_profiles.findUnique.mockResolvedValue({ ...profile(), contract_status: 'submitted' });
    const res = await request(app).post('/m/submit-contract').attach('file', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CONTRACT_STATE_NOT_ALLOWED');
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
