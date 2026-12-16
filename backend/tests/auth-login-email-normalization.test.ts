import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  process.env.ADMIN_JWT_SECRET = 'login-test-secret';
  return { prisma: { admins: { findUnique: vi.fn(), findMany: vi.fn() } }, compare: vi.fn() };
});
vi.mock('../src/lib/prisma', () => ({ prisma: mocks.prisma }));
vi.mock('bcrypt', () => ({ compare: mocks.compare }));

import { AuthService } from '../src/modules/auth/service';
import { loginSchema } from '../src/modules/auth/schemas';

const admin = (email: string) => ({ id: 'a1', email, name: 'Gestor Exemplo', role: 'TERRITORIAL_MANAGER', is_active: true, password: 'hash', must_change_password: false });
const service = new AuthService();

describe('admin login e-mail normalization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.compare.mockResolvedValue(true);
    mocks.prisma.admins.findUnique.mockResolvedValue(null);
    mocks.prisma.admins.findMany.mockResolvedValue([]);
  });

  it('schema trims the e-mail but leaves the password exactly as typed', () => {
    const parsed = loginSchema.parse({ email: '  Gestor@Example.com ', password: ' senha com espaço ' });
    expect(parsed.email).toBe('Gestor@Example.com');
    expect(parsed.password).toBe(' senha com espaço ');
  });

  it('finds the account when the keyboard capitalized the first letter', async () => {
    mocks.prisma.admins.findMany.mockResolvedValue([admin('gestor@example.com')]);
    const result = await service.login('Gestor@example.com', 'segredo');
    expect(result.user.email).toBe('gestor@example.com');
    expect(mocks.prisma.admins.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { email: { equals: 'Gestor@example.com', mode: 'insensitive' } }, take: 2,
    }));
  });

  it('trims surrounding whitespace before lookup and passes the password untouched to bcrypt', async () => {
    mocks.prisma.admins.findUnique.mockResolvedValue(admin('gestor@example.com'));
    await service.login('  gestor@example.com  ', ' pw ');
    expect(mocks.prisma.admins.findUnique).toHaveBeenCalledWith({ where: { email: 'gestor@example.com' } });
    expect(mocks.compare).toHaveBeenCalledWith(' pw ', 'hash');
  });

  it('prefers an exact match and does not run the insensitive search', async () => {
    mocks.prisma.admins.findUnique.mockResolvedValue(admin('Legacy@Example.com'));
    await service.login('Legacy@Example.com', 'x');
    expect(mocks.prisma.admins.findMany).not.toHaveBeenCalled();
  });

  it('refuses when the insensitive search is ambiguous, without checking the password', async () => {
    mocks.prisma.admins.findMany.mockResolvedValue([admin('a@example.com'), admin('A@example.com')]);
    await expect(service.login('a@EXAMPLE.com', 'x')).rejects.toThrow('Credenciais inválidas');
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it('keeps a generic error for unknown e-mail, inactive account and wrong password', async () => {
    await expect(service.login('nobody@example.com', 'x')).rejects.toThrow('Credenciais inválidas');
    mocks.prisma.admins.findUnique.mockResolvedValue({ ...admin('i@example.com'), is_active: false });
    await expect(service.login('i@example.com', 'x')).rejects.toThrow('Credenciais inválidas');
    mocks.prisma.admins.findUnique.mockResolvedValue(admin('w@example.com'));
    mocks.compare.mockResolvedValue(false);
    await expect(service.login('w@example.com', 'bad')).rejects.toThrow('Credenciais inválidas');
  });
});
