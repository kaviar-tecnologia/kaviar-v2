import { z } from 'zod';

export const loginSchema = z.object({
  // A senha nunca é alterada. Só o e-mail é normalizado (espaços nas pontas), pois teclados
  // móveis costumam acrescentar espaço ao autocompletar.
  email: z.string().trim().email('Email inválido'),
  password: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres'),
});

export type LoginRequest = z.infer<typeof loginSchema>;
