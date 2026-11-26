/**
 * Compatibilidade: a implementação completa está em `tab1/tab1.page.ts`.
 * Este arquivo só reexporta para a tab2 (Perfil) e para os testes.
 */
export {
  AtendimentoService,
  ROTULOS_ESTADO,
  ROTULOS_TIPO,
  TIPOS_SENHA,
} from '../tab1/tab1.page';

export type {
  ConfiguracaoApp,
  ConexaoStatus,
  EstadoAtendimento,
  EstadoSenha,
  PerfilUsuario,
  RegistroAuditoria,
  RelatorioAtendimento,
  ResumoRelatorio,
  Senha,
  TipoSenha,
} from '../tab1/tab1.page';
