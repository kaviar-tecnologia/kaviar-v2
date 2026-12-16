import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { authenticateAdmin } from '../middlewares/auth';
import { audit, auditCtx } from '../utils/audit';
import { TERRITORIAL_MANAGER_CONTRACT_VERSION } from '../services/contracts/territorial-manager-contract-v1_2';
import { ContractUploadError, describeUploadError, discardUploadedObject, isAcceptablePdfUpload, makeKeyReferenceChecker, readTemplateSha256 } from '../services/contracts/contract-upload';
import { managerRegistrationMissingFields, maskRegistrationCpf, maskRegistrationPix, planManagerSelfRegistration } from '../services/territory/manager-self-registration';

const router = Router();
router.use(authenticateAdmin);


// Cadastro contratual da própria gestora. Não cria acesso, contrato ou direito a repasse.
function canEditManagerRegistration(profile: any): boolean {
  return profile.relationship_type === 'territorial_manager' &&
    profile.recipient_type === 'individual' &&
    profile.document_status === 'pending' &&
    profile.contract_status === 'pending' &&
    profile.is_active === false &&
    !profile.contract_url && !profile.contract_template_url;
}

function ownManagerRegistrationView(profile: any) {
  const missingFields = managerRegistrationMissingFields(profile);
  return {
    fullName: profile.full_name || '',
    email: profile.email || profile.admin.email || '',
    phone: profile.phone || profile.admin.phone || '',
    territory: profile.territory?.name || '',
    address: profile.address || '',
    cpfMasked: maskRegistrationCpf(profile.document_cpf),
    hasCpf: Boolean(profile.document_cpf),
    hasRg: Boolean(profile.document_rg),
    pixMasked: maskRegistrationPix(profile.pix_key),
    pixKeyType: profile.pix_key_type || null,
    hasPix: Boolean(profile.pix_key),
    documentStatus: profile.document_status,
    contractStatus: profile.contract_status,
    readyForReview: missingFields.length === 0,
    missingFields,
    canEdit: canEditManagerRegistration(profile),
  };
}

async function findOwnManagerRegistration(adminId: string) {
  return prisma.operator_profiles.findUnique({
    where: { admin_id: adminId },
    include: {
      admin: { select: { id: true, name: true, email: true, phone: true, role: true, is_active: true } },
      territory: { select: { name: true } },
    },
  });
}

// GET /api/admin/my-operator-profile/registration — apenas dados do próprio perfil.
router.get('/registration', async (req: Request, res: Response) => {
  try {
    const admin = (req as any).admin;
    if (admin.role !== 'TERRITORIAL_MANAGER') return res.status(403).json({ success: false, error: 'Acesso restrito ao Gestor Territorial.' });
    const profile = await findOwnManagerRegistration(admin.id);
    if (!profile || profile.admin.role !== 'TERRITORIAL_MANAGER' || !profile.admin.is_active ||
        profile.relationship_type !== 'territorial_manager' || profile.recipient_type !== 'individual') {
      return res.status(404).json({ success: false, error: 'Cadastro do gestor não encontrado.' });
    }
    return res.json({ success: true, data: ownManagerRegistrationView(profile) });
  } catch {
    return res.status(500).json({ success: false, error: 'Não foi possível consultar seu cadastro.' });
  }
});

// PATCH /api/admin/my-operator-profile/registration — somente CPF, endereço, RG e Pix próprios.
router.patch('/registration', async (req: Request, res: Response) => {
  try {
    const admin = (req as any).admin;
    if (admin.role !== 'TERRITORIAL_MANAGER') return res.status(403).json({ success: false, error: 'Acesso restrito ao Gestor Territorial.' });
    const profile = await findOwnManagerRegistration(admin.id);
    if (!profile || profile.admin.role !== 'TERRITORIAL_MANAGER' || !profile.admin.is_active ||
        profile.relationship_type !== 'territorial_manager' || profile.recipient_type !== 'individual') {
      return res.status(404).json({ success: false, error: 'Cadastro do gestor não encontrado.' });
    }
    if (!canEditManagerRegistration(profile)) {
      return res.status(409).json({ success: false, error: 'Cadastro indisponível para edição. Solicite revisão da central.' });
    }

    const plan = planManagerSelfRegistration(req.body, profile);
    if (!plan.ok) return res.status(400).json({ success: false, error: plan.error });
    if (Object.keys(plan.changes).length === 0) {
      return res.json({ success: true, data: ownManagerRegistrationView(profile) });
    }

    // Concorrência: se o perfil foi revisado, ativado ou recebeu minuta, não sobrescrever.
    const result = await prisma.operator_profiles.updateMany({
      where: {
        id: profile.id,
        admin_id: admin.id,
        updated_at: profile.updated_at,
        relationship_type: 'territorial_manager',
        recipient_type: 'individual',
        document_status: 'pending',
        contract_status: 'pending',
        is_active: false,
        contract_url: null,
        contract_template_url: null,
      },
      data: plan.changes,
    });
    if (result.count !== 1) {
      return res.status(409).json({ success: false, error: 'O cadastro foi alterado. Atualize a página e tente novamente.' });
    }
    const updated = await findOwnManagerRegistration(admin.id);
    if (!updated) return res.status(409).json({ success: false, error: 'Perfil indisponível após atualização.' });
    const ctx = auditCtx(req);
    audit({
      adminId: ctx.adminId, adminEmail: ctx.adminEmail,
      action: 'manager_self_registration_submitted',
      entityType: 'operator_profile', entityId: profile.id,
      newValue: { changed_fields: Object.keys(plan.changes), status: 'pending_manual_review' },
      ipAddress: ctx.ip,
    });
    return res.json({ success: true, data: ownManagerRegistrationView(updated) });
  } catch {
    return res.status(500).json({ success: false, error: 'Não foi possível salvar seu cadastro.' });
  }
});

