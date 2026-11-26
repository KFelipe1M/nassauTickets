import { HttpClient } from '@angular/common/http';
import { Component, inject, Injectable, OnInit } from '@angular/core';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';
import { catchError, map, tap } from 'rxjs/operators';

import { environment } from '../../environments/environment';

// Toda a lógica do atendimento (regras do PDF) e a interface da tab1 ficam neste arquivo.

export type TipoSenha = 'SP' | 'SG' | 'SE';

export type EstadoSenha =
  | 'EMITIDA'
  | 'AGUARDANDO'
  | 'CHAMADA'
  | 'CHAMADA_NOVAMENTE'
  | 'EM_ATENDIMENTO'
  | 'ATENDIDA'
  | 'NAO_COMPARECEU';

export type PerfilUsuario = 'atendente' | 'gestor';
export type ConexaoStatus = 'online' | 'offline' | 'verificando';

export interface Senha {
  id: string;
  tipo: TipoSenha;
  sequencia: number;
  estado: EstadoSenha;
  emitidaEm: string;
  chamadaEm?: string;
  segundaChamadaEm?: string;
  inicioAtendimentoEm?: string;
  fimAtendimentoEm?: string;
  guiche?: string;
  atendente?: string;
  tempoAtendimentoSegundos?: number;
}

export interface ConfiguracaoApp {
  nomeLaboratorio: string;
  nomeAtendente: string;
  matricula: string;
  guiche: string;
  perfil: PerfilUsuario;
  inicioExpediente: string;
  fimExpediente: string;
  somHabilitado: boolean;
  modoDemonstracao: boolean;
}

export interface EstadoAtendimento {
  senhas: Senha[];
  sequencias: Record<TipoSenha, number>;
  dataSequencia: string;
  atualizadoEm?: string;
}

export interface ResumoRelatorio {
  emitidas: number;
  atendidas: number;
  naoCompareceram: number;
  porTipo: Record<TipoSenha, { emitidas: number; atendidas: number }>;
  tempoMedioSegundos: number;
}

export interface RelatorioAtendimento {
  resumo: ResumoRelatorio;
  detalhes: Senha[];
}

export interface RegistroAuditoria {
  senha: string;
  tipo: TipoSenha;
  atendente?: string;
  guiche?: string;
  primeiraChamada?: string;
  segundaChamada?: string;
  inicioAtendimento?: string;
  fimAtendimento?: string;
}

export const TIPOS_SENHA: readonly TipoSenha[] = ['SP', 'SG', 'SE'];

export const ROTULOS_TIPO: Record<TipoSenha, string> = {
  SP: 'Prioritária',
  SG: 'Geral',
  SE: 'Retirada de exames',
};

export const ROTULOS_ESTADO: Record<EstadoSenha, string> = {
  EMITIDA: 'Emitida',
  AGUARDANDO: 'Aguardando',
  CHAMADA: 'Chamada',
  CHAMADA_NOVAMENTE: 'Chamada novamente',
  EM_ATENDIMENTO: 'Em atendimento',
  ATENDIDA: 'Atendida',
  NAO_COMPARECEU: 'Não compareceu',
};

const CONFIG_PADRAO: ConfiguracaoApp = {
  nomeLaboratorio: 'Laboratório de Análises Clínicas',
  nomeAtendente: 'Atendente 01',
  matricula: 'AA-001',
  guiche: '01',
  perfil: 'atendente',
  inicioExpediente: '07:00',
  fimExpediente: '17:00',
  somHabilitado: true,
  modoDemonstracao: true,
};

const SEQUENCIAS_ZERO: Record<TipoSenha, number> = { SP: 0, SG: 0, SE: 0 };
const CHAVE_ESTADO = 'controle_atendimento_estado';
const CHAVE_CONFIG = 'controle_atendimento_config';

@Injectable({
  providedIn: 'root',
})
export class AtendimentoService {
  readonly apiUrl = environment.apiUrl;

  private readonly http = inject(HttpClient);
  private estado: EstadoAtendimento = this.lerEstadoLocal();

  readonly config$ = new BehaviorSubject<ConfiguracaoApp>(this.lerConfigLocal());
  readonly senhas$ = new BehaviorSubject<Senha[]>(this.estado.senhas);
  readonly senhaAtual$ = new BehaviorSubject<Senha | null>(this.senhaAtiva(this.estado.senhas));
  readonly statusConexao$ = new BehaviorSubject<ConexaoStatus>('verificando');

