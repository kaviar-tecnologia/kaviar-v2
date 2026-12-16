# Gestor Territorial: cadastro, Pix, envio de contrato e login móvel (canônico, KAVIAR Mobilidade)

Frente: KAVIAR Mobilidade (`kaviar-tecnologia/kaviar-v2`). Separada do Instituto KAVIAR.
Branch local: `fix/territorial-manager-registration-contract-20261216` (base `origin/main` 4060f09f). Sem push, deploy ou migração.
Data: 16/12/2026. Nenhum dado de produção foi alterado.

## 1. Diagnóstico (somente leitura)

- Realengo: verificação documental bloqueada só por `pix_key`. A chave é e-mail e o tipo gravado é `cpf` (gravado no autocadastro de 09/10). Demais campos válidos.
- Ativação financeira pendente e perfil inativo porque o assignment territorial está `pending_approval`. Isso é regra, não falha.
- Contrato: o envio da gestora chegou em 16/12/2026 15h42 BRT (18:42Z). Submissão `b7533f29…`, status `submitted`, v1.2, SHA-256 `5ddf8f47…8055`. PDF no prefixo `contract-submissions/` do perfil. Sem objeto órfão.
- Antes disso não havia submissão, auditoria nem e-mail: o estado `available` era coerente.
- Minuta v1.2 gerada 5 vezes (16/11, 17/11, 19/11 e 2x em 07/12), todas retidas no S3; hashes na auditoria (`template_sha256`). Vigente: `4db8ca87…`.
- Outros gestores com Pix inválido: Saquarema (pendente) e Zona Sul (verificado e ativo). Guaratiba e Beiru com `email`/`full_name` ausentes. Barra da Tijuca: legado `not_required` com cadastro incompleto.

## 2. Conferência da minuta assinada (Realengo)

Critério: conteúdo e estrutura, não igualdade de hash.
- Hash do PDF local igual ao do banco (conferido na íntegra).
- Ambos criados por PDFKit, 8 páginas A4, 4 imagens JPEG idênticas, sem assinatura digital (`/ByteRange` ausente).
- Texto extraído (`pdftotext`) idêntico ao da minuta vigente (`4db8ca87…`), com 2 diferenças: "Rio de Janeiro, 16 de Dezembro de 2026" e o nome da gestora. O restante das cláusulas, incluindo o rodapé "Contrato Territorial v1.2", coincide (similaridade de palavras 99,8%).
- O arquivo foi produzido pelo gerador PDFKit, com local/data e nome preenchidos. Não há assinatura manuscrita nem digital visível no PDF. O campo "Local e data da assinatura" e as linhas de assinatura continuam como linhas em branco.
- Conclusão: o PDF corresponde à minuta v1.2 vigente. Não prova assinatura. A aprovação depende de revisão humana. Não foi aprovado nem alterado.
- Comparação com as 4 minutas anteriores não feita (a vigente já explica o conteúdo). Pendência opcional.

## 3. Correções implementadas (local)

1. Pix: `checkManagerPixPair` valida chave e tipo no `PATCH /operators/:id` e no autocadastro. Incompatibilidade retorna 400 (`PIX_KEY_TYPE_MISMATCH`/`PIX_KEY_TYPE_REQUIRED`/`PIX_KEY_INVALID`) com sugestão, sem correção automática.
2. `contract-data` retorna `verificationMissingFields`, `pixKeyType`, `pixKeyValid`, `pixKeySuggestedType`, `canEditRegistration`.
3. Interface: pendências em português, alerta de Pix, "Completar dados" sempre visível, tipo Pix preservado (opção CNPJ adicionada).
4. `submit-contract`: erros com `code` e `stage`, logs estruturados, PDF móvel aceito (tipo vazio/octet-stream com extensão .pdf; bytes `%PDF-` exigidos), 413 em português.
5. Limpeza do S3: remove o PDF recém-enviado se o banco falhar. Só apaga chave com formato exato gerado pelo fluxo e que nenhum registro (`contract_submissions.s3_key`, `contract_template_url`, `contract_url`) referencie. Consulta de referência com falha conta como "referenciada". Falha de limpeza grava `submit_contract_orphan_object` (chave e hash).
6. Histórico: `GET /operators/:id/contract-history` (somente leitura, via auditoria). O envio grava `template_s3_key` e `template_sha256`.
7. Login móvel: e-mail com `trim`, comparação exata primeiro e depois insensível a maiúsculas; mais de uma conta correspondente recusa o login. Senha não é alterada. Rate limit por e-mail também usa `trim`. Campo de e-mail com `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck=false`, `autoComplete="username"`.

