import { COMPANY } from '../../config/company';
import {
  INSTITUTIONAL_THEME,
  contentWidth,
  createInstitutionalDocument,
  drawBullet,
  drawClauseHeading,
  drawDocumentTitle,
  drawFooter,
  drawHeader,
  drawInfoPanel,
  drawParagraph,
  drawSignatureBlock,
} from './institutional-pdf-style';
import {
  TERRITORIAL_MANAGER_CONTRACT_VERSION,
  type TerritorialManagerContractDocument,
  type TerritorialManagerContractInput,
} from './territorial-manager-contract-v1_2';

const T = INSTITUTIONAL_THEME;

// Renderiza o contrato v1.2 e seus anexos no padrão visual institucional.
// Somente apresentação: o conteúdo vem integralmente de buildTerritorialManagerContractV12().
export function renderTerritorialManagerContractPdf(
  contract: TerritorialManagerContractDocument,
  input: TerritorialManagerContractInput,
  generatedAt: Date,
): Promise<Buffer> {
  const doc = createInstitutionalDocument({
    title: `Contrato Territorial ${TERRITORIAL_MANAGER_CONTRACT_VERSION}`,
    subject: `Gestor Territorial — ${input.territory.name}`,
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>(resolve => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = T.page.left;
  const width = contentWidth(doc);

  contract.parts.forEach((part, index) => {
    if (index > 0) doc.addPage();
    doc.y = T.page.top;
    drawDocumentTitle(doc, part.title, part.subtitle);
    drawInfoPanel(doc, part.metadata || []);
    for (const section of part.sections) {
      drawClauseHeading(doc, section.title, section.paragraphs?.[0] || section.bullets?.[0]);
      for (const paragraph of section.paragraphs || []) drawParagraph(doc, paragraph);
      for (const bullet of section.bullets || []) drawBullet(doc, bullet);
    }
  });

  // Página de assinaturas (sempre em página própria).
  doc.addPage();
  doc.y = T.page.top;
  drawDocumentTitle(doc, 'ASSINATURAS', `Versão contratual: ${TERRITORIAL_MANAGER_CONTRACT_VERSION}`);
  doc.font(T.font.body).fontSize(T.size.body).fillColor(T.color.text)
    .text(`Data de geração da minuta: ${generatedAt.toLocaleDateString('pt-BR')}`, left, doc.y, { width, align: 'left' })
    .text('A data acima não constitui Ativação Financeira.', left, doc.y, { width, align: 'left' });
  doc.moveDown(1.6);
  doc.text('Local e data da assinatura: ______________________________________________', left, doc.y, { width, align: 'left' });

  const gap = 36;
  const colWidth = (width - gap) / 2;
  const signerName = input.recipientType === 'individual'
    ? input.displayName
    : (input.legalRepresentativeName || input.displayName);
  let y = doc.y + 24;
  const leftBottom = drawSignatureBlock(doc, left, y, colWidth, { name: 'KAVIAR TECNOLOGIA E SERVIÇOS DIGITAIS LTDA', role: 'Contratante' });
  const rightBottom = drawSignatureBlock(doc, left + colWidth + gap, y, colWidth, { name: signerName, role: 'Gestor(a) Territorial / Representante' });
  y = Math.max(leftBottom, rightBottom) + 40;

  doc.moveTo(left, y).lineTo(left + 64, y).lineWidth(1.6).strokeColor(T.color.gold).stroke();
  doc.font(T.font.bold).fontSize(T.size.heading).fillColor(T.color.text)
    .text('TESTEMUNHAS — quando utilizadas para reforço probatório', left, y + 10, { width, characterSpacing: 0.3 });
  y = doc.y + 8;
  [1, 2].forEach((n, i) => {
    const x = left + i * (colWidth + gap);
    doc.moveTo(x, y + 44).lineTo(x + colWidth, y + 44).lineWidth(0.6).strokeColor(T.color.text).stroke();
    doc.font(T.font.body).fontSize(9).fillColor(T.color.muted).text(`Testemunha ${n}`, x, y + 48, { width: colWidth, align: 'center' });
    doc.fillColor(T.color.text).text('Nome: ____________________________________', x, y + 68, { width: colWidth });
    doc.text('CPF: _____________________________________', x, y + 86, { width: colWidth });
  });

  // Cabeçalho e rodapé em todas as páginas, com paginação "X de Y".
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    drawHeader(doc, `Contrato de Parceria Operacional Territorial · ${TERRITORIAL_MANAGER_CONTRACT_VERSION}`);
    drawFooter(
      doc,
      [
        `KAVIAR — Contrato Territorial ${TERRITORIAL_MANAGER_CONTRACT_VERSION} · ${input.territory.name}`,
        `${COMPANY.email} · ${COMPANY.website}`,
      ],
      i + 1,
      range.count,
    );
  }

  doc.end();
  return done;
}
