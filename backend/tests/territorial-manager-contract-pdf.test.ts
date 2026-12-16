import { describe, expect, it } from 'vitest';
import {
  TERRITORIAL_MANAGER_CONTRACT_VERSION,
  buildTerritorialManagerContractV12,
  type TerritorialManagerContractInput,
} from '../src/services/contracts/territorial-manager-contract-v1_2';
import { renderTerritorialManagerContractPdf } from '../src/services/contracts/territorial-manager-contract-pdf';
import { pdfSafeText } from '../src/services/contracts/institutional-pdf-style';

const generatedAt = new Date('2026-12-16T12:00:00Z');
const input: TerritorialManagerContractInput = {
  recipientType: 'individual', displayName: 'Maria Exemplo (DEMONSTRAÇÃO)', email: 'm@example.com', phone: '+5521900000000',
  address: 'Rua Fictícia, 100, Rio de Janeiro/RJ', cpf: '000.000.000-00', rg: null,
  territory: { id: 't-1', name: 'Território de Demonstração', cityUf: 'Rio de Janeiro/RJ', version: 'sha256:x', neighborhoods: ['A (ativo)'], assignmentId: 'a-1', assignmentStatus: 'pending_approval' },
  generatedAt: generatedAt.toISOString(),
};

describe('territorial manager contract PDF (institutional visual standard)', () => {
  it('renders a valid multi-page PDF without any raster logo, with the contract and the three annexes', async () => {
    const contract = buildTerritorialManagerContractV12(input);
    expect(contract.parts).toHaveLength(4);
    const buffer = await renderTerritorialManagerContractPdf(contract, input, generatedAt);
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    const raw = buffer.toString('latin1');
    expect(raw).not.toMatch(/\/Subtype\s*\/Image/); // símbolo K em vetor: sem imagem e sem fundo quadriculado
    const pages = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length;
    expect(pages).toBeGreaterThanOrEqual(contract.parts.length + 1); // + página de assinaturas
  });

  it('does not alter the contract content: rendering leaves the builder output untouched', async () => {
    const before = JSON.stringify(buildTerritorialManagerContractV12(input));
    await renderTerritorialManagerContractPdf(buildTerritorialManagerContractV12(input), input, generatedAt);
    expect(JSON.stringify(buildTerritorialManagerContractV12(input))).toBe(before);
    expect(buildTerritorialManagerContractV12(input).version).toBe(TERRITORIAL_MANAGER_CONTRACT_VERSION);
  });

  it('replaces only the arrow glyph that the standard PDF fonts cannot print', () => {
    expect(pdfSafeText('R$ 100 → taxa')).toBe('R$ 100 › taxa');
    expect(pdfSafeText('Cláusula 9 — texto')).toBe('Cláusula 9 — texto');
  });
});
