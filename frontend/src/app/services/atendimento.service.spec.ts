import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AtendimentoService, Senha, TipoSenha } from './atendimento.service';

describe('AtendimentoService — regras do PDF', () => {
  let service: AtendimentoService;

  const limparArmazenamento = (): void => {
    localStorage.removeItem('controle_atendimento_estado');
    localStorage.removeItem('controle_atendimento_config');
  };

  beforeEach(() => {
    vi.useFakeTimers();
    limparArmazenamento();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AtendimentoService);
    service.atualizarConfig({ somHabilitado: false });
  });

  afterEach(() => {
    limparArmazenamento();
    vi.useRealTimers();
  });

  const emitir = (tipo: TipoSenha): Senha => {
    let emitida!: Senha;
    service.emitirSenha(tipo).subscribe((senha) => (emitida = senha));
    return emitida;
  };

  const chamar = (): Senha | null => {
    let chamada: Senha | null = null;
    service.chamarProxima().subscribe((senha) => (chamada = senha));
    return chamada;
  };

  const atenderChamada = (): Senha | null => {
    let senha: Senha | null = null;
    service.iniciarAtendimento().subscribe((valor) => (senha = valor));
    service.finalizarAtendimento().subscribe((valor) => (senha = valor));
    return senha;
  };

  it('emite senhas no formato YYMMDD-PPSQQ com sequência diária por prioridade', () => {
    const primeira = emitir('SP');
    expect(primeira.id).toMatch(/^\d{6}-SP001$/);
    expect(primeira.estado).toBe('EMITIDA');

    vi.advanceTimersByTime(300);
    expect(service.senhas$.value[0].estado).toBe('AGUARDANDO');

    const segunda = emitir('SP');
    expect(segunda.id).toMatch(/^\d{6}-SP002$/);

    const geral = emitir('SG');
    expect(geral.id).toMatch(/^\d{6}-SG001$/);
    vi.advanceTimersByTime(300);
  });

  it('respeita a priorização SP -> SE -> SG -> SP', () => {
    emitir('SG');
    emitir('SE');
    emitir('SP');
    vi.advanceTimersByTime(300);

    expect(chamar()?.tipo).toBe('SP');
    atenderChamada();
    expect(chamar()?.tipo).toBe('SE');
    atenderChamada();
    expect(chamar()?.tipo).toBe('SG');
    atenderChamada();

    emitir('SP');
    vi.advanceTimersByTime(300);
    expect(chamar()?.tipo).toBe('SP');
    atenderChamada();
  });

  it('executa a máquina de estados e a ausência após a segunda chamada', () => {
    emitir('SP');
    emitir('SG');
    vi.advanceTimersByTime(300);

    expect(chamar()?.estado).toBe('CHAMADA');

    let rechamada!: Senha | null;
    service.chamarNovamente().subscribe((senha) => (rechamada = senha));
    expect(rechamada?.estado).toBe('CHAMADA_NOVAMENTE');
    expect(rechamada?.segundaChamadaEm).toBeTruthy();

    let proxima!: Senha | null;
    service.registrarAusencia().subscribe((senha) => (proxima = senha));
    expect(service.senhas$.value.find((senha) => senha.tipo === 'SP')?.estado).toBe(
      'NAO_COMPARECEU'
    );
    expect(proxima?.tipo).toBe('SG');
    atenderChamada();
  });

  it('mantém apenas as 5 últimas senhas chamadas no painel', () => {
    for (let indice = 0; indice < 6; indice += 1) {
      emitir('SG');
      vi.advanceTimersByTime(300);
      chamar();
      atenderChamada();
    }

    let chamadas: Senha[] = [];
    service.ultimasChamadas$.subscribe((senhas) => (chamadas = senhas));
    expect(chamadas.length).toBe(5);
  });

  it('descarta as senhas restantes no fim do expediente', () => {
    emitir('SP');
    emitir('SG');
    vi.advanceTimersByTime(300);

    expect(service.descartarSenhasRestantes()).toBe(2);
    expect(service.senhas$.value.every((senha) => senha.estado === 'NAO_COMPARECEU')).toBe(true);
  });

  it('gera relatórios diário, mensal, TM e auditoria com os dados do atendimento', () => {
    emitir('SP');
    emitir('SG');
    vi.advanceTimersByTime(300);

    chamar();
    atenderChamada();
    chamar();
    atenderChamada();

    const diario = service.relatorioDiario();
    expect(diario.resumo.emitidas).toBe(2);
    expect(diario.resumo.atendidas).toBe(2);
    expect(diario.resumo.porTipo.SP.atendidas).toBe(1);
    expect(diario.resumo.porTipo.SG.atendidas).toBe(1);
    expect(service.relatorioMensal().resumo.emitidas).toBe(2);
    expect(service.relatorioTM().SP).toBeGreaterThan(0);

    const auditoria = service.relatorioAuditoria()[0];
    expect(auditoria.senha).toBeTruthy();
    expect(auditoria.guiche).toBeTruthy();
    expect(auditoria.primeiraChamada).toBeTruthy();
    expect(auditoria.inicioAtendimento).toBeTruthy();
    expect(auditoria.fimAtendimento).toBeTruthy();
  });
});