## 4. Permissão S3 (leitura IAM)

Task role `KaviarEcsTaskRole`: a política inline `KaviarS3Access` permite `s3:GetObject`, `PutObject` e `DeleteObject` em `kaviar-uploads-847895361928/*` e `ListBucket` no bucket. `s3:DeleteObject` existe, portanto a limpeza funciona, mas é ampla (qualquer chave). A proteção está no código (item 5). Versionamento do bucket não verificado (permissão negada ao usuário de operação). Nenhuma permissão AWS alterada.

## 5. Painel administrativo

"Abrir PDF" já existe na fila de contratos (`GET /submissions/:id/url`, URL pré-assinada, `SUPER_ADMIN`). A fila lista só `submitted`/`in_review`. Limitações conhecidas: não há registro de auditoria da visualização, e submissões já revisadas deixam a fila. Não alterado nesta etapa.

## 6. Testes

Novos: `manager-pix-pair-validation`, `manager-contract-submit-robustness`, `manager-contract-history`, `auth-login-email-normalization` (backend) e `manager-registration-fields`, `admin-login-mobile-input` (frontend). Regressão contratual: `manager-portal-isolated-flow`, `manager-document-review-route`, `manager-self-registration-routes`, `contract-*`. A suíte completa do backend falha em 80 arquivos que exigem banco real, idênticos à baseline `origin/main`. Frontend: todos passam e o build funciona.

## 7. Pendências (exigem autorização específica)

- Padrão visual do PDF (seção 8): aprovado em 16/12/2026. Publicação depende de autorização.
- Publicar a branch (PR, deploy backend e frontend).
- Regularizar Pix de Realengo, Saquarema e Zona Sul via API nova, com auditoria.
- Revisão humana do PDF de Realengo e decisão de aprovar ou rejeitar. Verificação documental e as 8 confirmações continuam manuais. O assignment segue `pending_approval`.
- Decidir se a visualização do PDF deve gerar auditoria e valer também para contratos já revisados.
- Avisar o gestor de Saquarema para tentar o login móvel após o deploy. Causa do erro dele é hipótese pelo código (sem log de tentativa).
- Verificar versionamento do bucket com perfil que tenha `s3:GetBucketVersioning`.

## 8. Padrão visual institucional (reutilizável) — revisão gráfica de 16/12/2026

Aplica-se a contratos, anexos, ofícios e demais documentos institucionais KAVIAR. Implementação de referência: `backend/src/services/contracts/institutional-pdf-style.ts` (padrão genérico) e `territorial-manager-contract-pdf.ts` (contrato v1.2). Demonstração: `backend/scripts/render-contract-demo.ts` (dados fictícios, não acessa banco nem S3).

**Motivo:** o PDF anterior usava `backend/assets/kaviar-logo.jpg`, um JPEG 1024×1024 com o fundo quadriculado de "transparência" gravado nos pixels, desenhado sobre o título (logo em y=35, texto a partir de ~y=85). Os logotipos do site e dos aplicativos não foram alterados; `kaviar-logo.jpg` permanece no repositório, sem uso no contrato.

**Marca:** símbolo K dourado de `assets/icon-driver.png` redesenhado em vetor (25 pontos, preenchimento `#D4AF37`, contorno `#9A7B1F`) seguido de "KAVIAR" em Times-Bold com espaçamento de letras. Sem imagem raster, sem fundo, sem pneu, mapa-múndi, reflexos ou frase publicitária.

**Cores:** fundo branco; texto `#111111`; texto secundário `#555555`; filetes dourados `#B8942E`; filete cinza `#CFCFCF`; painel de identificação `#FAF8F1` com barra dourada de 2,2 pt.