  readonly ultimasChamadas$ = this.senhas$.pipe(
    map((senhas) =>
      senhas
        .filter((senha) => !!senha.chamadaEm)
        .sort(
          (a, b) =>
            Math.max(this.momento(b.chamadaEm), this.momento(b.segundaChamadaEm)) -
            Math.max(this.momento(a.chamadaEm), this.momento(a.segundaChamadaEm))
        )
        .slice(0, 5)
    )
  );

  readonly filas$ = this.senhas$.pipe(
    map((senhas) => ({
      SP: senhas.filter((senha) => senha.tipo === 'SP' && this.aguardando(senha)).length,
      SG: senhas.filter((senha) => senha.tipo === 'SG' && this.aguardando(senha)).length,
      SE: senhas.filter((senha) => senha.tipo === 'SE' && this.aguardando(senha)).length,
    }))
  );

  /** Carrega o estado salvo no servidor e preserva os dados locais caso ele esteja vazio. */
  carregarEstado(): Observable<EstadoAtendimento> {
    this.statusConexao$.next('verificando');
    return this.http.get<Partial<EstadoAtendimento>>(`${this.apiUrl}/estado`).pipe(
      map((resposta) => {
        const senhasRemotas = resposta?.senhas;
        const senhas = Array.isArray(senhasRemotas) ? senhasRemotas : [];

        if (senhas.length === 0 && this.estado.senhas.length > 0) {
          this.enviarEstadoAoBackend();
          return this.estado;
        }

        return {
          senhas,
          sequencias: { ...SEQUENCIAS_ZERO, ...(resposta?.sequencias ?? {}) },
          dataSequencia: resposta?.dataSequencia || this.chaveDia(),
          atualizadoEm: resposta?.atualizadoEm,
        };
      }),
      tap((estado) => {
        this.statusConexao$.next('online');
        this.aplicarEstado(estado, false);
        this.descartarAposExpediente();
      }),
      catchError(() => {
        this.statusConexao$.next('offline');
        return of(this.estado);
      })
    );
  }

  verificarConexao(): Observable<{ ok: boolean; mensagem: string }> {
    this.statusConexao$.next('verificando');
    return this.http.get<{ ok?: boolean; message?: string }>(`${this.apiUrl}/health`).pipe(
      map((resposta) => ({
        ok: resposta?.ok !== false,
        mensagem: resposta?.message || 'Servidor disponível.',
      })),
      tap((status) => this.statusConexao$.next(status.ok ? 'online' : 'offline')),
      catchError(() => {
        this.statusConexao$.next('offline');
        return of({
          ok: false,
          mensagem: 'Servidor indisponível. O aplicativo continua funcionando com os dados salvos no dispositivo.',
        });
      })
    );
  }

  atualizarConfig(dados: Partial<ConfiguracaoApp>): ConfiguracaoApp {
    const atualizada: ConfiguracaoApp = { ...this.config$.value, ...dados };
    this.config$.next(atualizada);
    this.salvarConfigLocal(atualizada);
    return atualizada;
  }

  /** Emite uma senha com numeração YYMMDD-PPSQQ e sequência diária por prioridade. */
  emitirSenha(tipo: TipoSenha): Observable<Senha> {
    const restricao = this.validarExpediente();
    if (restricao) {
      return throwError(() => new Error(restricao));
    }

    const chaveDia = this.chaveDia();
    if (this.estado.dataSequencia !== chaveDia) {
      this.estado.sequencias = { ...SEQUENCIAS_ZERO };
      this.estado.dataSequencia = chaveDia;
    }

    const sequencia = this.estado.sequencias[tipo] + 1;
    this.estado.sequencias = { ...this.estado.sequencias, [tipo]: sequencia };

    const senha: Senha = {
      id: `${chaveDia}-${tipo}${String(sequencia).padStart(3, '0')}`,
      tipo,
      sequencia,
      estado: 'EMITIDA',
      emitidaEm: new Date().toISOString(),
    };

    this.atualizarEstado([senha, ...this.estado.senhas]);

    // O AS registra a senha na fila logo após a emissão pelo totem.
    setTimeout(() => {
      const registrada = this.estado.senhas.find((item) => item.id === senha.id);
      if (registrada?.estado === 'EMITIDA') {
        this.atualizarEstado(this.substituirSenha({ ...registrada, estado: 'AGUARDANDO' }));
      }
    }, 250);

    return of(senha);
  }

