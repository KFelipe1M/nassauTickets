const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const banco = require('./db');

const PORT = Number(process.env.PORT || 3000);
const DB_FILE = path.join(__dirname, 'atendimento.json');
const SEQUENCIAS_ZERO = { SP: 0, SG: 0, SE: 0 };

let mysqlAtivo = false;
let mensagemBanco = 'Verificando banco de dados...';

function estadoVazio() {
  return {
    senhas: [],
    sequencias: { ...SEQUENCIAS_ZERO },
    dataSequencia: '',
    atualizadoEm: new Date().toISOString(),
  };
}

function lerEstadoJson() {
  try {
    const conteudo = fs.readFileSync(DB_FILE, 'utf8');
    const estado = JSON.parse(conteudo);
    if (!estado || !Array.isArray(estado.senhas)) {
      return estadoVazio();
    }
    return {
      senhas: estado.senhas,
      sequencias: { ...SEQUENCIAS_ZERO, ...(estado.sequencias || {}) },
      dataSequencia: estado.dataSequencia || '',
      atualizadoEm: estado.atualizadoEm || new Date().toISOString(),
    };
  } catch {
    return estadoVazio();
  }
}

function salvarEstadoJson(estado) {
  fs.writeFileSync(DB_FILE, JSON.stringify(estado, null, 2) + '\n', 'utf8');
}

/** Usa MySQL quando disponível e mantém o JSON como cópia local de segurança. */
async function carregarEstado() {
  if (mysqlAtivo) {
    try {
      const estado = await banco.lerEstado();
      salvarEstadoJson(estado);
      return estado;
    } catch (erro) {
      mysqlAtivo = false;
      mensagemBanco = `MySQL falhou: ${erro instanceof Error ? erro.message : 'erro desconhecido'}.`;
      console.warn(mensagemBanco);
    }
  }

  return lerEstadoJson();
}

async function gravarEstado(estado) {
  if (mysqlAtivo) {
    await banco.salvarEstado(estado);
  }
  salvarEstadoJson(estado);
}

function enviarJson(resposta, status, corpo) {
  resposta.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
  });
  resposta.end(JSON.stringify(corpo));
}

function lerCorpo(requisicao) {
  return new Promise((resolve, reject) => {
    let corpo = '';
    requisicao.on('data', (parte) => {
      corpo += parte;
      if (corpo.length > 1024 * 1024) {
        reject(new Error('Corpo da requisição muito grande.'));
        requisicao.destroy();
      }
    });
    requisicao.on('end', () => resolve(corpo));
    requisicao.on('error', reject);
  });
}

const servidor = http.createServer(async (requisicao, resposta) => {
  const url = new URL(requisicao.url || '/', `http://${requisicao.headers.host || 'localhost'}`);

  if (requisicao.method === 'OPTIONS') {
    resposta.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    resposta.end();
    return;
  }

  if (requisicao.method === 'GET' && url.pathname === '/api/health') {
    enviarJson(resposta, 200, {
      ok: true,
      banco: mysqlAtivo ? 'mysql' : 'json',
      message: `Atendimento ativo. ${mensagemBanco}`,
    });
    return;
  }

  if (requisicao.method === 'GET' && url.pathname === '/api/estado') {
    try {
      enviarJson(resposta, 200, await carregarEstado());
    } catch (erro) {
      enviarJson(resposta, 500, {
        error: erro instanceof Error ? erro.message : 'Não foi possível ler o estado.',
      });
    }
    return;
  }

  if (requisicao.method === 'PUT' && url.pathname === '/api/estado') {
    try {
      const corpo = await lerCorpo(requisicao);
      const dados = corpo ? JSON.parse(corpo) : {};

      if (!Array.isArray(dados.senhas)) {
        enviarJson(resposta, 400, { error: 'O campo senhas deve ser uma lista.' });
        return;
      }

      const estado = {
        senhas: dados.senhas,
        sequencias: { ...SEQUENCIAS_ZERO, ...(dados.sequencias || {}) },
        dataSequencia: dados.dataSequencia || '',
        atualizadoEm: dados.atualizadoEm || new Date().toISOString(),
      };

      await gravarEstado(estado);
      enviarJson(resposta, 200, estado);
    } catch (erro) {
      enviarJson(resposta, 400, {
        error: erro instanceof Error ? erro.message : 'Requisição inválida.',
      });
    }
    return;
  }

  enviarJson(resposta, 404, { error: 'Endpoint não encontrado.' });
});

async function inicializar() {
  const resultado = await banco.iniciar();
  mysqlAtivo = resultado.ativo;
  mensagemBanco = resultado.mensagem;

  if (!mysqlAtivo) {
    console.warn(`${mensagemBanco} Usando persistência local em atendimento.json.`);
  }

  // Se o MySQL estiver vazio mas existir histórico local, importa esse histórico.
  if (mysqlAtivo) {
    try {
      const estadoMysql = await banco.lerEstado();
      const estadoJson = lerEstadoJson();
      if (estadoMysql.senhas.length === 0 && estadoJson.senhas.length > 0) {
        await banco.salvarEstado(estadoJson);
        console.log('Histórico local importado para o MySQL.');
      }
    } catch (erro) {
      console.warn(`Não foi possível verificar a importação inicial: ${erro.message}`);
    }
  }

  servidor.listen(PORT, () => {
    console.log(`Backend de atendimento rodando em http://localhost:${PORT}/api`);
    console.log(`Banco ativo: ${mysqlAtivo ? 'MySQL' : 'JSON local'}`);
  });
}

void inicializar();