// GET /api/admin/my-operator-profile
router.get('/', async (req: Request, res: Response) => {
  try {
    const admin = (req as any).admin;
    let profile = await prisma.operator_profiles.findUnique({
      where: { admin_id: admin.id },
      include: { territory: { select: { id: true, name: true, level: true } } },
    });

    // On-demand: criar profile se TERRITORIAL_OPERATOR ou TERRITORIAL_MANAGER com territory_access
    if (!profile && (admin.role === 'TERRITORIAL_OPERATOR' || admin.role === 'TERRITORIAL_MANAGER')) {
      const access = await prisma.admin_territory_access.findFirst({ where: { admin_id: admin.id } });
      if (access) {
        const relationshipType = admin.role === 'TERRITORIAL_MANAGER' ? 'territorial_manager' : 'territorial_operator';
        profile = await prisma.operator_profiles.create({
          data: {
            admin_id: admin.id,
            territory_id: access.territory_id,
            display_name: admin.name || 'Operador Territorial',
            relationship_type: relationshipType,
            recipient_type: 'individual',
            contract_status: 'pending',
            document_status: 'pending',
            is_active: false,
          },
          include: { territory: { select: { id: true, name: true, level: true } } },
        });
      }
    }

    if (!profile) return res.json({ success: true, data: null });

    let financialActivation = null;
    if (profile.relationship_type === 'territorial_manager') {
      const now = new Date();
      const assignment = await prisma.territory_manager_assignments.findFirst({
        where: {
          admin_id: admin.id,
          territory_id: profile.territory_id,
          status: 'active',
          started_at: { lte: now },
          OR: [{ ended_at: null }, { ended_at: { gt: now } }],
        },
        select: { id: true, status: true, started_at: true, ended_at: true },
        orderBy: { started_at: 'desc' },
      });
      financialActivation = {
        active: Boolean(assignment),
        assignment_id: assignment?.id || null,
        started_at: assignment?.started_at || null,
        ended_at: assignment?.ended_at || null,
      };
    }

    res.json({ success: true, data: { ...profile, financial_activation: financialActivation } });
  } catch (error) {
    console.error('[MY_OPERATOR_PROFILE] lookup failed', { requestId: (req as any).requestId });
    res.status(500).json({ success: false, error: 'Erro ao buscar perfil' });
  }
});

// GET /api/admin/my-operator-profile/contract-template-url
router.get('/contract-template-url', async (req: Request, res: Response) => {
  try {
    const admin = (req as any).admin;
    const profile = await prisma.operator_profiles.findUnique({
      where: { admin_id: admin.id },
      select: { contract_template_url: true },
    });
    if (!profile) return res.status(404).json({ success: false, error: 'Perfil não encontrado' });
    if (!profile.contract_template_url) return res.status(404).json({ success: false, error: 'Modelo de contrato não disponível' });

    const { getPresignedUrl } = await import('../config/s3-upload');
    const url = await getPresignedUrl(profile.contract_template_url);
    res.json({ success: true, data: { url } });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro ao gerar URL do modelo' });
  }
});

// POST /api/admin/my-operator-profile/submit-contract — Gestor(a) envia PDF assinado
import multer from 'multer';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const submitContractUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_r: any, file: any, cb: any) => {
    isAcceptablePdfUpload(file)
      ? cb(null, true)
      : cb(new ContractUploadError('Apenas arquivos PDF são aceitos. Se o PDF veio do celular, salve-o como PDF e tente novamente.', 'INVALID_FILE_TYPE'));
  },
}).single('file');

