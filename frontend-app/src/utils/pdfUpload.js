// Navegadores móveis (Android e iOS) nem sempre informam "application/pdf" para
// PDFs vindos de WhatsApp, Drive ou Arquivos: o tipo pode vir vazio ou genérico.
// Quando o tipo é genérico, a extensão .pdf decide; o servidor confere o conteúdo.
const PDF_TYPES = ['application/pdf', 'application/x-pdf', 'application/acrobat', 'application/vnd.pdf', 'text/pdf'];
const GENERIC_TYPES = ['', 'application/octet-stream', 'binary/octet-stream'];

export function isAcceptablePdfFile(file) {
  if (!file) return false;
  const type = (file.type || '').toLowerCase();
  if (PDF_TYPES.includes(type)) return true;
  return GENERIC_TYPES.includes(type) && /\.pdf$/i.test(file.name || '');
}
