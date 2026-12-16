// Padrão visual institucional KAVIAR para PDFs (contratos, anexos, ofícios e demais documentos).
// Fundo branco, texto preto, dourado discreto apenas em filetes e no símbolo K.
// O símbolo é desenhado em vetor (sem imagem, sem fundo, transparência real).
// Referência do símbolo: assets/icon-driver.png (K serifado dourado).
// Documentação do padrão: docs/territorial/gestor-territorial-cadastro-contrato-20261216.md, seção "Padrão visual".

export const INSTITUTIONAL_THEME = {
  page: { size: 'A4' as const, left: 64, right: 64, top: 104, bottom: 80 },
  color: { text: '#111111', muted: '#555555', rule: '#CFCFCF', gold: '#B8942E', goldFill: '#D4AF37', goldStroke: '#9A7B1F', panel: '#FAF8F1' },
  font: { body: 'Times-Roman', bold: 'Times-Bold', italic: 'Times-Italic', label: 'Helvetica', labelBold: 'Helvetica-Bold' },
  size: { title: 15, subtitle: 9.5, heading: 10.5, body: 10, small: 8.5, header: 7.5, footer: 7.5 },
} as const;

const T = INSTITUTIONAL_THEME;

// Contorno do K em coordenadas de 1024 px (mesmas de assets/icon-driver.png), da esquerda para a direita.
const K_POINTS: Array<[number, number]> = [
  [262, 297], [495, 297], [495, 334], [437, 334], [437, 500], [630, 334], [580, 334], [580, 297],
  [749, 297], [749, 334], [688, 334], [527, 474], [747, 713], [792, 713], [792, 751], [638, 751],
  [437, 530], [437, 713], [495, 713], [495, 751], [262, 751], [262, 713], [320, 713], [320, 334], [262, 334],
];
const K_BOX = { x: 262, y: 297, w: 792 - 262, h: 751 - 297 };

// As fontes padrão do PDF (WinAnsi) não têm a seta "→". Substituição somente na apresentação.
export function pdfSafeText(text: string): string {
  return text.replace(/\u2192/g, '\u203A');
}

export function contentWidth(doc: any): number {
  return doc.page.width - T.page.left - T.page.right;
}

export function createInstitutionalDocument(info: { title: string; subject?: string; author?: string }): any {
  const PDFDocument = require('pdfkit');
  return new PDFDocument({
    size: T.page.size,
    margins: { top: T.page.top, bottom: T.page.bottom, left: T.page.left, right: T.page.right },
    bufferPages: true,
    info: { Title: info.title, Subject: info.subject, Author: info.author || 'KAVIAR', Creator: 'KAVIAR' },
  });
}

// Símbolo K em vetor. `height` em pontos.
export function drawKMark(doc: any, x: number, y: number, height: number): number {
  const scale = height / K_BOX.h;
  const width = K_BOX.w * scale;
  doc.save();
  doc.translate(x, y).scale(scale).translate(-K_BOX.x, -K_BOX.y);
  doc.moveTo(K_POINTS[0][0], K_POINTS[0][1]);
  for (const [px, py] of K_POINTS.slice(1)) doc.lineTo(px, py);
  doc.closePath().lineWidth(6).fillAndStroke(T.color.goldFill, T.color.goldStroke);
  doc.restore();
  return width;
}

// Cabeçalho: símbolo K + "KAVIAR" à esquerda, identificação do documento à direita, filete dourado.
export function drawHeader(doc: any, rightLabel: string): void {
  const left = T.page.left;
  const width = contentWidth(doc);
  const markHeight = 24;
  const top = 34;
  const markWidth = drawKMark(doc, left, top, markHeight);
  doc.font(T.font.bold).fontSize(15).fillColor(T.color.text)
    .text('KAVIAR', left + markWidth + 8, top + 4, { characterSpacing: 3.2, lineBreak: false });
  doc.font(T.font.label).fontSize(T.size.header).fillColor(T.color.muted)
    .text(rightLabel, left + width * 0.45, top + 9, { width: width * 0.55, align: 'right', lineBreak: false });
  doc.moveTo(left, 70).lineTo(left + width, 70).lineWidth(0.8).strokeColor(T.color.gold).stroke();
}

// Rodapé: identificação do documento, contato e "Página X de Y". Escrito na margem inferior.
export function drawFooter(doc: any, leftLines: string[], pageNumber: number, pageCount: number): void {
  const left = T.page.left;
  const width = contentWidth(doc);
  const y = doc.page.height - 56;
  const savedBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0; // evita que o rodapé crie uma página nova
  doc.moveTo(left, y - 8).lineTo(left + width, y - 8).lineWidth(0.4).strokeColor(T.color.rule).stroke();
  doc.font(T.font.label).fontSize(T.size.footer).fillColor(T.color.muted);
  leftLines.forEach((line, index) => {
    doc.text(line, left, y + index * 10, { width: width * 0.75, align: 'left', lineBreak: false });
  });
  doc.text(`Página ${pageNumber} de ${pageCount}`, left + width * 0.75, y, { width: width * 0.25, align: 'right', lineBreak: false });
  doc.page.margins.bottom = savedBottom;
  doc.fillColor(T.color.text);
}

export function remainingSpace(doc: any): number {
  return doc.page.height - doc.page.margins.bottom - doc.y;
}

export function ensureSpace(doc: any, needed: number): void {
  if (remainingSpace(doc) < needed) doc.addPage();
}

