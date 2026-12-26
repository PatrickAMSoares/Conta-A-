#!/usr/bin/env node
/**
 * Testes do "Converse com o Conta Aí" (botão 💬): chat local que responde
 * perguntas sobre os lançamentos. É somente leitura — não altera o DB, não
 * chama save() e não usa a rede. "Hoje" é fixo em 15/03/2026 (domingo).
 */

const assert = require('assert');
const { startServer, launchBrowser, newPage, makeRunner } = require('./helpers');

async function main() {
  const server = await startServer();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await launchBrowser();
  const { test, report } = makeRunner();
  const page = await newPage(browser, baseUrl);
  // Recebe uma ou mais frases da mesma conversa e devolve a última resposta.
  const perg = (...frases) => page.evaluate((fs) => {
    const mem = {}; let r;
    fs.forEach((f) => { r = responderConversa(f, new Date(2026, 2, 15), mem); });
    return r.lancar ? 'LANCAR' : r.txt;
  }, frases);
  const tem = (txt, ...partes) => partes.forEach((p) => assert.ok(txt.includes(p), `faltou "${p}" em:\n${txt}`));
  const semP = (txt, ...partes) => partes.forEach((p) => assert.ok(!txt.includes(p), `não devia ter "${p}" em:\n${txt}`));

  await page.evaluate(() => {
    users.push({ name: 'Beto', color: '#123456' });
    cartoes.push({ id: 'c1', nome: 'Nubank', venc: 18, pagos: { '2026-02': 'x' } });
    categoriasCustom.push({ id: 'pet1', nome: 'Pet', emoji: '🐶', cor: '#ffffff' });
    const v = (id, desc, cat, valor, data, status, extra) => DB.variaveis.push({ id, desc, cat, valor, data, status, m: +data.slice(5, 7) - 1, y: +data.slice(0, 4), who: 'Ana', ...extra });
    [0, 1, 2].forEach((m) => {
      DB.ganhos.push({ id: 'g' + m, desc: 'Salário', valor: 5000, status: m < 2 ? 'Recebido' : 'A receber', m, y: 2026, who: 'Ana' });
      DB.fixas.push({ id: 'al' + m, desc: 'Aluguel', cat: 'casa', valor: 1500, venc: 10, status: 'Pago', m, y: 2026, who: 'Ana' });
      DB.fixas.push({ id: 'nf' + m, desc: 'Netflix', cat: 'outros', valor: 40, venc: 20, status: m < 2 ? 'Pago' : 'A pagar', m, y: 2026, who: 'Beto' });
      v('tv' + m, 'TV', 'compras', 100, `2026-0${m + 1}-05`, 'Pago', { parcGrupo: 'p1', parcNum: m + 1, parcTot: 10 });
    });
    v('m1', 'Feira', 'mercado', 200, '2026-02-10', 'Pago');
    v('m2', 'Atacadão', 'mercado', 300, '2026-03-12', 'Pago', { who: 'Beto' });
    v('m3', 'Padaria', 'mercado', 50, '2026-03-18', 'A pagar', { cartaoId: 'c1' });
    v('ga', 'Gasolina', 'carro', 150, '2026-03-14', 'Pago');
    v('pe', 'Ração', 'pet1', 80, '2026-03-02', 'Em atraso');
    v('fc', 'Presente', 'compras', 70, '2026-02-18', 'A pagar', { cartaoId: 'c1' }); // fatura de fev já paga
    DB.variaveis.push({ id: 'old', desc: 'Antigo', m: 2, y: 2026 }); // documento legado, incompleto
    DB.agenda.push(
      { id: 'a1', tipo: 'unica', desc: 'IPVA', valor: 700, data: '2026-03-17', pagos: {} },
      { id: 'a2', tipo: 'unica', desc: 'Aluguel na agenda', valor: 1500, data: '2026-03-10', pagos: {} });
    DB.fixas.find((x) => x.id === 'al2').agendaId = 'a2';
    DB.economias.push({ id: 'e1', tipo: 'meta', nome: 'Viagem', total: 5000, res: 1000, hist: [] });
  });

  console.log('Converse com o Conta Aí\n');

  await test('gasto por categoria, no mês atual e no mês passado', async () => {
    tem(await perg('Quanto gastei com mercado?'), 'R$ 350,00 em Mercado (Mar/2026)', 'Pago: R$ 300,00');
    tem(await perg('quanto gastei com mercado no mês passado?'), 'R$ 200,00 em Mercado (Fev/2026)');
    tem(await perg('gastos com pet em março de 2026'), 'R$ 80,00 em Pet');
  });

  await test('gasto por palavra da descrição, pessoa, cartão e período longo', async () => {
    tem(await perg('quanto gastei com gasolina?'), 'R$ 150,00', 'gasolina');
    tem(await perg('quanto o Beto gastou?'), 'R$ 340,00 por Beto');
    tem(await perg('quanto gastei no nubank?'), 'R$ 50,00 no cartão Nubank');
    tem(await perg('quanto gastei com aluguel este ano?'), 'R$ 4.500,00');
    tem(await perg('quanto gastei com aluguel nos últimos 2 meses?'), 'R$ 3.000,00');
  });

  await test('continuação da conversa mantém o assunto', async () => {
    tem(await perg('quanto gastei com mercado?', 'e no mês passado?'), 'R$ 200,00 em Mercado (Fev/2026)');
    tem(await perg('quanto gastei com mercado no mês passado?', 'e com aluguel?'), 'R$ 1.500,00', 'Fev/2026');
  });

  await test('falta pagar: fatura única, agenda sem duplicar e pagos fora', async () => {
    const r = await perg('Quanto falta pagar?');
    // Netflix 40 + Fatura 50 + Ração 80 + IPVA 700 = 870
    tem(r, 'Falta pagar R$ 870,00', 'Fatura Nubank · R$ 50,00', 'IPVA (Agenda)');
    semP(r, 'Aluguel', 'Padaria', 'meses anteriores');
  });

  await test('vencimentos e atrasos', async () => {
    const r = await perg('O que vence esta semana?');
    tem(r, '17/03 · IPVA', '18/03 · Fatura Nubank', '20/03 · Netflix', 'R$ 790,00');
    semP(r, 'Ração');
    tem(await perg('tenho conta atrasada?'), 'R$ 80,00', 'Ração');
    tem(await perg('o que vence nos próximos 2 dias?'), 'IPVA');
    await page.evaluate(() => DB.fixas.push({ id: 'lz', desc: 'Conta de luz', cat: 'casa', valor: 90, venc: 5, status: 'A pagar', m: 3, y: 2026 }));
    tem(await perg('quando vence a luz?'), '05/04 · Conta de luz');
    await page.evaluate(() => { DB.fixas = DB.fixas.filter((x) => x.id !== 'lz'); });
  });

  await test('fatura, status, receitas e metas', async () => {
    tem(await perg('qual a fatura do nubank?'), 'Nubank · Mar/2026 · R$ 50,00 · vence dia 18');
    tem(await perg('já paguei o aluguel?'), 'Aluguel · R$ 1.500,00 · Pago');
    tem(await perg('quanto falta receber?'), 'R$ 5.000,00');
    tem(await perg('quanto recebi em fevereiro?'), 'Já recebido: R$ 5.000,00');
    tem(await perg('quanto tenho guardado?'), 'R$ 1.000,00 de R$ 5.000,00 (20%)');
  });

  await test('saldo e simulação de gasto', async () => {
    // Mar: 5000 - (1500+40+100+300+50+150+80) = 2780
    tem(await perg('quanto vai sobrar?'), 'R$ 2.780,00', 'não vejo o saldo do seu banco');
    tem(await perg('posso gastar 3000?'), 'ficaria em -R$ 220,00');
  });

  await test('maiores gastos, comparação e média', async () => {
    tem(await perg('Onde gasto mais?'), 'Casa · R$ 1.500,00 · 68%');
    // Fev: 1500+40+100+200+70 = 1910; Mar: 2220
    tem(await perg('O que mudou do mês passado?'), 'Fev/2026 R$ 1.910,00 → Mar/2026 R$ 2.220,00', 'Aumentou R$ 310,00', 'em andamento');
    tem(await perg('qual a média de gastos com aluguel?'), 'Média de R$ 1.500,00', 'Só 2 meses têm');
  });

  await test('gastos repetidos ignoram parcelas', async () => {
    const r = await perg('Tenho gastos repetidos?');
    tem(r, 'Netflix', 'Aluguel');
    semP(r, 'TV');
  });

  await test('não entendeu ou não achou: diz isso, sem inventar número', async () => {
    tem(await perg('qual a capital da França?'), 'Ainda não sei responder');
    const r = await perg('quanto gastei com unicórnio?');
    tem(r, 'Não encontrei gastos com “unicórnio”');
    semP(r, 'R$');
  });

  await test('frases informais não escondem contas nem mudam o assunto', async () => {
    for (const f of ['tô devendo alguma coisa?', 'quais contas ainda não paguei?', 'tenho alguma coisa pra pagar?']) tem(await perg(f), 'R$ 870,00');
    tem(await perg('as contas estão em dia?'), 'Em atraso: R$ 80,00');
    tem(await perg('estou no vermelho?'), 'R$ 2.780,00');
    tem(await perg('paguei a netflix?'), 'Netflix · R$ 40,00 · A pagar');
    tem(await perg('quanto custou a gasolina?'), 'R$ 150,00');
  });

  await test('dois assuntos, dois meses, tipo de despesa e cartões em geral', async () => {
    tem(await perg('quanto gastei com pet e mercado?'), 'R$ 430,00');
    tem(await perg('quanto gastei com netflix e gasolina?'), 'R$ 190,00');
    tem(await perg('compara janeiro com fevereiro'), 'Jan/2026 R$ 1.640,00 → Fev/2026 R$ 1.910,00');
    tem(await perg('quais são minhas despesas fixas?'), 'R$ 1.540,00 em despesas fixas');
    tem(await perg('me mostra os gastos do cartão'), 'R$ 50,00 em cartões');
    tem(await perg('quanto gastei no fim de semana?'), 'R$ 150,00');
  });

  await test('todas as sugestões respondem, com dados e com o app vazio', async () => {
    const r = await page.evaluate(() => {
      const guarda = JSON.stringify(DB), hoje = new Date(2026, 2, 15);
      const rodar = () => CV_SUGESTOES.concat(['resumo', 'ajuda', 'como economizar?', 'fatura', 'metas', 'média', 'quanto recebi hoje?', 'quanto gastei ontem?']).map((s) => responderConversa(s, hoje, {}).txt);
      const cheio = rodar();
      LISTAS.forEach((l) => (DB[l] = []));
      const vazio = rodar();
      Object.assign(DB, JSON.parse(guarda));
      return cheio.concat(vazio);
    });
    r.forEach((t) => { assert.ok(t && !/undefined|NaN|null|Infinity|Ainda não sei/.test(t), t); });
  });

  await test('frase de lançamento é reconhecida; pergunta com número não', async () => {
    assert.strictEqual(await perg('gastei 50 no mercado'), 'LANCAR');
    assert.strictEqual(await perg('recebi 3000 de salário no pix'), 'LANCAR');
    assert.notStrictEqual(await perg('gastei quanto em 2026?'), 'LANCAR');
  });

  await test('na tela: responde sem gravar, sem rede e sem interpretar HTML', async () => {
    const pedidos = [];
    page.on('request', (r) => pedidos.push(r.url()));
    await page.evaluate(() => {
      window.__saves = 0; const o = save; save = function () { window.__saves++; return o.apply(this, arguments); };
      window.__antes = JSON.stringify([DB, cartoes, users, categoriasCustom]);
    });
    await page.click('#btn-conversa');
    await page.fill('#cv-texto', 'quanto gastei com <img src=x onerror=alert(1)>');
    await page.press('#cv-texto', 'Enter');
    await page.click('#cv-sugestoes button:first-child');
    const r = await page.evaluate(() => ({ n: document.querySelectorAll('.cv-msg').length, img: document.querySelectorAll('#cv-log img').length, saves: window.__saves, igual: window.__antes === JSON.stringify([DB, cartoes, users, categoriasCustom]) }));
    assert.deepStrictEqual(r, { n: 5, img: 0, saves: 0, igual: true });
    assert.deepStrictEqual(pedidos, []);
  });

  await test('na tela: lançamento abre o formulário preenchido, sem gravar', async () => {
    await page.fill('#cv-texto', 'gastei 50 no mercado');
    await page.press('#cv-texto', 'Enter');
    const r = await page.evaluate(() => ({ chat: document.getElementById('modal-conversa').classList.contains('open'), form: document.getElementById('modal-variaveis').classList.contains('open'), valor: document.getElementById('v-valor').value, saves: window.__saves }));
    assert.deepStrictEqual(r, { chat: false, form: true, valor: '50', saves: 0 });
  });

  await test('sair da conta apaga a conversa', async () => {
    const n = await page.evaluate(() => { resetAppState(); return document.getElementById('cv-log').children.length; });
    assert.strictEqual(n, 0);
  });

  await page.close();
  await browser.close();
  server.close();
  process.exit(report() ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
