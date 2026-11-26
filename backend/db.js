const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

const CONFIG_FILE = path.join(__dirname, 'config.json');
const TIPOS = ['SP', 'SG', 'SE'];

/** Lê os dados de conexão de config.json ou das variáveis de ambiente. */
function lerConfig() {
  const ambiente = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME || 'controle_atendimento',
  };

  try {
    const arquivo = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    return { ...ambiente, ...arquivo };
  } catch {
    return ambiente;
  }
}

let pool = null;
let assinaturaPool = '';

function obterPool() {
  const config = lerConfig();
  const assinatura = JSON.stringify(config);

  if (pool && assinatura !== assinaturaPool) {
    void pool.end().catch(() => undefined);
    pool = null;
  }

  if (!pool && config.host && config.user && config.database) {
    assinaturaPool = assinatura;
    pool = mysql.createPool({
      host: config.host,
      port: Number(config.port) || 3306,
      user: config.user,
      password: config.password,
      database: config.database,
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
    });
  }

  return pool;
}

function nomeBancoSeguro(nome) {
  return String(nome || '').replace(/[^A-Za-z0-9_]/g, '_');
}

async function criarBanco() {
  const config = lerConfig();
  const conexao = await mysql.createConnection({
    host: config.host,
    port: Number(config.port) || 3306,
    user: config.user,
    password: config.password,
  });

  try {
    await conexao.query(`CREATE DATABASE IF NOT EXISTS \`${nomeBancoSeguro(config.database)}\``);
  } finally {
    await conexao.end();
  }
}

async function criarTabelas() {
  const conexao = await obterPool().getConnection();

  try {
    await conexao.query(`
      CREATE TABLE IF NOT EXISTS senhas (
        id VARCHAR(24) NOT NULL,
        tipo VARCHAR(2) NOT NULL,
        sequencia INT NOT NULL,
        estado VARCHAR(30) NOT NULL,
        emitida_em VARCHAR(30) NOT NULL,
        chamada_em VARCHAR(30) NULL,
        segunda_chamada_em VARCHAR(30) NULL,
        inicio_atendimento_em VARCHAR(30) NULL,
        fim_atendimento_em VARCHAR(30) NULL,
        guiche VARCHAR(20) NULL,
        atendente VARCHAR(120) NULL,
        tempo_atendimento_segundos INT NULL,
        ordem INT NOT NULL DEFAULT 0,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await conexao.query(`
      CREATE TABLE IF NOT EXISTS sequencias (
        data_sequencia VARCHAR(6) NOT NULL,
        tipo VARCHAR(2) NOT NULL,
        valor INT NOT NULL DEFAULT 0,
        PRIMARY KEY (data_sequencia, tipo)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await conexao.query(`
      CREATE TABLE IF NOT EXISTS meta (
        chave VARCHAR(30) NOT NULL,
        valor VARCHAR(100) NULL,
        PRIMARY KEY (chave)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  } finally {
    conexao.release();
  }
}

/** Configura o MySQL e cria o banco/tabelas quando o servidor inicia. */
async function iniciar() {
  const config = lerConfig();

  if (!config.host || !config.user || !config.database) {
    return { ativo: false, mensagem: 'MySQL não configurado.' };
  }

  try {
    await criarBanco();
    await criarTabelas();
    const conexao = await obterPool().getConnection();
    await conexao.query('SELECT 1');
    conexao.release();

    return {
      ativo: true,
      mensagem: `MySQL conectado em ${config.user}@${config.host}:${config.port || 3306}/${config.database}.`,
    };
  } catch (erro) {
    return {
      ativo: false,
      mensagem: `MySQL indisponível: ${erro instanceof Error ? erro.message : 'erro desconhecido'}.`,
    };
  }
}

function senhaDoBanco(linha) {
  const senha = {
    id: linha.id,
    tipo: linha.tipo,
    sequencia: Number(linha.sequencia),
    estado: linha.estado,
    emitidaEm: linha.emitida_em,
  };

  const campos = {
    chamadaEm: linha.chamada_em,
    segundaChamadaEm: linha.segunda_chamada_em,
    inicioAtendimentoEm: linha.inicio_atendimento_em,
    fimAtendimentoEm: linha.fim_atendimento_em,
    guiche: linha.guiche,
    atendente: linha.atendente,
  };

  Object.entries(campos).forEach(([chave, valor]) => {
    if (valor !== null && valor !== undefined) {
      senha[chave] = valor;
    }
  });

  if (linha.tempo_atendimento_segundos !== null && linha.tempo_atendimento_segundos !== undefined) {
    senha.tempoAtendimentoSegundos = Number(linha.tempo_atendimento_segundos);
  }

  return senha;
}

async function lerEstado() {
  const conexao = await obterPool().getConnection();

  try {
    const [linhas] = await conexao.query('SELECT * FROM senhas ORDER BY ordem ASC');
    const [meta] = await conexao.query('SELECT chave, valor FROM meta');
    const [sequencias] = await conexao.query('SELECT tipo, valor FROM sequencias');

    const dadosMeta = {};
    meta.forEach((linha) => {
      dadosMeta[linha.chave] = linha.valor;
    });

    const valoresSequencia = { SP: 0, SG: 0, SE: 0 };
    sequencias.forEach((linha) => {
      if (TIPOS.includes(linha.tipo)) {
        valoresSequencia[linha.tipo] = Number(linha.valor);
      }
    });

    return {
      senhas: linhas.map(senhaDoBanco),
      sequencias: valoresSequencia,
      dataSequencia: dadosMeta.dataSequencia || '',
      atualizadoEm: dadosMeta.atualizadoEm || new Date().toISOString(),
    };
  } finally {
    conexao.release();
  }
}

async function salvarMeta(conexao, chave, valor) {
  await conexao.query(
    'INSERT INTO meta (chave, valor) VALUES (?, ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)',
    [chave, valor ?? null]
  );
}

async function salvarEstado(estado) {
  const conexao = await obterPool().getConnection();

  try {
    await conexao.beginTransaction();
    await conexao.query('DELETE FROM senhas');

    const linhas = estado.senhas.map((senha, indice) => [
      senha.id,
      senha.tipo,
      senha.sequencia,
      senha.estado,
      senha.emitidaEm,
      senha.chamadaEm ?? null,
      senha.segundaChamadaEm ?? null,
      senha.inicioAtendimentoEm ?? null,
      senha.fimAtendimentoEm ?? null,
      senha.guiche ?? null,
      senha.atendente ?? null,
      senha.tempoAtendimentoSegundos ?? null,
      indice,
    ]);

    if (linhas.length > 0) {
      await conexao.query(
        `INSERT INTO senhas
          (id, tipo, sequencia, estado, emitida_em, chamada_em, segunda_chamada_em,
           inicio_atendimento_em, fim_atendimento_em, guiche, atendente,
           tempo_atendimento_segundos, ordem)
         VALUES ?`,
        [linhas]
      );
    }

    await conexao.query('DELETE FROM sequencias');
    await conexao.query('INSERT INTO sequencias (data_sequencia, tipo, valor) VALUES ?', [
      TIPOS.map((tipo) => [estado.dataSequencia || '', tipo, Number(estado.sequencias?.[tipo]) || 0]),
    ]);

    await salvarMeta(conexao, 'dataSequencia', estado.dataSequencia || '');
    await salvarMeta(conexao, 'atualizadoEm', estado.atualizadoEm || new Date().toISOString());

    await conexao.commit();
  } catch (erro) {
    await conexao.rollback();
    throw erro;
  } finally {
    conexao.release();
  }
}

module.exports = { iniciar, lerEstado, salvarEstado, lerConfig };
