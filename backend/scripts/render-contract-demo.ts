// Gera um PDF de demonstração do contrato v1.2 com DADOS FICTÍCIOS (revisão gráfica).
// Uso: npx tsx scripts/render-contract-demo.ts <arquivo-de-saida.pdf>
// Não acessa banco, S3 nem contratos existentes.
import fs from 'fs';
import {
  TERRITORIAL_MANAGER_CONTRACT_VERSION,
  buildTerritorialManagerContractV12,
  type TerritorialManagerContractInput,
} from '../src/services/contracts/territorial-manager-contract-v1_2';
import { renderTerritorialManagerContractPdf } from '../src/services/contracts/territorial-manager-contract-pdf';

const out = process.argv[2];
if (!out) { console.error('Informe o arquivo de saída.'); process.exit(1); }

const generatedAt = new Date();
const input: TerritorialManagerContractInput = {
  recipientType: 'individual',
  displayName: 'Maria Exemplo da Silva (DEMONSTRAÇÃO)',
  email: 'maria.exemplo@example.com',
  phone: '+5521900000000',
  address: 'Rua Fictícia, 100, Bairro Exemplo, Rio de Janeiro/RJ, CEP 00000-000',
  cpf: '000.000.000-00',
  rg: '00.000.000-0',
  territory: {
    id: '00000000-0000-4000-8000-000000000000',
    name: 'Território de Demonstração',
    cityUf: 'Rio de Janeiro/RJ',
    version: 'sha256:demonstracao',
    neighborhoods: ['Bairro Exemplo A (ativo)', 'Bairro Exemplo B (ativo)', 'Bairro Exemplo C (inativo)'],
    assignmentId: '00000000-0000-4000-8000-000000000001',
    assignmentStatus: 'pending_approval',
  },
  generatedAt: generatedAt.toISOString(),
};

const contract = buildTerritorialManagerContractV12(input);
renderTerritorialManagerContractPdf(contract, input, generatedAt).then(buffer => {
  fs.writeFileSync(out, buffer, { mode: 0o600 });
  console.log(`PDF de demonstração (${TERRITORIAL_MANAGER_CONTRACT_VERSION}) gravado: ${out} (${buffer.length} bytes, ${contract.parts.length} peças)`);
});
