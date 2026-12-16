import { DeleteObjectCommand, HeadObjectCommand, type S3Client } from '@aws-sdk/client-s3';

// Tipos que navegadores móveis costumam informar para PDFs vindos de WhatsApp,
// Drive, Downloads ou do app Arquivos. O conteúdo é sempre conferido pelos bytes (%PDF-).
const PDF_MIME_TYPES = new Set(['application/pdf', 'application/x-pdf', 'application/acrobat', 'application/vnd.pdf', 'text/pdf']);
const GENERIC_MIME_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

export function isAcceptablePdfUpload(file: { mimetype?: string; originalname?: string }): boolean {
  const mime = (file.mimetype || '').toLowerCase().trim();
  if (PDF_MIME_TYPES.has(mime)) return true;
  return GENERIC_MIME_TYPES.has(mime) && /\.pdf$/i.test((file.originalname || '').trim());
}

export class ContractUploadError extends Error {
  constructor(message: string, public code: string, public status = 400) {
    super(message);
  }
}

export function describeUploadError(err: any): { status: number; code: string; error: string } {
  if (err instanceof ContractUploadError) return { status: err.status, code: err.code, error: err.message };
  switch (err?.code) {
    case 'LIMIT_FILE_SIZE':
      return { status: 413, code: 'FILE_TOO_LARGE', error: 'O arquivo excede 10 MB. Reduza o PDF e tente novamente.' };
    case 'LIMIT_UNEXPECTED_FILE':
    case 'LIMIT_FILE_COUNT':
      return { status: 400, code: 'UNEXPECTED_FILE_FIELD', error: 'Envie um único arquivo PDF.' };
    default:
      return { status: 400, code: 'UPLOAD_FAILED', error: 'Não foi possível receber o arquivo. Tente novamente ou use outro PDF.' };
  }
}

export type DiscardResult = { removed: boolean; reason?: string };

// A task role pode apagar qualquer objeto do bucket de uploads. Por isso a limpeza só aceita
// chaves com o formato exato de um PDF contratual gerado por este fluxo.
const DISPOSABLE_KEY = /^(contract-submissions\/[0-9a-f-]{36}|manager-contract-templates\/[0-9a-f-]{36}\/v[0-9.]+)\/[0-9a-f-]{36}\.pdf$/i;

export type KeyReferenceChecker = (key: string) => Promise<boolean>;

// Uma chave referenciada por submissão, minuta ou contrato vinculado nunca é apagada.
// Em caso de dúvida (consulta falhou), considera referenciada.
export function makeKeyReferenceChecker(prisma: any): KeyReferenceChecker {
  return async (key: string) => {
    try {
      const submission = await prisma.contract_submissions.findFirst({ where: { s3_key: key }, select: { id: true } });
      if (submission) return true;
      const profile = await prisma.operator_profiles.findFirst({
        where: { OR: [{ contract_template_url: key }, { contract_url: key }] },
        select: { id: true },
      });
      return Boolean(profile);
    } catch {
      return true;
    }
  };
}

// Remove um objeto enviado ao S3 cujo registro no banco não foi concluído.
// Nunca lança: quem chama decide como registrar uma falha de limpeza.
export async function discardUploadedObject(
  s3: S3Client,
  bucket: string,
  key: string,
  isReferenced: KeyReferenceChecker,
): Promise<DiscardResult> {
  if (!DISPOSABLE_KEY.test(key)) return { removed: false, reason: 'KEY_NOT_DISPOSABLE' };
  if (await isReferenced(key)) return { removed: false, reason: 'KEY_REFERENCED_BY_RECORD' };
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return { removed: true };
  } catch (error: any) {
    return { removed: false, reason: String(error?.name || error?.message || 'unknown').slice(0, 80) };
  }
}

// Lê o SHA-256 gravado como metadado da minuta, sem baixar o arquivo.
export async function readTemplateSha256(s3: S3Client, bucket: string, key: string | null | undefined): Promise<string | null> {
  if (!key) return null;
  try {
    const head: any = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return head?.Metadata?.sha256 || null;
  } catch {
    return null;
  }
}