**Tipografia (fontes padrão do PDF):** títulos e cláusulas em Times-Bold; corpo em Times-Roman 10 pt, justificado, entrelinha extra 2,2; subtítulos em Times-Italic 9,5 pt; cabeçalho e rodapé em Helvetica 7,5 pt. O glifo "→" não existe nessas fontes e é impresso como "›" (apenas na apresentação; o conteúdo não muda). Qualquer outro caractere novo deve estar em WinAnsi.

**Página A4:** margens esquerda/direita 64 pt, topo 104 pt (área do cabeçalho acima), base 80 pt (área do rodapé abaixo). O conteúdo nunca invade cabeçalho nem rodapé.

**Cabeçalho (todas as páginas):** K + KAVIAR à esquerda, identificação do documento à direita ("Contrato de Parceria Operacional Territorial · v1.2"), filete dourado de 0,8 pt em y=70.

**Rodapé (todas as páginas):** filete cinza; à esquerda "KAVIAR — Contrato Territorial v1.2 · {território}" e "{e-mail} · {site}"; à direita "Página X de Y". Escrito com a margem inferior zerada para não criar página nova.

**Estrutura:** cada peça (contrato e Anexos I, II e III) começa em página nova com título em 15 pt, subtítulo em itálico e filete dourado curto (64 pt); bloco de identificação em painel; cláusulas com título em negrito e regra de não deixar título órfão (reserva espaço para o título e as primeiras linhas); marcadores com recuo de 16 pt.

**Assinaturas (página própria):** título "ASSINATURAS", versão, data de geração e aviso "A data acima não constitui Ativação Financeira."; "Local e data da assinatura"; duas colunas (KAVIAR / Gestor ou representante) com 54 pt de espaço acima do filete; "TESTEMUNHAS — quando utilizadas para reforço probatório" em duas colunas com nome e CPF.

**Preservação:** o renderizador só apresenta o conteúdo de `buildTerritorialManagerContractV12`. Conferência feita em 16/12/2026: 192 itens (títulos, subtítulos, metadados, parágrafos e marcadores) do contrato e dos 3 anexos presentes no PDF, 0 ausentes. Contratos já gerados (inclusive o de Realengo) não foram regenerados nem alterados; minutas futuras usam o novo padrão e entram no histórico de `contract-history`.

**Uso em novos documentos (ofícios etc.):** importar `createInstitutionalDocument`, `drawDocumentTitle`, `drawInfoPanel`, `drawClauseHeading`, `drawParagraph`, `drawBullet`, `drawSignatureBlock`, `drawHeader` e `drawFooter`, e aplicar cabeçalho e rodapé em um laço final sobre `bufferedPageRange()`.

**Aprovação visual:** APROVADO definitivamente pelo proprietário em 16/12/2026, 17h07 BRT, com base no PDF de demonstração com dados fictícios (11 páginas, gerado por `backend/scripts/render-contract-demo.ts`). O padrão vale para minutas v1.2 geradas após a publicação e para novos documentos institucionais. Minutas e contratos já gerados permanecem como estão.

## 9. Preparação da publicação (16/12/2026)

- Commits sobre `origin/main` 4060f09f (imagem atual do backend em produção, task definition `kaviar-backend:977`).
- Escopo: 26 arquivos (backend, frontend, testes, 2 documentos). Sem migração Prisma, sem alteração de `schema.prisma`, Wallet V2, saldos, motor financeiro ou ativação financeira.
- Dados pessoais: documentos pseudonimizados antes do PR; testes usam apenas dados fictícios (`example.com`, CPF de teste `52998224725`, `000.000.000-00`). Cópias de PDF ficam fora do Git.
- Abrir o PR NÃO dispara deploy. `deploy-backend.yml` e `deploy-frontend.yml` são apenas `workflow_dispatch` com SHA da main e frase de confirmação; `deploy-prisma-migrations.yml` só por chamada ou dispatch. O PR dispara apenas CIs: `manager-portal-release-ci`, `territorial-contract-ci`, `manager-self-registration-ci`, `manager-contract-prefill-ci`, `finance-e2e-integrated`, `care-01-ci` (Postgres efêmero do runner, sem credenciais AWS). Após merge, push em main dispara somente CIs (`manager-contract-prefill-ci`, `manager-self-registration-ci`, `whatsapp-crm-01-ci`).
- Testes com banco isolado (PostGIS 15 descartável, local): `manager-portal-postgres` 1/1 e `manager-regularization-postgres` 8/8 aprovados; regressões dos CIs de gestor e contrato 176/176. Bloco financeiro do `finance-e2e-integrated`: resultado idêntico entre `origin/main` e a branch no mesmo ambiente (o seed local diverge do runner); a validação definitiva desse bloco é o CI do PR.