  /** Escolhe a próxima senha respeitando SP -> (SE|SG) -> SP -> (SE|SG). */
  chamarProxima(): Observable<Senha | null> {
    const restricao = this.validarExpediente();
    if (restricao) {
      return throwError(() => new Error(restricao));
    }

    const tipo = this.proximoTipo();
    if (!tipo) {
      return of(null);
    }

    const candidata = this.estado.senhas.find(
      (senha) => senha.tipo === tipo && this.aguardando(senha)
    );
    if (!candidata) {
      return of(null);
    }

    const config = this.config$.value;
    const chamada: Senha = {
      ...candidata,
      estado: 'CHAMADA',
      chamadaEm: new Date().toISOString(),
      guiche: config.guiche,
      atendente: config.nomeAtendente,
    };

    this.atualizarEstado(this.substituirSenha(chamada));
    this.anunciar(chamada, false);
    return of(chamada);
  }

  chamarNovamente(): Observable<Senha | null> {
    const atual = this.senhaAtual$.value;
    if (!atual || (atual.estado !== 'CHAMADA' && atual.estado !== 'CHAMADA_NOVAMENTE')) {
      return of(null);
    }

    const novamente: Senha = {
      ...atual,
      estado: 'CHAMADA_NOVAMENTE',
      segundaChamadaEm: atual.segundaChamadaEm ?? new Date().toISOString(),
      guiche: this.config$.value.guiche,
      atendente: this.config$.value.nomeAtendente,
    };

    this.atualizarEstado(this.substituirSenha(novamente));
    this.anunciar(novamente, true);
    return of(novamente);
  }

  iniciarAtendimento(): Observable<Senha | null> {
    const atual = this.senhaAtual$.value;
    if (!atual || (atual.estado !== 'CHAMADA' && atual.estado !== 'CHAMADA_NOVAMENTE')) {
      return of(null);
    }

    const iniciada: Senha = {
      ...atual,
      estado: 'EM_ATENDIMENTO',
      inicioAtendimentoEm: new Date().toISOString(),
    };

    this.atualizarEstado(this.substituirSenha(iniciada));
    return of(iniciada);
  }

  finalizarAtendimento(): Observable<Senha | null> {
    const atual = this.senhaAtual$.value;
    if (!atual || atual.estado !== 'EM_ATENDIMENTO') {
      return of(null);
    }

    const finalizada: Senha = {
      ...atual,
      estado: 'ATENDIDA',
      fimAtendimentoEm: new Date().toISOString(),
      tempoAtendimentoSegundos: this.calcularTempoAtendimento(atual),
    };

    this.atualizarEstado(this.substituirSenha(finalizada));
    return of(finalizada);
  }

  /** Após a segunda chamada, marca a senha como abandonada e chama a próxima prioridade. */
  registrarAusencia(): Observable<Senha | null> {
    const atual = this.senhaAtual$.value;
    if (!atual || !atual.segundaChamadaEm) {
      return throwError(() => new Error('Chame a senha uma segunda vez antes de registrar a ausência.'));
    }

    const ausente: Senha = {
      ...atual,
      estado: 'NAO_COMPARECEU',
      fimAtendimentoEm: new Date().toISOString(),
    };

    this.atualizarEstado(this.substituirSenha(ausente));
    return this.chamarProxima();
  }

  /** Descarta as senhas que sobraram no fim do expediente, mantendo o registro da auditoria. */
  descartarSenhasRestantes(): number {
    const agora = new Date().toISOString();
    const restantes = this.estado.senhas.filter((senha) => this.aguardando(senha));

    if (restantes.length === 0) {
      return 0;
    }

    const senhas = this.estado.senhas.map((senha) =>
      this.aguardando(senha)
        ? { ...senha, estado: 'NAO_COMPARECEU' as EstadoSenha, fimAtendimentoEm: agora }
        : senha
    );

    this.atualizarEstado(senhas);
    return restantes.length;
  }

  /** Descarta automaticamente as senhas restantes após o fim do expediente. */
  descartarAposExpediente(): number {
    if (this.config$.value.modoDemonstracao) {
      return 0;
    }

    const fim = this.minutos(this.config$.value.fimExpediente);
    if (fim === null) {
      return 0;
    }

    const agora = new Date();
    const hora = agora.getHours() * 60 + agora.getMinutes();
    return hora > fim ? this.descartarSenhasRestantes() : 0;
  }

