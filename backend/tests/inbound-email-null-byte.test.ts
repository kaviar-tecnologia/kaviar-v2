import express from 'express';
import request from 'supertest';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const { findUniqueMock, createMock } = vi.hoisted(() => ({
  findUniqueMock: vi.fn(),
  createMock: vi.fn(),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    inbound_email_messages: {
      findUnique: findUniqueMock,
      create: createMock,
    },
  },
}));

vi.mock('../src/services/inbound-email-attachments.service', () => ({
  InboundAttachmentValidationError: class extends Error {},
  inboundEmailAttachmentsService: {
    reserveUpload: vi.fn(),
    finalizeUpload: vi.fn(),
  },
}));

import inboundEmailRoutes from '../src/routes/inbound-email';

const app = express();
app.use(express.json());
app.use('/api/inbound/email', inboundEmailRoutes);

const endpoint = '/api/inbound/email/cloudflare';

const validPayload = {
  from_email: 'cliente@example.com',
  to_email: 'suporte@kaviar.com.br',
  from_name: 'José',
  subject: 'Solicitação',
  text_body: 'Olá, tudo bem?\nObrigado.',
  message_id: '<teste@example.com>',
};

function send(payload: object, secret = 'test-secret') {
  return request(app)
    .post(endpoint)
    .set('X-KAVIAR-INBOUND-EMAIL-SECRET', secret)
    .send(payload);
}

describe('inbound email PostgreSQL null byte', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = 'test-secret';

    findUniqueMock.mockResolvedValue(null);

    createMock.mockImplementation(async ({ data }) => {
      if (JSON.stringify(data).includes('\\u0000')) {
        throw new Error('Simulated PostgreSQL error 22021');
      }

      return { id: 'email-test-001' };
    });
  });

  it('preserva mensagens validas e caracteres Unicode', async () => {
    const res = await send(validPayload);

    expect(res.status).toBe(200);

    expect(createMock.mock.calls[0][0].data).toMatchObject({
      from_name: 'José',
      subject: 'Solicitação',
      text_body: 'Olá, tudo bem?\nObrigado.',
      message_id: '<teste@example.com>',
    });
  });

  it('trata caracteres nulos antes da persistencia', async () => {
    const res = await send({
      ...validPayload,
      subject: 'Solicitação\u0000 recebida',
      text_body: 'Olá\u0000\nObrigado.',
      html_body: '<p>Olá\u0000</p>',
      normalized_body: 'Olá\u0000',
      raw_headers: {
        'x-test': 'valor\u0000',
        'x-invalid\u0000': 'descartar',
        'x-invalid': 'preservar',
      },
      attachments_metadata: [
        {
          filename: 'documento\u0000.pdf',
          contentType: 'application/pdf',
          size: 123,
        },
      ],
    });

    expect(res.status).toBe(200);

    const data = createMock.mock.calls[0][0].data;

    expect(JSON.stringify(data)).not.toContain('\\u0000');

    expect(data.subject).toBe('Solicitação\uFFFD recebida');
    expect(data.text_body).toBe('Olá\uFFFD\nObrigado.');
    expect(data.raw_headers['x-invalid']).toBe('preservar');
    expect(data.raw_headers).not.toHaveProperty('x-invalid\u0000');
  });

  it('rejeita identificador de mensagem com caractere nulo', async () => {
    const res = await send({
      ...validPayload,
      message_id: '<teste\u0000@example.com>',
    });

    expect(res.status).toBe(400);
    expect(findUniqueMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('preserva deduplicacao de mensagens', async () => {
    findUniqueMock.mockResolvedValueOnce({
      id: 'email-existing',
    });

    const res = await send(validPayload);

    expect(res.status).toBe(200);
    expect(res.body.data.duplicated).toBe(true);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('preserva autenticacao do webhook', async () => {
    const res = await send(validPayload, 'invalid-secret');

    expect(res.status).toBe(401);
    expect(createMock).not.toHaveBeenCalled();
  });
});