router.post('/submit-contract', (req: Request, res: Response) => {
  const requestId = (req as any).requestId;
  const startedAt = Date.now();
  submitContractUpload(req, res, async (err: any) => {
    const admin = (req as any).admin;
    let stage = 'upload_parse';
    let profile: any = null;
    let uploadedKey: string | null = null;
    const s3 = new S3Client({ region: process.env.AWS_REGION || 'us-east-2' });
    const bucket = process.env.AWS_S3_BUCKET || 'kaviar-uploads-847895361928';
    const fileInfo = () => ({
      file_size: req.file?.size ?? null,
      file_mimetype: (req.file?.mimetype || '').slice(0, 60) || null,
    });

    // Registra a falha com etapa e código, sem conteúdo do documento nem dados pessoais.
    const failure = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) => {
      console.warn('[submit-contract] failed', JSON.stringify({
        requestId, stage, code, status, adminId: admin?.id, profileId: profile?.id || null,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 120),
        durationMs: Date.now() - startedAt, ...fileInfo(), ...extra,
      }));
      if (profile) {
        audit({
          adminId: admin.id, adminEmail: admin.email, action: 'submit_contract_failed',
          entityType: 'operator_profile', entityId: profile.id,
          newValue: { stage, code, status, ...fileInfo(), ...extra },
          ipAddress: req.ip || req.socket?.remoteAddress || undefined,
        });
      }
      return res.status(status).json({ success: false, error, code, stage });
    };

    // Remove o PDF enviado ao S3 quando o registro no banco não foi concluído.
    // Se a remoção falhar, deixa rastro auditável (chave e hash) para recuperação manual.
    const cleanupUploaded = async (documentHash: string, reason: string) => {
      if (!uploadedKey) return { removed: false as const, orphan_key: null as string | null };
      const result = await discardUploadedObject(s3, bucket, uploadedKey, makeKeyReferenceChecker(prisma));
      if (!result.removed) {
        console.error('[SUBMIT_CONTRACT_ORPHAN]', JSON.stringify({ requestId, profileId: profile?.id, s3_key: uploadedKey, document_hash: documentHash, reason, cleanup_error: result.reason }));
        audit({
          adminId: admin.id, adminEmail: admin.email, action: 'submit_contract_orphan_object',
          entityType: 'operator_profile', entityId: profile.id,
          newValue: { s3_key: uploadedKey, document_hash: documentHash, reason, cleanup_error: result.reason, recovery: 'Revisar o PDF e vinculá-lo a uma submissão ou removê-lo manualmente.' },
          ipAddress: req.ip || req.socket?.remoteAddress || undefined,
        });
        return { removed: false as const, orphan_key: uploadedKey };
      }
      return { removed: true as const, orphan_key: null };
    };

    try {
      if (err) {
        const info = describeUploadError(err);
        return failure(info.status, info.code, info.error);
      }

      stage = 'load_profile';
      profile = await prisma.operator_profiles.findUnique({ where: { admin_id: admin.id } });
      if (!profile) return failure(404, 'PROFILE_NOT_FOUND', 'Perfil não encontrado');

      stage = 'validate_state';
      if (profile.relationship_type === 'territorial_manager' && (profile.contract_url || profile.contract_signed_at)) {
        return failure(409, 'CONTRACT_ALREADY_RECORDED', 'Há registro contratual anterior. Solicite revisão da central antes de um novo envio.');
      }

      if (!['available', 'rejected'].includes(profile.contract_status)) {
        return failure(409, 'CONTRACT_STATE_NOT_ALLOWED', `Envio não permitido no estado '${profile.contract_status}'. Permitido: available, rejected.`);
      }

      if (
        profile.relationship_type === 'territorial_manager' &&
        (profile.terms_version !== TERRITORIAL_MANAGER_CONTRACT_VERSION || !profile.contract_template_url)
      ) {
        return res.status(409).json({
          success: false,
          error: `Modelo contratual ${TERRITORIAL_MANAGER_CONTRACT_VERSION} precisa ser gerado antes do envio para assinatura.`,
          code: 'CONTRACT_TEMPLATE_REQUIRED',
          required_contract_version: TERRITORIAL_MANAGER_CONTRACT_VERSION,
        });
      }

      stage = 'validate_file';
      const file = req.file;
      if (!file) return failure(400, 'FILE_REQUIRED', 'Arquivo PDF obrigatório');
      if (file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        return failure(400, 'INVALID_PDF_CONTENT', 'Arquivo inválido: conteúdo não corresponde a PDF.');
      }

      const now = new Date();
      const submissionContractVersion =
        profile.relationship_type === 'territorial_manager'
          ? TERRITORIAL_MANAGER_CONTRACT_VERSION
          : (profile.terms_version || 'v1.0');
      const signerName =
        profile.recipient_type === 'individual'
          ? (profile.full_name || profile.display_name)
          : (profile.legal_representative_name || profile.display_name);
      const signerDocument =
        profile.recipient_type === 'individual'
          ? profile.document_cpf
          : (profile.legal_representative_cpf || profile.document_cnpj);

      // SHA-256 do PDF enviado
      const documentHash = crypto.createHash('sha256').update(file.buffer).digest('hex');

      // Minuta v1.2 contra a qual o PDF foi assinado (chave e hash gravados na geração).
      const templateKey: string | null = profile.contract_template_url || null;

      // Upload para S3 com metadados probatórios não sensíveis
      stage = 's3_upload';
      const s3Key = `contract-submissions/${profile.id}/${crypto.randomUUID()}.pdf`;
      try {
        await s3.send(new PutObjectCommand({
          Bucket: bucket,
          Key: s3Key,
          Body: file.buffer,
          ContentType: 'application/pdf',
          Metadata: {
            contract_version: submissionContractVersion,
            document_sha256: documentHash,
            operator_profile_id: profile.id,
          },
        }));
        uploadedKey = s3Key;
      } catch (s3Error: any) {
        // O PutObject pode ter gravado antes de falhar a resposta: tenta limpar a chave gerada.
        uploadedKey = s3Key;
        const cleaned = await cleanupUploaded(documentHash, 's3_put_failed');
        return failure(502, 'S3_UPLOAD_FAILED', 'Não foi possível armazenar o PDF agora. Nada foi registrado. Tente novamente em alguns minutos.', {
          s3_error: String(s3Error?.name || 'unknown').slice(0, 60), cleanup_removed: cleaned.removed,
        });
      }

      stage = 'db_transaction';
      let submission: any;
      try {
        submission = await prisma.$transaction(async tx => {
          const updated = await tx.operator_profiles.updateMany({
            where: {
              id: profile.id,
              admin_id: admin.id,
              updated_at: profile.updated_at,
              contract_status: profile.contract_status,
              terms_version: profile.terms_version,
              contract_template_url: profile.contract_template_url,
              ...(profile.relationship_type === 'territorial_manager'
                ? { contract_url: null, contract_signed_at: null }
                : {}),
            },
            data: { contract_status: 'submitted', updated_at: now },
          });
          if (updated.count !== 1) return null;

          await tx.contract_submissions.updateMany({
            where: { operator_profile_id: profile.id, status: 'rejected' },
            data: { status: 'superseded', updated_at: now },
          });
          return tx.contract_submissions.create({
            data: {
              operator_profile_id: profile.id,
              submitted_by_admin_id: admin.id,
              s3_key: s3Key,
              status: 'submitted',
              signer_name: signerName,
              signer_email: profile.email || admin.email,
              signer_document: signerDocument || null,
              signer_ip: req.ip || req.socket?.remoteAddress || null,
              signer_user_agent: (req.headers['user-agent'] || '').substring(0, 200) || null,
              document_hash: documentHash,
              contract_version: submissionContractVersion,
              submitted_at: now,
            },
          });
        });
      } catch (dbError: any) {
        const cleaned = await cleanupUploaded(documentHash, 'db_transaction_failed');
        return failure(500, 'SUBMISSION_PERSIST_FAILED', 'O PDF foi recebido, mas o registro não pôde ser concluído. Tente novamente; se persistir, avise a central.', {
          db_error: String(dbError?.code || dbError?.name || 'unknown').slice(0, 40),
          cleanup_removed: cleaned.removed, orphan_key: cleaned.orphan_key,
        });
      }
      if (!submission) {
        const cleaned = await cleanupUploaded(documentHash, 'profile_changed_during_upload');
        return failure(409, 'PROFILE_CHANGED_DURING_UPLOAD', 'O cadastro contratual foi alterado durante o envio. Atualize a página e tente novamente.', {
          cleanup_removed: cleaned.removed, orphan_key: cleaned.orphan_key,
        });
      }

      const templateSha256 = await readTemplateSha256(s3, bucket, templateKey);

      // Audit log
      audit({
        adminId: admin.id,
        adminEmail: admin.email,
        action: 'submit_contract',
        entityType: 'contract_submission',
        entityId: submission.id,
        newValue: {
          document_hash: documentHash,
          signer_name: signerName,
          signer_document: signerDocument || null,
          s3_key: s3Key,
          contract_version: submissionContractVersion,
          template_s3_key: templateKey,
          template_sha256: templateSha256,
        },
        ipAddress: req.ip || req.socket?.remoteAddress || undefined,
      });

      res.json({ success: true, data: { submitted: true } });
    } catch (error: any) {
      console.error('[submit-contract] error:', JSON.stringify({ requestId, stage, adminId: admin?.id, name: error?.name, message: String(error?.message || '').slice(0, 160) }));
      if (uploadedKey && profile) await cleanupUploaded('unknown', 'unexpected_error');
      res.status(500).json({ success: false, error: 'Erro ao enviar contrato', code: 'SUBMIT_CONTRACT_UNEXPECTED', stage });
    }
  });
});