  limparDados(): void {
    this.aplicarEstado({
      senhas: [],
      sequencias: { ...SEQUENCIAS_ZERO },
      dataSequencia: this.chaveDia(),
      atualizadoEm: new Date().toISOString(),
    });
  }

  gerarRelatorio(periodo: 'dia' | 'mes'): RelatorioAtendimento {
    const agora = new Date();
    const inicio =
      periodo === 'dia'
        ? new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())
        : new Date(agora.getFullYear(), agora.getMonth(), 1);

    const detalhes = this.estado.senhas.filter(
      (senha) => this.momento(senha.emitidaEm) >= inicio.getTime()
    );
    const atendidas = detalhes.filter((senha) => senha.estado === 'ATENDIDA');

    const porTipo: ResumoRelatorio['porTipo'] = {
      SP: { emitidas: 0, atendidas: 0 },
      SG: { emitidas: 0, atendidas: 0 },
      SE: { emitidas: 0, atendidas: 0 },
    };

    detalhes.forEach((senha) => {
      porTipo[senha.tipo].emitidas += 1;
    });
    atendidas.forEach((senha) => {
      porTipo[senha.tipo].atendidas += 1;
    });

    const tempoMedioSegundos = atendidas.length
      ? Math.round(
          atendidas.reduce((total, senha) => total + (senha.tempoAtendimentoSegundos ?? 0), 0) /
            atendidas.length
        )
      : 0;

