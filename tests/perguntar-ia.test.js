#!/usr/bin/env node
/**
 * Testes do "Perguntar à minha IA" (Configurações): monta um texto com a
 * pergunta e os lançamentos para a pessoa copiar. É somente leitura — não
 * pode alterar o DB, gravar no Firebase nem fazer chamadas de rede.
 */

const assert = require('assert');
const { startServer, launchBrowser, newPage, makeRunner } = require('./helpers');

async function main() {
  const server = await startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await launchBrowser();
  const { test, report } = makeRunner();
  const page = await newPage(browser, baseUrl);
  const montar = (p, per, nomes) => page.evaluate(([a, b, c]) => montarTextoIA(a, b, c), [p, per, nomes]);

  await page.evaluate(() => {
    cm = 0; cy = 2026; planTitle = 'Família Secreta';
    cartoes.push({ id: 'c1', nome: 'Nubank', venc: 10, pagos: {} });
    categoriasCustom.push({ id: 'pet1', nome: 'Pet & Cia', emoji: '🐶', cor: '#ffffff' });
    DB.ganhos.push({ id: 'g1', desc: 'Salário', valor: 3000, status: 'Recebido', who: 'Ana', m: 0, y: 2026 });
    DB.fixas.push(
      { id: 'f1', desc: 'Aluguel', cat: 'casa', valor: 1000, venc: 5, status: 'Pago', who: 'Ana', agendaId: 'a1', m: 0, y: 2026 },
      { id: 'f2', desc: 'Aluguel', cat: 'casa', valor: 900, venc: 5, status: 'Pago', m: 11, y: 2025 });
    DB.variaveis.push(
      { id: 'v1', desc: 'Ração | saco\ngrande', cat: 'pet1', valor: 150.5, data: '2026-01-12', status: 'A pagar', cartaoId: 'c1', who: 'Ana', m: 0, y: 2026 },
      { id: 'v2', desc: 'Antigo', m: 0, y: 2026 }); // documento legado, incompleto
    DB.agenda.push(
      { id: 'a1', tipo: 'unica', desc: 'Aluguel ligado', valor: 1000, data: '2026-01-05', pagos: {} },
      { id: 'a2', tipo: 'unica', desc: 'IPVA', valor: 700, data: '2026-01-20', pagos: {} });
    DB.economias.push({ id: 'e1', tipo: 'meta', nome: 'Viagem', emoji: '✈️', total: 5000, res: 1200, hist: [] });
  });

  console.log('Perguntar à minha IA — Conta Aí\n');

  await test('totais do mês, categoria personalizada e cartão', async () => {
    const { texto } = await montar('Onde gasto mais?', 'mes', false);
    assert.ok(texto.startsWith('PERGUNTA: Onde gasto mais?'));
    assert.ok(texto.includes('receitas R$ 3.000,00; despesas fixas R$ 1.000,00; despesas variáveis R$ 150,50; saldo R$ 1.849,50'), texto);
    assert.ok(texto.includes('- 12/01/2026 | Ração saco grande | Pet & Cia | R$ 150,50 | cartão Nubank | A pagar'), texto);
    assert.ok(!texto.includes('Dez/2025'));
  });

  await test('documento antigo/incompleto não quebra nem gera "undefined"/"NaN"', async () => {
    const { texto } = await montar('', 'mes', true);
    assert.ok(texto.includes('- Antigo | Outros | R$ 0,00 | A pagar'), texto);
    assert.ok(!/undefined|NaN|null/.test(texto));
  });

  await test('agenda ligada a uma despesa não aparece em duplicidade', async () => {
    const { texto } = await montar('', 'mes', false);
    assert.ok(texto.includes('IPVA') && !texto.includes('Aluguel ligado'));
  });

  await test('"3 meses" atravessa a virada do ano e soma o período', async () => {
    const { texto } = await montar('', '3m', false);
    assert.ok(texto.includes('== Dez/2025 =='));
    assert.ok(texto.includes('Receitas R$ 3.000,00; despesas fixas R$ 1.900,00'), texto);
    assert.ok(texto.includes('- Casa | R$ 1.900,00'), texto);
  });

  await test('ano inclui só o ano aberto', async () => {
    const { texto } = await montar('', 'ano', false);
    assert.ok(texto.includes('Jan/2026') && !texto.includes('2025'));
  });

  await test('privacidade: nomes só com a opção marcada; plano e e-mail nunca', async () => {
    const sem = (await montar('', 'mes', false)).texto;
    const com = (await montar('', 'mes', true)).texto;
    assert.ok(!sem.includes('Ana') && com.includes('lançado por Ana'));
    for (const t of [sem, com]) assert.ok(!t.includes('Secreta') && !t.includes('@'));
  });

  await test('fluxo completo na tela: copia o texto sem alterar dados, salvar ou usar a rede', async () => {
    const pedidos = [];
    page.on('request', (r) => pedidos.push(r.url()));
    await page.evaluate(() => {
      window.__antes = JSON.stringify([DB, cartoes, categoriasCustom, users]);
      window.__saves = 0;
      const original = save; save = function () { window.__saves++; return original.apply(this, arguments); };
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copiado = t; } } });
      openModal('settings');
    });
    await page.click('text=Perguntar à minha IA');
    await page.click('#ia-sugestoes button:nth-child(2)');
    await page.selectOption('#ia-periodo', '3m');
    await page.click('#ia-copiar');
    const r = await page.evaluate(() => ({
      igual: window.__antes === JSON.stringify([DB, cartoes, categoriasCustom, users]),
      saves: window.__saves, copiado: window.__copiado,
      previa: document.getElementById('ia-texto').value, msg: document.getElementById('ia-msg').textContent,
    }));
    assert.ok(r.igual, 'os dados mudaram');
    assert.strictEqual(r.saves, 0);
    assert.strictEqual(r.copiado, r.previa);
    assert.ok(r.copiado.startsWith('PERGUNTA: O que ainda falta pagar'));
    assert.ok(r.msg.includes('Copiado'));
    assert.deepStrictEqual(pedidos, []);
  });

  await test('sem lançamentos: avisa e desativa o botão de copiar', async () => {
    await page.evaluate(() => { LISTAS.forEach((l) => (DB[l] = [])); openModal('perguntar-ia'); });
    assert.ok(await page.isDisabled('#ia-copiar'));
    assert.ok((await page.textContent('#ia-msg')).includes('Não há lançamentos'));
  });

  await page.close();
  await browser.close();
  server.close();
  process.exit(report() ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
