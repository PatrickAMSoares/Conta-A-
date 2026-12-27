#!/usr/bin/env node
/**
 * Testes da ajuda do Gemini no chat (opcional, desligada por padrão).
 * Nenhuma chamada real: os módulos do SDK são falsos e devolvem window.__resp.
 */

const assert = require('assert');
const { startServer, launchBrowser, newPage, makeRunner } = require('./helpers');

const MODULOS = {
  'firebase-app.js': 'export const getApps=()=>[]; export const initializeApp=(c,n)=>({name:n});',
  'firebase-app-check.js': 'export class ReCaptchaEnterpriseProvider{constructor(k){this.k=k}} export const initializeAppCheck=(a,o)=>{window.__appCheck=[a.name,o.provider.k]};',
  'firebase-ai.js': `const f=t=>o=>({t,...o}); export const Schema={object:f('o'),enumString:f('e'),array:f('a'),string:f('s'),integer:f('i'),number:f('n')};
    export class GoogleAIBackend{} export const getAI=()=>({});
    export const getGenerativeModel=(ai,cfg)=>({generateContent:async(p)=>{ window.__envios.push({cfg,p}); if(window.__espera) await window.__espera; if(window.__erro) throw window.__erro; return {response:{text:()=>JSON.stringify(window.__resp)}}; }});`,
};