### Rollback

- Backend: `deploy-backend.yml` com `commit_sha=4060f09fae8e95ccb471038aec7e04cfc51b19d3`, `NO_PRISMA_CHANGES`; ou atualizar o service para a task definition `kaviar-backend:977` (imagem `kaviar-backend:4060f09f…`, confirmar no ECR antes, conforme `docs/runbooks/deploy-safety-rules.md`).
- Frontend: `deploy-frontend.yml` com o SHA da main anterior ao merge.
- Dados: nenhuma migração; nada a reverter no banco. Minutas geradas no novo padrão permanecem válidas e no histórico; não apagar.
- Efeito de rollback: volta a aceitar par Pix inconsistente e o login volta a ser sensível a maiúsculas; contratos e submissões não são afetados.

## 10. Publicação e regularização em produção (16/12/2026)

**Publicação:** PR #539 mesclado (main `67f37b28`), 7 CIs aprovados (inclusive `finance-e2e-integrated`, após autenticar o pull do PostGIS no Docker Hub com `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN`). Backend `kaviar-backend:978` (imagem `67f37b28`) e frontend implantados pelos workflows canônicos com `NO_PRISMA_CHANGES`. Health 200.

**Regularização (autorizada pelo proprietário, executada pela API corrigida com o perfil SUPER_ADMIN "Suporte Kaviar"; auditoria em `admin_audit_logs`):**
- Tipo Pix corrigido somente após confirmar a incompatibilidade e a correspondência com o cadastro: Realengo `cpf → email` (chave igual ao e-mail cadastrado); Saquarema e Zona Sul `cpf → phone` (chave igual ao telefone cadastrado, 11 dígitos, não é CPF válido). Chaves, estados documentais e contratuais, ativação, vínculos territoriais e saldos inalterados (conferido antes e depois de cada chamada).
- Realengo: submissão `b7533f29…` devolvida para nova assinatura (`reject_contract`, motivo registrado). PDF original preservado no S3 (1.640.224 bytes, SHA-256 `5ddf8f47…`) e no histórico.
- Realengo: nova minuta v1.2 gerada no padrão visual aprovado (11 páginas, sem imagem raster; chave `…/5171124e….pdf`, SHA-256 `4d8039a3…`). Histórico: 6 minutas, a nova marcada como vigente. `financial_activation_created=false`; WhatsApp não enviado (template não configurado).
- Portal da gestora: estado `available`, download da minuta disponível e envio liberado (computador e celular; PDF de celular aceito desde o deploy). Documentação `pending`, perfil inativo, assignment `pending_approval`. Nada aprovado automaticamente.
- Pendências de verificação documental de Realengo: nenhuma além das 8 confirmações manuais da central.

- Saquarema: o proprietário gerou pelo painel administrativo a nova minuta v1.2 no padrão visual aprovado (16/12/2026), com sucesso. Log `CONTRACT_GENERATED` confirma v1.2; WhatsApp não enviado (template não configurado). Nenhuma aprovação automática.

**Próximos passos (exigem decisão humana):** aguardar o novo envio da gestora de Realengo; revisar o PDF assinado; conferência documental com as 8 confirmações; decisões sobre aprovação do contrato e ativação do assignment. Avisar a gestora de Realengo e o gestor de Saquarema sobre as novas minutas e o login móvel corrigido; aguardar e revisar os envios assinados.
