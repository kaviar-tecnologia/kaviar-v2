import { describe, expect, it } from 'vitest';
import { buildApiErrorMessage, describeMissingFields, initialPixKeyType, missingFieldLabel } from '../utils/managerRegistrationFields';
import { isAcceptablePdfFile } from '../utils/pdfUpload';

describe('manager registration field helpers', () => {
  it('translates backend missing_fields into Portuguese', () => {
    expect(describeMissingFields(['pix_key', 'cpf', 'verification_confirmations'])).toEqual([
      'Chave Pix (chave e tipo precisam corresponder)', 'CPF válido', 'As 8 confirmações da conferência documental',
    ]);
    expect(missingFieldLabel('campo_desconhecido')).toBe('campo_desconhecido');
  });

  it('builds a verification error message with pending fields and the suggested Pix type', () => {
    const msg = buildApiErrorMessage({
      error: 'Verificação bloqueada: cadastro ou conferência documental incompletos.',
      missing_fields: ['pix_key'], suggested_pix_key_type: 'email',
    }, 'Erro');
    expect(msg).toContain('Verificação bloqueada');
    expect(msg).toContain('Pendências: Chave Pix');
    expect(msg).toContain('Tipo sugerido para a chave informada: E-mail.');
  });

  it('falls back when the API sends no message', () => {
    expect(buildApiErrorMessage({}, 'Erro ao salvar.')).toBe('Erro ao salvar.');
  });

  it('preserves the registered Pix type instead of forcing CPF', () => {
    expect(initialPixKeyType({ pixKeyType: 'email' })).toBe('email');
    expect(initialPixKeyType({ pixKeyType: 'cpf', pixKeySuggestedType: 'email' })).toBe('cpf');
    expect(initialPixKeyType({ pixKeyType: null, pixKeySuggestedType: 'email' })).toBe('email');
    expect(initialPixKeyType({})).toBe('');
  });
});

describe('mobile PDF acceptance', () => {
  it('accepts PDFs whose type is empty or generic when the extension is .pdf', () => {
    expect(isAcceptablePdfFile({ type: 'application/pdf', name: 'a.pdf' })).toBe(true);
    expect(isAcceptablePdfFile({ type: '', name: 'Contrato.PDF' })).toBe(true);
    expect(isAcceptablePdfFile({ type: 'application/octet-stream', name: 'contrato.pdf' })).toBe(true);
  });
  it('rejects other files', () => {
    expect(isAcceptablePdfFile({ type: 'image/jpeg', name: 'a.pdf' })).toBe(false);
    expect(isAcceptablePdfFile({ type: '', name: 'foto.jpg' })).toBe(false);
    expect(isAcceptablePdfFile(null)).toBe(false);
  });
});
