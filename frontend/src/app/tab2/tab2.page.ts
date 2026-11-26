import { Component, inject } from '@angular/core';

import { AtendimentoService, ConfiguracaoApp } from '../services/atendimento.service';

@Component({
  selector: 'app-tab2',
  templateUrl: 'tab2.page.html',
  styleUrls: ['tab2.page.scss'],
  standalone: false,
})
export class Tab2Page {
  private readonly atendimento = inject(AtendimentoService);

  config: ConfiguracaoApp = { ...this.atendimento.config$.value };

  salvar(): void {
    this.atendimento.atualizarConfig(this.config);
  }
}
