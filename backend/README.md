# Backend do Controle de Atendimento

API local em **Node.js puro** (sem Express/Spring/Flask), com conexão **MySQL** via `mysql2`.

## Executar

```bash
npm install
npm start
```

Endpoints:

- `GET  /api/health` — status do servidor e do banco (`banco: "mysql" | "json"`)
- `GET  /api/estado` — senhas, sequências e data da sequência
- `PUT  /api/estado` — salva o estado completo

## Configuração do MySQL

Edite `config.json` (use `config.example.json` como modelo):

```json
{
  "host": "127.0.0.1",
  "port": 3306,
  "user": "root",
  "password": "",
  "database": "controle_atendimento"
}
```

Também é possível usar variáveis de ambiente: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.
Os valores de `config.json` têm prioridade.

Na inicialização o backend cria o banco (se não existir) e as tabelas `senhas`, `sequencias` e `meta`.
Se o MySQL estiver indisponível, o sistema continua funcionando com `atendimento.json` e o `/api/health`
informa `banco: "json"`.