// GET /api/admin/my-operator-profile/submissions — Histórico de envios
router.get('/submissions', async (req: Request, res: Response) => {
  try {
    const admin = (req as any).admin;
    const profile = await prisma.operator_profiles.findUnique({ where: { admin_id: admin.id }, select: { id: true } });
    if (!profile) return res.status(404).json({ success: false, error: 'Perfil não encontrado' });

    const submissions = await prisma.contract_submissions.findMany({
      where: { operator_profile_id: profile.id },
      select: { id: true, status: true, rejection_reason: true, created_at: true, reviewed_at: true },
      orderBy: { created_at: 'desc' },
      take: 10,
    });
    res.json({ success: true, data: submissions });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro ao buscar histórico' });
  }
});

// GET /api/admin/my-operator-profile/contract-url
router.get('/contract-url', async (req: Request, res: Response) => {
  try {
    const admin = (req as any).admin;
    const profile = await prisma.operator_profiles.findUnique({
      where: { admin_id: admin.id },
      select: { contract_url: true },
    });
    if (!profile) return res.status(404).json({ success: false, error: 'Perfil não encontrado' });
    if (!profile.contract_url) return res.status(404).json({ success: false, error: 'Contrato não disponível' });

    const { getPresignedUrl } = await import('../config/s3-upload');
    const url = await getPresignedUrl(profile.contract_url);
    res.json({ success: true, data: { url } });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro ao gerar URL do contrato' });
  }
});