// Título de peça (contrato ou anexo) com subtítulo e filete dourado curto.
export function drawDocumentTitle(doc: any, title: string, subtitle?: string): void {
  title = pdfSafeText(title);
  subtitle = subtitle ? pdfSafeText(subtitle) : subtitle;
  const left = T.page.left;
  const width = contentWidth(doc);
  doc.font(T.font.bold).fontSize(T.size.title).fillColor(T.color.text)
    .text(title, left, doc.y, { width, align: 'left', lineGap: 2 });
  if (subtitle) {
    doc.moveDown(0.3);
    doc.font(T.font.italic).fontSize(T.size.subtitle).fillColor(T.color.muted)
      .text(subtitle, left, doc.y, { width, align: 'left' });
  }
  doc.moveDown(0.6);
  const y = doc.y;
  doc.moveTo(left, y).lineTo(left + 64, y).lineWidth(1.6).strokeColor(T.color.gold).stroke();
  doc.fillColor(T.color.text);
  doc.y = y + 14;
}

// Bloco de identificação (partes, território etc.) em painel claro com barra dourada.
export function drawInfoPanel(doc: any, lines: string[]): void {
  if (!lines.length) return;
  lines = lines.map(pdfSafeText);
  const left = T.page.left;
  const width = contentWidth(doc);
  const pad = 10;
  const innerWidth = width - pad * 2 - 4;
  doc.font(T.font.body).fontSize(T.size.small + 0.7);
  const heights = lines.map(line => doc.heightOfString(line, { width: innerWidth, lineGap: 1.4 }));
  const total = heights.reduce((a, b) => a + b, 0) + (lines.length - 1) * 3 + pad * 2;
  ensureSpace(doc, Math.min(total, 220));
  const top = doc.y;
  doc.rect(left, top, width, total).fill(T.color.panel);
  doc.rect(left, top, 2.2, total).fill(T.color.gold);
  let y = top + pad;
  lines.forEach((line, index) => {
    doc.fillColor(T.color.text).font(T.font.body).fontSize(T.size.small + 0.7)
      .text(line, left + pad + 4, y, { width: innerWidth, lineGap: 1.4 });
    y += heights[index] + 3;
  });
  doc.y = top + total + 14;
}

export function drawClauseHeading(doc: any, title: string, firstParagraph?: string): void {
  title = pdfSafeText(title);
  firstParagraph = firstParagraph ? pdfSafeText(firstParagraph) : firstParagraph;
  const left = T.page.left;
  const width = contentWidth(doc);
  doc.font(T.font.bold).fontSize(T.size.heading);
  const headingHeight = doc.heightOfString(title, { width, characterSpacing: 0.3 });
  doc.font(T.font.body).fontSize(T.size.body);
  const nextHeight = firstParagraph ? Math.min(doc.heightOfString(firstParagraph, { width, lineGap: 2.2 }), 3 * (T.size.body + 2.2)) : 0;
  ensureSpace(doc, headingHeight + nextHeight + 14);
  doc.moveDown(0.5);
  doc.font(T.font.bold).fontSize(T.size.heading).fillColor(T.color.text)
    .text(title, left, doc.y, { width, characterSpacing: 0.3, align: 'left' });
  doc.moveDown(0.3);
}

export function drawParagraph(doc: any, text: string): void {
  text = pdfSafeText(text);
  const left = T.page.left;
  const width = contentWidth(doc);
  doc.font(T.font.body).fontSize(T.size.body).fillColor(T.color.text);
  const minimum = Math.min(doc.heightOfString(text, { width, lineGap: 2.2 }), 2 * (T.size.body + 2.2));
  ensureSpace(doc, minimum);
  doc.text(text, left, doc.y, { width, align: 'justify', lineGap: 2.2 });
  doc.moveDown(0.5);
}

export function drawBullet(doc: any, text: string): void {
  text = pdfSafeText(text);
  const left = T.page.left;
  const width = contentWidth(doc);
  const indent = 16;
  doc.font(T.font.body).fontSize(T.size.body).fillColor(T.color.text);
  const minimum = Math.min(doc.heightOfString(text, { width: width - indent, lineGap: 2.2 }), 2 * (T.size.body + 2.2));
  ensureSpace(doc, minimum);
  const y = doc.y;
  doc.text('•', left + 4, y, { width: indent - 4, lineBreak: false });
  doc.text(text, left + indent, y, { width: width - indent, align: 'left', lineGap: 2.2 });
  doc.moveDown(0.3);
}

// Linha de assinatura: espaço para assinar, filete, nome em destaque e papel.
export function drawSignatureBlock(doc: any, x: number, y: number, width: number, lines: { name: string; role?: string }): number {
  const lineY = y + 54;
  doc.moveTo(x, lineY).lineTo(x + width, lineY).lineWidth(0.7).strokeColor(T.color.text).stroke();
  doc.font(T.font.bold).fontSize(9.5).fillColor(T.color.text);
  const nameHeight = doc.heightOfString(lines.name, { width, align: 'center' });
  doc.text(lines.name, x, lineY + 5, { width, align: 'center' });
  let bottom = lineY + 5 + nameHeight;
  if (lines.role) {
    doc.font(T.font.italic).fontSize(9).fillColor(T.color.muted).text(lines.role, x, bottom + 2, { width, align: 'center' });
    bottom += 2 + doc.heightOfString(lines.role, { width, align: 'center' });
  }
  doc.fillColor(T.color.text);
  return bottom;
}
