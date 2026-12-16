import { prisma } from '../../lib/prisma';
import * as bcrypt from 'bcrypt';
import * as jwt from 'jsonwebtoken';

export class AuthService {
  // Localiza o administrador por e-mail sem diferenciar maiúsculas e sem espaços nas pontas.
  // Correspondência exata tem prioridade (preserva contas legadas com caixa mista).
  // Se a comparação insensível encontrar mais de uma conta, recusa: nunca escolhe uma ao acaso.
  private async findAdminByEmail(rawEmail: string) {
    const email = (rawEmail || '').trim();
    if (!email) return null;

    const exact = await prisma.admins.findUnique({ where: { email } });
    if (exact) return exact;

    const matches = await prisma.admins.findMany({
      where: { email: { equals: email, mode: 'insensitive' } },
      take: 2,
    });
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      console.warn('[ADMIN_LOGIN] ambiguous e-mail (case-insensitive) — login refused');
    }
    return null;
  }

  async login(email: string, password: string) {
    const admin = await this.findAdminByEmail(email);

    if (!admin || !admin.is_active) {
      throw new Error('Credenciais inválidas');
    }

    // Verify password
    const isValid = await bcrypt.compare(password, admin.password);
    if (!isValid) {
      throw new Error('Credenciais inválidas');
    }

    // Generate token with role
    const token = jwt.sign(
      { 
        userId: admin.id, 
        userType: 'ADMIN',
        email: admin.email,
        role: admin.role,
      },
      (process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET)!,
      { expiresIn: '24h' }
    );

    return {
      token,
      user: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
      },
      mustChangePassword: admin.must_change_password || false,
    };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const admin = await prisma.admins.findUnique({
      where: { id: userId },
    });

    if (!admin) {
      throw new Error('Usuário não encontrado');
    }

    // Verify current password
    const isValid = await bcrypt.compare(currentPassword, admin.password);
    if (!isValid) {
      throw new Error('Senha atual incorreta');
    }

    // Validate new password
    if (newPassword.length < 8) {
      throw new Error('Nova senha deve ter pelo menos 8 caracteres');
    }

    // Hash new password
    const newHash = await bcrypt.hash(newPassword, 10);

    // Update password
    await prisma.admins.update({
      where: { id: userId },
      data: {
        password: newHash,
        must_change_password: false,
        password_changed_at: new Date(),
        updated_at: new Date(),
      },
    });

    return { success: true };
  }
}