    return {
      resumo: {
        emitidas: detalhes.length,
        atendidas: atendidas.length,
        naoCompareceram: detalhes.filter((senha) => senha.estado === 'NAO_COMPARECEU').length,
        porTipo,
        tempoMedioSegundos,
      },
      detalhes,
    };
  }

  /** Atalhos explícitos para os relatórios diário e mensal pedidos no PDF. */
  relatorioDiario(): RelatorioAtendimento {
    return this.gerarRelatorio('dia');
  }

  relatorioMensal(): RelatorioAtendimento {
    return this.gerarRelatorio('mes');
  }

  /** Tempo médio de atendimento por prioridade, conforme o TM do PDF. */
  relatorioTM(): Record<TipoSenha, number> {
    const resultado: Record<TipoSenha, number> = { SP: 0, SG: 0, SE: 0 };

    (['SP', 'SG', 'SE'] as const).forEach((tipo) => {
      const tempos = this.estado.senhas.filter(
        (senha) =>
          senha.tipo === tipo && senha.estado === 'ATENDIDA' && !!senha.tempoAtendimentoSegundos
      );
      resultado[tipo] = tempos.length
        ? Math.round(
            tempos.reduce((total, senha) => total + (senha.tempoAtendimentoSegundos ?? 0), 0) /
              tempos.length
          )
        : 0;
    });

    return resultado;
  }

  /** Auditoria com AA, guichê e os quatro horários exigidos pelo PDF. */
  relatorioAuditoria(): RegistroAuditoria[] {
    return this.estado.senhas.map((senha) => ({
      senha: senha.id,
      tipo: senha.tipo,
      atendente: senha.atendente,
      guiche: senha.guiche,
      primeiraChamada: senha.chamadaEm,
      segundaChamada: senha.segundaChamadaEm,
      inicioAtendimento: senha.inicioAtendimentoEm,
      fimAtendimento: senha.fimAtendimentoEm,
    }));
  }

  private substituirSenha(senha: Senha): Senha[] {
    return this.estado.senhas.map((item) => (item.id === senha.id ? senha : item));
  }

  private atualizarEstado(senhas: Senha[], sincronizar = true): void {
    this.aplicarEstado(
      {
        ...this.estado,
        senhas,
        atualizadoEm: new Date().toISOString(),
      },
      sincronizar
    );
  }

  private aplicarEstado(estado: Partial<EstadoAtendimento>, sincronizar = true): void {
    const senhas = Array.isArray(estado.senhas) ? estado.senhas : [];
    this.estado = {
      senhas,
      sequencias: { ...SEQUENCIAS_ZERO, ...(estado.sequencias ?? {}) },
      dataSequencia: estado.dataSequencia || this.chaveDia(),
      atualizadoEm: estado.atualizadoEm || new Date().toISOString(),
    };

    this.senhas$.next(senhas);
    this.senhaAtual$.next(this.senhaAtiva(senhas));
    this.salvarEstadoLocal();

    if (sincronizar) {
      this.enviarEstadoAoBackend();
    }
  }

  private enviarEstadoAoBackend(): void {
    this.http
      .put<EstadoAtendimento>(`${this.apiUrl}/estado`, this.estado)
      .pipe(
        tap(() => this.statusConexao$.next('online')),
        catchError(() => {
          this.statusConexao$.next('offline');
          return of(null);
        })
      )
      .subscribe();
  }

  private proximoTipo(): TipoSenha | null {
    const ultimaChamada = this.estado.senhas
      .filter((senha) => !!senha.chamadaEm)
      .sort((a, b) => this.momento(b.chamadaEm) - this.momento(a.chamadaEm))[0];

    const anterior = ultimaChamada?.tipo;
    const ordem: readonly TipoSenha[] =
      anterior === 'SP' ? ['SE', 'SG', 'SP'] : ['SP', 'SE', 'SG'];

    for (const tipo of ordem) {
      if (this.estado.senhas.some((senha) => senha.tipo === tipo && this.aguardando(senha))) {
        return tipo;
      }
    }
    return null;
  }

  private aguardando(senha: Senha): boolean {
    return senha.estado === 'EMITIDA' || senha.estado === 'AGUARDANDO';
  }

  private senhaAtiva(senhas: Senha[]): Senha | null {
    return (
      senhas.find(
        (senha) =>
          senha.estado === 'CHAMADA' ||
          senha.estado === 'CHAMADA_NOVAMENTE' ||
          senha.estado === 'EM_ATENDIMENTO'
      ) ?? null
    );
  }

  private validarExpediente(): string | null {
    if (this.config$.value.modoDemonstracao) {
      return null;
    }

    const agora = new Date();
    const hora = agora.getHours() * 60 + agora.getMinutes();
    const inicio = this.minutos(this.config$.value.inicioExpediente);
    const fim = this.minutos(this.config$.value.fimExpediente);

    if (inicio !== null && fim !== null && (hora < inicio || hora > fim)) {
      return `Expediente encerrado (${this.config$.value.inicioExpediente} às ${this.config$.value.fimExpediente}). Ative o modo demonstração para testar.`;
    }
    return null;
  }

  private minutos(hora: string): number | null {
    const partes = hora.split(':');
    if (partes.length !== 2) {
      return null;
    }
    const horas = Number(partes[0]);
    const minutos = Number(partes[1]);
    if (!Number.isFinite(horas) || !Number.isFinite(minutos)) {
      return null;
    }
    return horas * 60 + minutos;
  }

  private calcularTempoAtendimento(senha: Senha): number {
    if (!this.config$.value.modoDemonstracao && senha.inicioAtendimentoEm) {
      const elapsed =
        (new Date().getTime() - this.momento(senha.inicioAtendimentoEm)) / 1000;
      return Math.max(1, Math.round(elapsed));
    }

    if (senha.tipo === 'SP') {
      return Math.floor((10 + Math.random() * 10) * 60);
    }
    if (senha.tipo === 'SE') {
      return Math.random() < 0.95 ? 60 : 300;
    }
    return Math.floor((2 + Math.random() * 6) * 60);
  }

  private anunciar(senha: Senha, repetida: boolean): void {
    if (!this.config$.value.somHabilitado) {
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    const texto = `${repetida ? 'Última chamada. ' : ''}Senha ${senha.tipo} ${String(
      senha.sequencia
    ).padStart(3, '0')}, guichê ${this.config$.value.guiche}.`;
    const locucao = new SpeechSynthesisUtterance(texto);
    locucao.lang = 'pt-BR';
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(locucao);
  }

  private chaveDia(): string {
    const agora = new Date();
    return `${String(agora.getFullYear()).slice(-2)}${this.pad(agora.getMonth() + 1)}${this.pad(
      agora.getDate()
    )}`;
  }

  private momento(valor?: string): number {
    return valor ? new Date(valor).getTime() : 0;
  }

  private pad(valor: number): string {
    return String(valor).padStart(2, '0');
  }

  private lerEstadoLocal(): EstadoAtendimento {
    const vazio: EstadoAtendimento = {
      senhas: [],
      sequencias: { ...SEQUENCIAS_ZERO },
      dataSequencia: this.chaveDia(),
    };

    try {
      if (typeof localStorage === 'undefined') {
        return vazio;
      }
      const bruto = localStorage.getItem(CHAVE_ESTADO);
      if (!bruto) {
        return vazio;
      }
      const parsed = JSON.parse(bruto) as Partial<EstadoAtendimento>;
      return {
        senhas: Array.isArray(parsed.senhas) ? parsed.senhas : [],
        sequencias: { ...SEQUENCIAS_ZERO, ...(parsed.sequencias ?? {}) },
        dataSequencia: parsed.dataSequencia || vazio.dataSequencia,
        atualizadoEm: parsed.atualizadoEm,
      };
    } catch {
      return vazio;
    }
  }

  private salvarEstadoLocal(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CHAVE_ESTADO, JSON.stringify(this.estado));
      }
    } catch {
      // Mantém o funcionamento mesmo se o armazenamento local estiver indisponível.
    }
  }

  private lerConfigLocal(): ConfiguracaoApp {
    try {
      if (typeof localStorage === 'undefined') {
        return { ...CONFIG_PADRAO };
      }
      const bruto = localStorage.getItem(CHAVE_CONFIG);
      if (!bruto) {
        return { ...CONFIG_PADRAO };
      }
      return { ...CONFIG_PADRAO, ...(JSON.parse(bruto) as Partial<ConfiguracaoApp>) };
    } catch {
      return { ...CONFIG_PADRAO };
    }
  }

  private salvarConfigLocal(config: ConfiguracaoApp): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CHAVE_CONFIG, JSON.stringify(config));
      }
    } catch {
      // Ignora falhas de armazenamento para não interromper o atendimento.
    }
  }
}