async function main() {
  const server = await startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await launchBrowser();
  const { test, report } = makeRunner();
  const page = await newPage(browser, baseUrl);
  const externos = [];
  await page.route('**/firebasejs/13.*/**', (r) => {
    externos.push(r.request().url());
    r.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: MODULOS[r.request().url().split('/').pop()] });
  });
  const ultima = () => page.evaluate(() => [...document.querySelectorAll('.cv-msg')].pop().textContent);
  const perguntar = async (t, resp) => {
    await page.evaluate((x) => { window.__resp = x; if (window.__novoAssunto) _cvMem = {}; }, resp || null);
    await page.fill('#cv-texto', t);
    await page.press('#cv-texto', 'Enter');
    await page.waitForFunction(() => !_iaOcupada);
    return ultima();
  };
  const envios = () => page.evaluate(() => window.__envios.length);

  await page.evaluate(() => {
    window.__envios = []; localStorage.clear();
    window.__saves = 0; const o = save; save = function () { window.__saves++; return o.apply(this, arguments); };
    cartoes.push({ id: 'c1', nome: 'Cartao Sigiloso', venc: 10, pagos: {} });
    categoriasCustom.push({ id: 'pet1', nome: 'Pet & Cia', emoji: '🐶', cor: '#ffffff' });
    const h = new Date(), m = h.getMonth(), y = h.getFullYear(), data = _hojeISO();
    DB.ganhos.push({ id: 'g', desc: 'SalarioSigiloso', valor: 4321, status: 'Recebido', m, y, who: 'Ana' });
    DB.variaveis.push({ id: 'v', desc: 'FeiraSigilosa', cat: 'mercado', valor: 250, data, status: 'Pago', m, y, who: 'Ana' },
      { id: 'v2', desc: 'Ração', cat: 'pet1', valor: 80, data, status: 'Pago', m, y });
    window.__antes = JSON.stringify([DB, cartoes, users]);
    openModal('conversa');
  });

  console.log('Ajuda da IA no chat — Conta Aí\n');

  await test('sem a chave configurada: não aparece, não carrega nada e o chat segue local', async () => {
    assert.strictEqual(await page.evaluate(() => IA_GEMINI.chaveRecaptcha), '');
    assert.ok(!(await page.isVisible('#cv-ia-botao')));
    await page.evaluate(() => _iaGuardar('ativa', '1'));
    assert.ok((await perguntar('to torrando em besteira?')).startsWith('Ainda não sei'));
    assert.deepStrictEqual(externos, []);
    await page.evaluate(() => _iaGuardar('ativa', null));
  });

  await test('com a chave, continua desligada até a pessoa aceitar o aviso', async () => {
    await page.evaluate(() => { IA_GEMINI.chaveRecaptcha = 'chave-teste'; openModal('conversa'); });
    await perguntar('to torrando em besteira?');
    await page.click('#cv-ia-botao');
    assert.ok((await page.textContent('#cv-ia-aviso')).includes('texto da sua pergunta'));
    await page.click('#cv-ia-aviso .btn-cancel');
    await perguntar('to torrando em besteira?');
    assert.deepStrictEqual(externos, []);
    await page.click('#cv-ia-botao');
    await page.click('#cv-ia-aviso .btn-add');
    assert.ok((await page.textContent('#cv-ia-botao')).includes('ligada'));
  });

  await test('pergunta que o chat entende não gasta cota', async () => {
    assert.ok((await perguntar('quanto gastei com mercado?')).includes('R$ 250,00'));
    assert.strictEqual(await envios(), 0);
  });

  await test('pergunta não entendida é interpretada e calculada pelo app', async () => {
    const r = await perguntar('to torrando em besteira?', { intencao: 'maiores', periodo: 'este_mes' });
    assert.ok(r.startsWith('Entendi como: “onde gasto mais neste mês?”'), r);
    assert.ok(r.includes('Mercado · R$ 250,00'), r);
    assert.deepStrictEqual(await page.evaluate(() => window.__appCheck), ['conta-ai-ia', 'chave-teste']);
  });

  await test('sinônimo de categoria e continuação da conversa', async () => {
    const r = await perguntar('quanto gastei com comida?', { intencao: 'gasto', periodo: 'nao_informado', categorias: ['mercado'] });
    assert.ok(r.includes('“quanto gastei com mercado?”') && r.includes('R$ 250,00 em Mercado'), r);
    assert.ok((await perguntar('e com pet & cia?')).includes('R$ 80,00'));
  });

  await test('só a pergunta e as categorias são enviadas; dados longos são removidos', async () => {
    await perguntar('xyz 123.456.789-00 fulano@teste.com 48 99999-1234?', { intencao: 'desconhecida', periodo: 'nao_informado' });
    const tudo = await page.evaluate(() => JSON.stringify(window.__envios));
    ['Sigilos', '4321', '250', 'Ana', 'testuid', 'teste@', 'fulano', '456', '99999'].forEach((x) => assert.ok(!tudo.includes(x), 'enviou: ' + x));
    assert.ok(tudo.includes('Pet & Cia'));
  });

  await page.evaluate(() => { window.__novoAssunto = true; });
  await test('resposta estranha da IA é descartada sem quebrar', async () => {
    for (const x of [null, {}, { intencao: 'constructor' }, { intencao: 'apagar_tudo' }, { intencao: 'desconhecida' }, 'oi']) {
      await page.evaluate(() => _iaGuardar('uso', null));
      assert.ok((await perguntar('blablabla?', x)).startsWith('Ainda não sei'));
    }
    const f = await page.evaluate(() => [
      _iaFrase({ intencao: 'gasto', categorias: ['inventada', 'casa'], termo: 'uber alienigena', periodo: 'mes_especifico', mes: 13 }, 'grana no uber'),
      _iaFrase({ intencao: 'gasto', periodo: 'ultimos_n_meses', n: 9999 }, 'x')]);
    assert.deepStrictEqual(f, ['quanto gastei com casa uber?', 'quanto gastei?']);
  });

  await test('toda combinação de intenção e período vira pergunta que o chat entende', async () => {
    const ruins = await page.evaluate(() => {
      const out = [];
      Object.keys(_IA_FRASES).forEach((i) => Object.keys(_IA_PERIODOS).forEach((p) => {
        const f = _iaFrase({ intencao: i, periodo: p, n: 3, mes: 5, ano: 2026, categorias: i === 'gasto' ? ['saúde'] : [] }, 'x');
        const r = responderConversa(f, new Date(2026, 5, 15), {});
        const esperado = p === 'nao_informado' || !!_cvPeriodo(_cvLimpa(f), new Date(2026, 5, 15)).periodo;
        // "falta pagar" em dias é, para o chat, uma pergunta de vencimentos.
        const ok = r.intencao === i || (i === 'pendente' && r.intencao === 'vencer');
        if (!ok || r.semAssunto || !esperado) out.push([i, p, f, r.intencao]);
      }));
      const s = _iaFrase({ intencao: 'saldo', valor: 350.5 }, 'x');
      if (!responderConversa(s, new Date(), {}).txt.includes('R$ 350,50')) out.push(s);
      return out;
    });
    assert.deepStrictEqual(ruins, []);
  });

  await test('cota esgotada: avisa, pausa e o chat local continua', async () => {
    await page.evaluate(() => { _iaGuardar('uso', null); window.__erro = Object.assign(new Error('429'), { customErrorData: { status: 429 } }); });
    assert.ok((await perguntar('blablabla?')).includes('indisponível'));
    const n = await envios();
    assert.ok((await perguntar('blablabla?')).includes('indisponível'));
    assert.strictEqual(await envios(), n);
    assert.ok((await perguntar('quanto gastei com mercado?')).includes('R$ 250,00'));
    await page.evaluate(() => { window.__erro = null; _iaPausaAte = 0; });
  });

  await test('limite diário por aparelho', async () => {
    const n = await envios();
    await page.evaluate(() => _iaGuardar('uso', _hojeISO() + '|' + IA_GEMINI.limiteDia));
    assert.ok((await perguntar('blablabla?')).includes('máximo de vezes'));
    assert.strictEqual(await envios(), n);
    await page.evaluate(() => _iaGuardar('uso', null));
  });

  await test('demora demais: desiste e responde', async () => {
    await page.evaluate(() => { IA_GEMINI.esperaMs = 100; window.__espera = new Promise(() => {}); });
    assert.ok((await perguntar('blablabla?')).includes('indisponível'));
    await page.evaluate(() => { IA_GEMINI.esperaMs = 15000; window.__espera = null; _iaPausaAte = 0; });
  });

  await test('nada foi gravado nem alterado; desligar funciona', async () => {
    const r = await page.evaluate(() => [window.__saves, window.__antes === JSON.stringify([DB, cartoes, users])]);
    assert.deepStrictEqual(r, [0, true]);
    const n = await envios();
    await page.click('#cv-ia-botao');
    assert.ok((await perguntar('blablabla?')).startsWith('Ainda não sei'));
    assert.strictEqual(await envios(), n);
  });

  await test('sair da conta durante a espera descarta a resposta', async () => {
    const n = await page.evaluate(async () => {
      _iaGuardar('ativa', '1'); let solta; window.__espera = new Promise((r) => { solta = r; }); window.__resp = { intencao: 'maiores' };
      enviarConversa('blablabla?'); resetAppState(); solta(); await new Promise((r) => setTimeout(r, 200));
      return document.getElementById('cv-log').children.length;
    });
    assert.strictEqual(n, 0);
  });

  await page.close();
  await browser.close();
  server.close();
  process.exit(report() ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
