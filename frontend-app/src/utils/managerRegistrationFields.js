// Rótulos em português para os campos que o backend aponta como pendentes
// na verificação documental e na geração da minuta do Gestor Territorial.
const FIELD_LABELS = {
  email: 'E-mail',
  phone: 'Telefone',
  telefone: 'Telefone',
  address: 'Endereço completo (mínimo de 20 caracteres)',
  endereco: 'Endereço completo',
  pix_key: 'Chave Pix (chave e tipo precisam corresponder)',
  full_name: 'Nome completo',
  cpf: 'CPF válido',
  company_name: 'Razão social / nome da associação',
  cnpj: 'CNPJ válido',
  legal_representative_name: 'Representante legal',
  legal_representative_cpf: 'CPF do representante legal válido',
  recipient_type: 'Tipo de recebedor',
  verification_confirmations: 'As 8 confirmações da conferência documental',
  territorio: 'Território',
  cidadeUf: 'Cidade/UF do território',
  manager_assignment: 'Vínculo territorial vigente',
  manager_assignment_ambiguous: 'Vínculo territorial único (há mais de um)',
  relationship_type_territorial_manager: 'Perfil de Gestor Territorial',
};

const PIX_TYPE_LABELS = { cpf: 'CPF', cnpj: 'CNPJ', email: 'E-mail', phone: 'Telefone', random: 'Chave aleatória' };

export function missingFieldLabel(field) {
  return FIELD_LABELS[field] || field;
}

export function describeMissingFields(fields) {
  return (Array.isArray(fields) ? fields : []).map(missingFieldLabel);
}

export function pixTypeLabel(type) {
  return PIX_TYPE_LABELS[type] || type || '—';
}

// O formulário preserva o tipo Pix cadastrado. Sem tipo cadastrado, usa a sugestão
// calculada pelo servidor; sem nenhum dos dois, deixa vazio para escolha explícita.
export function initialPixKeyType(availableFields) {
  return availableFields?.pixKeyType || availableFields?.pixKeySuggestedType || '';
}

// Monta a mensagem exibida ao operador a partir de uma resposta de erro da API.
export function buildApiErrorMessage(body, fallback) {
  const base = body?.error || fallback;
  const parts = [base];
  const labels = describeMissingFields(body?.missing_fields);
  if (labels.length) parts.push(`Pendências: ${labels.join('; ')}.`);
  if (body?.suggested_pix_key_type) parts.push(`Tipo sugerido para a chave informada: ${pixTypeLabel(body.suggested_pix_key_type)}.`);
  return parts.join(' ');
}
