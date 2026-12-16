# Cartão de retomada: KAVIAR Mobilidade, gestores territoriais (16/12/2026)

- Frente: KAVIAR Mobilidade. Não misturar com o Instituto KAVIAR.
- Repositório: `kaviar-tecnologia/kaviar-v2`, clone `/home/goes/kaviar`.
- Branch local: `fix/territorial-manager-registration-contract-20261216` (base `origin/main` 4060f09f). Sem push, merge, deploy ou migração.
- Branch anterior preservada: `fix/accountant-restore-invite-20261123`.
- Markdown canônico: `docs/territorial/gestor-territorial-cadastro-contrato-20261216.md`.
- Produção: apenas leitura. Nada alterado (dados, contratos, assinaturas, vínculos, Wallet V2, IAM).
- Cópia local do PDF assinado de Realengo: mantida fora do Git em `~/kaviar-evidencias/` (modo 600, SHA-256 conferido contra o banco). Dado pessoal: não anexar ao GitHub nem ao ChatGPT. Abrir com `xdg-open`.
- Aprovações recebidas: diagnóstico; implementação local dos 7 itens; correção local do login móvel.
- Faltam autorizações para: publicação/deploy; regularização de cadastros (Pix); aprovação do contrato.
- Próximo passo único: revisão humana do PDF de Realengo e decisão sobre publicar a branch.
- Não repetir: diagnóstico de produção, comparação da minuta, leitura IAM (já registrados no canônico).
- Revisão gráfica do PDF contratual (16/12/2026, 17h): novo padrão institucional em vetor (K dourado + KAVIAR), registrado na seção 8 do canônico. PDF de demonstração fictício: `~/kaviar-evidencias/DEMO-contrato-v1.2-revisao-grafica-20261216.pdf`. Aguardando aprovação visual. Nenhum contrato existente regenerado.
- Publicação (16/12/2026, 18h2x BRT): PR #539 mesclado (main `67f37b28`). Backend implantado via `deploy-backend.yml` com `NO_PRISMA_CHANGES` (task definition `kaviar-backend:978`, imagem `67f37b28`); frontend via `deploy-frontend.yml` no mesmo SHA. Health 200; migração não executada. Rollback: redeploy de `4060f09f` (task definition anterior `:977`). Pix dos gestores e contrato de Realengo NÃO alterados; regularização aguarda autorização.
- Regularização (16/12/2026, 18h4x BRT): tipo Pix corrigido em Realengo (email), Saquarema e Zona Sul (phone), chaves preservadas. Contrato anterior de Realengo devolvido para nova assinatura (PDF original preservado); nova minuta v1.2 no padrão aprovado disponível no portal. Nada aprovado automaticamente. Próximo passo único: aguardar o reenvio assinado da gestora de Realengo e revisá-lo.
- Saquarema (16/12/2026): nova minuta v1.2 no padrão aprovado gerada pelo proprietário no painel. Aguardando assinatura e envio do gestor.
- Estado em 16/12/2026, 19h1x BRT: produção em `67f37b28` (backend `:978`, frontend no mesmo SHA). Documentação desta frente em PR separado, apenas `docs/`. KIRO 2 em standby; nenhuma ação pendente sem nova autorização.
- Próximo passo único: revisar os contratos assinados de Realengo e Saquarema quando forem enviados.