// POST /api/admin/my-operator-profile/accept-terms
router.post('/accept-terms', async (req: Request, res: Response) => {
  try {
    const admin = (req as any).admin;
    const profile = await prisma.operator_profiles.findUnique({ where: { admin_id: admin.id } });
    if (!profile) return res.status(404).json({ success: false, error: 'Perfil não encontrado' });

    if (profile.terms_accepted_at) {
      return res.json({ success: true, data: { already_accepted: true, accepted_at: profile.terms_accepted_at } });
    }

    const now = new Date();
    const isTerritorialManager = profile.relationship_type === 'territorial_manager';

    const updated = await prisma.operator_profiles.update({
      where: { admin_id: admin.id },
      data: {
        terms_accepted_at: now,
        responsibility_terms_accepted_at: now,
        confidentiality_terms_accepted_at: now,
        terms_accepted_by: admin.id,
        ...(isTerritorialManager
          ? {}
          : { terms_version: 'v1.0-captador', contract_status: 'signed' }),
      },
    });

    res.json({
      success: true,
      data: {
        accepted_at: updated.terms_accepted_at,
        terms_version: updated.terms_version,
        contract_required: isTerritorialManager,
        contract_status: updated.contract_status,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro ao aceitar termos' });
  }
});

// GET /api/admin/my-operator-profile/territory-info
router.get('/territory-info', async (req: Request, res: Response) => {
  try {
    const admin = (req as any).admin;
    const access = await prisma.admin_territory_access.findFirst({ where: { admin_id: admin.id } });
    if (!access) return res.json({ success: true, data: null });

    const territory = await prisma.operational_territories.findUnique({
      where: { id: access.territory_id },
      select: { id: true, name: true, level: true, status: true, is_active: true },
    });
    if (!territory) return res.json({ success: true, data: null });

    const neighborhoods = await prisma.neighborhoods.findMany({
      where: { territory_id: territory.id, is_active: true },
      select: { name: true },
      orderBy: { name: 'asc' },
    });

    res.json({ success: true, data: { territory_id: territory.id, territory_name: territory.name, territory_status: territory.status, territory_active: territory.is_active, neighborhoods: neighborhoods.map(n => n.name) } });
  } catch {
    res.status(500).json({ success: false, error: 'Erro ao buscar território' });
  }
});

export default router;