@Component({
  selector: 'app-tab1',
  templateUrl: 'tab1.page.html',
  styleUrls: ['tab1.page.scss'],
  standalone: false,
})
export class Tab1Page implements OnInit {
  private readonly atendimento = inject(AtendimentoService);

  readonly config$ = this.atendimento.config$;
  readonly senhaAtual$ = this.atendimento.senhaAtual$;
  readonly ultimasChamadas$ = this.atendimento.ultimasChamadas$;

  readonly tipos = TIPOS_SENHA;
  readonly rotulosTipo = ROTULOS_TIPO;
  readonly rotulosEstado = ROTULOS_ESTADO;

  /** SP verde, SG azul e SE vermelho, conforme o painel. */
  readonly corTipo: Record<TipoSenha, string> = {
    SP: 'success',
    SG: 'primary',
    SE: 'danger',
  };

  ngOnInit(): void {
    this.atendimento.carregarEstado().subscribe();
  }

  emitir(tipo: TipoSenha): void {
    this.atendimento.emitirSenha(tipo).subscribe({ error: () => undefined });
  }

  chamar(): void {
    this.atendimento.chamarProxima().subscribe({ error: () => undefined });
  }

  rechamar(): void {
    this.atendimento.chamarNovamente().subscribe();
  }

  iniciar(): void {
    this.atendimento.iniciarAtendimento().subscribe();
  }

  encerrar(): void {
    this.atendimento.finalizarAtendimento().subscribe();
  }

  ausente(): void {
    this.atendimento.registrarAusencia().subscribe({ error: () => undefined });
  }

  /** Descarta as senhas restantes quando o expediente termina. */
  descartarFimExpediente(): number {
    return this.atendimento.descartarAposExpediente();
  }

  relatorioDiario(): RelatorioAtendimento {
    return this.atendimento.relatorioDiario();
  }

  relatorioMensal(): RelatorioAtendimento {
    return this.atendimento.relatorioMensal();
  }

  relatorioTM(): Record<TipoSenha, number> {
    return this.atendimento.relatorioTM();
  }

  relatorioAuditoria(): RegistroAuditoria[] {
    return this.atendimento.relatorioAuditoria();
  }

  podeChamar(): boolean {
    const atual = this.atendimento.senhaAtual$.value;
    return !atual || atual.estado === 'ATENDIDA' || atual.estado === 'NAO_COMPARECEU';
  }

  podeRechamar(): boolean {
    const atual = this.atendimento.senhaAtual$.value;
    return atual?.estado === 'CHAMADA' || atual?.estado === 'CHAMADA_NOVAMENTE';
  }

  podeIniciar(): boolean {
    return this.podeRechamar();
  }

  podeFinalizar(): boolean {
    return this.atendimento.senhaAtual$.value?.estado === 'EM_ATENDIMENTO';
  }

  podeRegistrarAusencia(): boolean {
    return !!this.atendimento.senhaAtual$.value?.segundaChamadaEm;
  }

  textoEstado(estado: EstadoSenha): string {
    return this.rotulosEstado[estado];
  }

  formatarHora(valor?: string): string {
    return valor
      ? new Date(valor).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : '—';
  }
}

