/* =========================================================================
   Leitor da planilha "Acompanhamento 2026.xlsm" (Fertirrigação Localizada)
   -------------------------------------------------------------------------
   Lê só as abas usadas no painel: PAINEL, DIMENSIONAMENTO DIÁRIO,
   FECHAMENTO DE TURNO, PRODUÇÃO TURNO e BASE DE DADOS.
   Roda no navegador (botão Sincronizar) e no Node (testes), com SheetJS.
   FertPlanilha.ler(XLSX, arrayBuffer)  → dados do painel
   FertPlanilha.mesclar(anterior, novo) → mantém o histórico de cotas, do
   PAINEL e do fechamento, dia a dia (a planilha guarda só o dia atual).
   ========================================================================= */
(function (root) {
  'use strict';
  const VERSAO = 4;
  const FRENTES = ['F3', 'F4', 'F5', 'F6'];

  const semAc = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const iso = d => {
    if (d instanceof Date && !isNaN(d)) { const z = new Date(d.getTime() + 12 * 3600e3); return z.toISOString().slice(0, 10); }
    if (typeof d === 'number' && d > 30000 && d < 80000) { const z = new Date(Date.UTC(1899, 11, 30) + Math.round(d) * 864e5); return z.toISOString().slice(0, 10); }
    return null;
  };
  const num = v => {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    const s = String(v).trim().replace(/\s/g, '');
    if (!/^-?[\d.,]+$/.test(s)) return null;
    const n = parseFloat(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
    return isFinite(n) ? n : null;
  };
  const frac = v => { let n = num(v); if (n == null) return null; if (n > 1.5) n /= 100; return n >= 0 && n <= 1 ? n : null; };
  /** "FAZ DO CAFÉ" → "Faz. do Café" */
  const titulo = t => t.replace(/^FAZ(ENDA)?\.?\s+/i, 'FAZ. ').toLocaleLowerCase('pt-BR').split(' ').map((w, i) => i && /^(do|da|de|dos|das|e)$/.test(w) ? w : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1)).join(' ');
  const frente = v => { const m = String(v ?? '').match(/(\d+)/); return m ? 'F' + (+m[1]) : null; };
  const txt = v => v == null ? '' : String(v).replace(/\s+/g, ' ').trim();

  /* motivos e ofensores escritos à mão → categorias */
  const REGRAS = [
    [/clima|chuva|climat/, 'Fatores climáticos'],
    [/conectiv|offline|sinal/, 'Sem conectividade'],
    [/operador|motorista/, 'Falta de operador'],
    [/borrach|pneu/, 'Borracheiro / pneu'],
    [/mecan|manut|peca|quebr|eletric|oficina/, 'Manutenção'],
    [/abastecim/, 'Abastecimento do implemento'],
    [/insumo|vinhaca|carregamento|descarreg|calda/, 'Aguardando insumos'],
    [/mudanca/, 'Mudança de área'],
    [/refeic/, 'Refeição'],
    [/embuch|encalh|atolad/, 'Embuchamento / encalhe'],
    [/ordem|\bos\b|programa/, 'Aguardando ordens'],
    [/interdit|trajeto/, 'Trajeto interditado'],
  ];
  const motivo = t => { const s = semAc(t); if (!s || s === '0' || s === '-') return null; for (const [rx, n] of REGRAS) if (rx.test(s)) return n; return 'Outros'; };

  /* ---------- acesso às abas ---------- */
  const aba = (wb, nome) => { const k = wb.SheetNames.find(n => semAc(n) === semAc(nome)); return k ? wb.Sheets[k] : null; };
  const cel = (ws, a) => { const c = ws && ws[a]; return c ? (c.v instanceof Date ? c.v : c.v) : null; };

  /* ---------- cor vermelha da fonte (equipamento em manutenção) ---------- */
  const dec = u8 => (typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8').decode(u8) : Buffer.from(u8).toString('utf8'));
  const arquivo = (cfb, caminho) => { const i = cfb.FullPaths.findIndex(p => p.replace(/\\/g, '/').toLowerCase().endsWith('/' + caminho.toLowerCase()) || p.toLowerCase() === caminho.toLowerCase()); return i >= 0 && cfb.FileIndex[i].content ? dec(cfb.FileIndex[i].content) : ''; };
  const ehVermelho = xml => { const m = /<color[^>]*rgb="([0-9A-Fa-f]{6,8})"/.exec(xml || ''); if (!m) return false; const h = m[1].slice(-6), r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16); return r >= 0xB0 && g <= 0x50 && b <= 0x50; };
  function coresAba(XLSX, buf, nomeAba) {
    try {
      const cfb = XLSX.CFB.read(buf instanceof Uint8Array ? buf : new Uint8Array(buf), { type: 'array' });
      const wbx = arquivo(cfb, 'xl/workbook.xml'), rels = arquivo(cfb, 'xl/_rels/workbook.xml.rels');
      const sh = [...wbx.matchAll(/<sheet\b[^>]*>/g)].map(m => ({ nome: (/name="([^"]*)"/.exec(m[0]) || [])[1], rid: (/r:id="([^"]*)"/.exec(m[0]) || [])[1] }))
        .find(s => semAc(s.nome.replace(/&amp;/g, '&')) === semAc(nomeAba));
      if (!sh) return {};
      const alvo = (new RegExp(`<Relationship[^>]*Id="${sh.rid}"[^>]*Target="([^"]*)"`).exec(rels) || new RegExp(`<Relationship[^>]*Target="([^"]*)"[^>]*Id="${sh.rid}"`).exec(rels) || [])[1];
      if (!alvo) return {};
      const xml = arquivo(cfb, 'xl/' + alvo.replace(/^\/?xl\//, ''));
      const st = arquivo(cfb, 'xl/styles.xml');
      const fontes = ((/<fonts[^>]*>([\s\S]*?)<\/fonts>/.exec(st) || [])[1] || '').match(/<font\b[\s\S]*?<\/font>|<font\/>/g) || [];
      const xfs = (((/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st) || [])[1] || '').match(/<xf\b[^>]*\/?>/g) || []).map(x => +((/fontId="(\d+)"/.exec(x) || [])[1] || 0));
      const ss = ((arquivo(cfb, 'xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g)) || []);
      const out = {};
      for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const [, ref, at, corpo = ''] = m;
        const s = +((/\bs="(\d+)"/.exec(at) || [])[1] || 0);
        const inteira = ehVermelho(fontes[xfs[s]]);
        let partes = [];
        if (/t="s"/.test(at)) {
          const si = ss[+((/<v>(\d+)<\/v>/.exec(corpo) || [])[1])] || '';
          partes = (si.match(/<r>[\s\S]*?<\/r>/g) || []).filter(r => ehVermelho(r)).map(r => ((/<t[^>]*>([\s\S]*?)<\/t>/.exec(r) || [])[1] || ''));
        }
        if (inteira || partes.length) out[ref] = { inteira, partes };
      }
      return out;
    } catch (e) { return {}; }
  }

  /* ---------- PAINEL ---------- */
  const COL_PAINEL = { F3: ['B', 'C'], F4: ['E', 'F'], F5: ['H', 'I'], F6: ['K', 'L'] };
  function equipamento(s, cor) {
    const t = txt(s); if (!t) return null;
    const verm = c => !!cor && (cor.inteira || cor.partes.some(p => p.includes(c)));
    const ap = /(TRATOR|GRUNNER)\s*-\s*(\d+)\s*\(\s*(\d+)\s*\)/i.exec(t);
    if (ap) return { tipo: 'aplicador', modelo: ap[1][0] + ap[1].slice(1).toLowerCase(), frota: ap[2], implemento: ap[3], alerta: verm(ap[2]) || verm(ap[3]), alertas: [ap[2], ap[3]].filter(verm) };
    const cods = t.match(/\d{5,6}/g) || [];
    if (!cods.length) return { tipo: 'nota', texto: t };
    const cav = cods[0].startsWith('3') ? cods[0] : null;
    const trelas = cav ? cods.slice(1) : cods;
    return { tipo: 'conjunto', cavalo: cav, trelas, alerta: cods.some(verm), alertas: cods.filter(verm) };
  }
  /* Os campos são achados pelo rótulo da coluna da esquerda (Lâmina, Velocidade…),
     não pelo número da linha: se a planilha ganhar uma linha nova, nada escorrega. */
  const ROTULOS = [
    ['lamina', /^lamina/], ['velocidade', /^velocidade/], ['bateVolta', /^bate.?volta/], ['carregamento', /^carregamento/],
    ['raio', /^raio/], ['os', /^o\.?s\.?$|^ordem/], ['talhoes', /^talh/], ['necCaminhoes', /^necessidade|^nec\.? ?caminh/], ['operacao', /^operac/],
  ];
  const kmNum = v => { if (typeof v === 'number') return v; const m = String(v ?? '').match(/-?\d+(?:[.,]\d+)?/); return m ? num(m[0]) : null; };
  function lerPainel(ws, cores) {
    const out = {};
    const ref = XLSX_ref(ws);
    FRENTES.forEach(f => {
      const [a, b] = COL_PAINEL[f];
      const rot = r => semAc(cel(ws, a + r));
      const linha = {};
      let rEquip = null, rObs = null, rTit = null;
      for (let r = 1; r <= Math.min(ref, 80); r++) {
        const t = rot(r);
        if (!t) continue;
        if (rTit == null && /^frente\s*\d/.test(t)) rTit = r;
        if (rEquip == null && /^equipamento/.test(semAc(cel(ws, 'B' + r)))) rEquip = r;
        if (rObs == null && /^observ/.test(t)) rObs = r;
        const k = ROTULOS.find(([, rx]) => rx.test(t));
        if (k && linha[k[0]] == null) linha[k[0]] = r;
      }
      /* linha do bate-volta: às vezes o rótulo é trocado pelo cavalo (ex.: 30157 | 50335/50337) */
      if (linha.bateVolta == null && linha.velocidade != null && linha.carregamento === linha.velocidade + 2) linha.bateVolta = linha.velocidade + 1;
      const v = k => linha[k] == null ? null : cel(ws, b + linha[k]);
      let bv = null, bvTrelas = null;
      if (linha.bateVolta != null) {
        const lab = cel(ws, a + linha.bateVolta), val = txt(v('bateVolta'));
        if (/^bate.?volta/.test(semAc(lab))) bv = val && val !== '0' && semAc(val) !== 'nao' ? val : null;
        else { bv = txt(lab) || null; bvTrelas = val && val !== '0' ? val : null; }
      }
      const rCod = linha.lamina != null ? linha.lamina - 1 : (rTit != null ? rTit + 1 : 5);
      const eq = [];
      const r0 = rEquip != null ? rEquip + 1 : rCod + 12, r1 = rObs != null ? rObs - 1 : r0 + 9;
      for (let r = r0; r <= r1; r++) { const e = equipamento(cel(ws, a + r), cores[a + r]); if (e) eq.push(e); }
      out[f] = {
        codigo: txt(cel(ws, a + rCod)), fazenda: titulo(txt(cel(ws, b + rCod))),
        lamina: num(v('lamina')), velocidade: num(v('velocidade')), bateVolta: bv, bateVoltaTrelas: bvTrelas,
        carregamento: txt(v('carregamento')) || null, raio: kmNum(v('raio')), os: txt(v('os')) || null, talhoes: txt(v('talhoes')) || null,
        necCaminhoes: num(v('necCaminhoes')), operacao: txt(v('operacao')) || null,
        aplicadores: eq.filter(e => e.tipo === 'aplicador'), conjuntos: eq.filter(e => e.tipo === 'conjunto'), notas: eq.filter(e => e.tipo === 'nota').map(e => e.texto),
      };
    });
    return out;
  }
  const XLSX_ref = ws => { const m = /:[A-Z]+(\d+)$/.exec((ws && ws['!ref']) || ''); return m ? +m[1] : 60; };

  /* ---------- DIMENSIONAMENTO DIÁRIO (só a cota do dia) ---------- */
  function lerCota(ws) {
    const esq = { F3: 'B', F4: 'C', F5: 'D', F6: 'E' }, dir = { F3: 'H', F4: 'I', F5: 'J', F6: 'K' };
    const fr = {};
    FRENTES.forEach(f => {
      const a = esq[f], b = dir[f], n = c => num(cel(ws, c));
      const frotaTotal = n(b + 27) || 0, bateVolta = n(b + 18) || 0;
      fr[f] = {
        lamina: n(a + 4), potencial: n(a + 20), possivel: n(a + 21),
        necFrota: n(b + 26), frotaTotal, bateVolta, ncConjuntos: n(b + 29), conjuntosTem: frotaTotal + bateVolta,
        raio: n(b + 11), frotaOperando: n(b + 17),
      };
    });
    return { data: iso(cel(ws, 'A3')), frentes: fr };
  }

  /* ---------- FECHAMENTO DE TURNO (dados digitados no fechamento) ---------- */
  function lerFechamento(ws) {
    const linhas = { A: 8, B: 10, C: 12 }, taxa = { F3: 'E', F4: 'F', F5: 'G', F6: 'H' }, dim = { F3: 'I', F4: 'J', F5: 'K', F6: 'L' };
    const turnos = {};
    Object.entries(linhas).forEach(([t, r]) => { turnos[t] = { aplicadores: num(cel(ws, 'C' + r)), caminhoes: num(cel(ws, 'D' + r)), taxa: Object.fromEntries(FRENTES.map(f => [f, num(cel(ws, taxa[f] + r))])) }; });
    return { data: iso(cel(ws, 'AB3')), dimensionado: Object.fromEntries(FRENTES.map(f => [f, num(cel(ws, dim[f] + 16))])), turnos, observacao: txt(cel(ws, 'C20')) || null };
  }

  /* ---------- PRODUÇÃO TURNO ---------- */
  function lerProducao(ws, XLSX) {
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], d = iso(r[0]); if (!d || !r[2]) continue;
      const bruto = r[6], obs = txt(r[7]);
      const traco = typeof bruto === 'string' && bruto.trim() === '-';
      const ha = traco ? 0 : num(bruto);
      const semProd = traco || ha === 0;
      out.push({
        d, t: txt(r[1]).toUpperCase(), f: frente(r[2]), eq: num(r[3]), cod: num(r[4]),
        faz: txt(r[5]), ha: ha == null ? 0 : Math.round(ha * 100) / 100, semProd,
        motivo: semProd ? (motivo(obs) || 'Não informado') : null, obs: obs && obs !== '0' ? obs : null,
      });
    }
    return out;
  }

  /* ---------- BASE DE DADOS (SGPA) ---------- */
  function lerSgpa(ws, XLSX) {
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], d = iso(r[0]); if (!d || !r[1]) continue;
      const of = []; txt(r[10]).replace(/\(\s*\d+[.,]?\d*\s*%\s*\)/g, '').split('/').forEach(p => { const m = motivo(p); if (m && !of.includes(m)) of.push(m); });
      const vel = num(r[7]);
      out.push({ d, f: frente(r[1]), t: txt(r[2]).toUpperCase(), prod: frac(r[3]), manut: frac(r[4]), ins: frac(r[5]), motor: frac(r[6]), vel: vel > 0 && vel <= 15 ? vel : null, pil: frac(r[8]), ofTxt: txt(r[10]), of });
    }
    return out;
  }

  /** Planilha "Fechamento Turno.xlsm", aba BASE DE DADOS APLICADORES (preenchida automática do SGPA).
      Mesmas colunas da antiga BASE DE DADOS do Acompanhamento + Eficiência Operacional (coluna H);
      os ofensores vêm com o % de cada um ("Aguardando mecânico (44%) / …"). */
  const SG_KEY = s => s.d + '|' + s.f + '|' + s.t;
  function lerFTurno(XLSX, buf) {
    const wb = XLSX.read(buf instanceof Uint8Array ? buf : new Uint8Array(buf), { type: 'array', cellDates: true });
    const ws = aba(wb, 'BASE DE DADOS APLICADORES');
    if (!ws) throw new Error('A planilha Fechamento Turno não tem a aba BASE DE DADOS APLICADORES');
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const cab = (rows[0] || []).map(semAc), col = (rx, pad) => { const i = cab.findIndex(c => rx.test(c)); return i >= 0 ? i : pad; };
    const C = { d: col(/^data/, 0), f: col(/^frente/, 1), t: col(/^turno/, 2), prod: col(/^produtiv/, 3), manut: col(/^manut/, 4), ins: col(/insumo/, 5), motor: col(/motor/, 6), efop: col(/operacional/, 7), vel: col(/^velocid/, 8), pil: col(/piloto/, 9), of: col(/^ofensor/, 10) };
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], d = iso(r[C.d]); if (!d || !r[C.f]) continue;
      const of = []; txt(r[C.of]).replace(/\(\s*\d+[.,]?\d*\s*%\s*\)/g, '').split('/').forEach(p => { const m = motivo(p); if (m && !of.includes(m)) of.push(m); });
      const vel = num(r[C.vel]);
      out.push({ d, f: frente(r[C.f]), t: txt(r[C.t]).toUpperCase(), prod: frac(r[C.prod]), manut: frac(r[C.manut]), ins: frac(r[C.ins]), motor: frac(r[C.motor]), efop: frac(r[C.efop]), vel: vel > 0 && vel <= 15 ? vel : null, pil: frac(r[C.pil]), ofTxt: txt(r[C.of]), of, fonte: 'ft' });
    }
    return out;
  }
  /** junta listas de turnos SGPA: a que vem depois vence no mesmo dia/frente/turno */
  const juntaSg = (...ls) => { const m = new Map(); ls.forEach(l => (l || []).forEach(s => m.set(SG_KEY(s), s))); return [...m.values()].sort((a, b) => a.d.localeCompare(b.d) || a.f.localeCompare(b.f) || a.t.localeCompare(b.t)); };

  /** Cota do dia por frente: planilha "Dimensionamento diário.xlsx", aba DIMENSIONAMENTO DIÁRIO
      (mesmo layout da aba de mesmo nome do Acompanhamento 2026, que deixou de ser usada para a cota). */
  function lerDim(XLSX, buf) {
    const wb = XLSX.read(buf instanceof Uint8Array ? buf : new Uint8Array(buf), { type: 'array', cellDates: true });
    const ws = aba(wb, 'DIMENSIONAMENTO DIÁRIO');
    if (!ws) throw new Error('A planilha de dimensionamento não tem a aba DIMENSIONAMENTO DIÁRIO');
    const c = lerCota(ws);
    if (!c.data) throw new Error('A aba DIMENSIONAMENTO DIÁRIO está sem a data (célula A3)');
    return { ...c, origem: 'Dimensionamento diário' };
  }

  /** dimBuf: planilha "Dimensionamento diário" (de onde vem a cota). Sem ela, a cota fica de fora. */
  function ler(XLSX, buf, dimBuf, ftBuf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const wb = XLSX.read(u8, { type: 'array', cellDates: true });
    const falta = ['PAINEL', 'FECHAMENTO DE TURNO', 'PRODUÇÃO TURNO'].filter(n => !aba(wb, n));
    if (falta.length) throw new Error('A planilha não tem as abas: ' + falta.join(', '));
    const cores = coresAba(XLSX, u8, 'PAINEL');
    const cota = dimBuf ? lerDim(XLSX, dimBuf) : { data: null, frentes: {} };
    const fech = lerFechamento(aba(wb, 'FECHAMENTO DE TURNO'));
    // data do PAINEL: a célula A3 da aba DIMENSIONAMENTO DIÁRIO do próprio Acompanhamento (como antes); senão a da cota
    const dAc = aba(wb, 'DIMENSIONAMENTO DIÁRIO') ? iso(cel(aba(wb, 'DIMENSIONAMENTO DIÁRIO'), 'A3')) : null;
    const painel = { data: dAc || cota.data || (fech && fech.data) || null, frentes: lerPainel(aba(wb, 'PAINEL'), cores) };
    const novo = {
      versao: VERSAO, geradoEm: new Date().toISOString(), frentes: FRENTES.slice(),
      painel, cota, fechamento: fech,
      producao: lerProducao(aba(wb, 'PRODUÇÃO TURNO'), XLSX), // variáveis online: Fechamento Turno (novo) por cima da antiga BASE DE DADOS do Acompanhamento
      sgpa: juntaSg(aba(wb, 'BASE DE DADOS') ? lerSgpa(aba(wb, 'BASE DE DADOS'), XLSX) : [], ftBuf ? lerFTurno(XLSX, ftBuf) : []),
      historico: { cotas: {}, painel: {}, fechamento: {} },
    };
    return mesclar(null, novo);
  }

  /** Junta o histórico já publicado com a leitura nova (o dia da planilha substitui o mesmo dia). */
  function mesclar(anterior, novo) {
    const h = anterior && anterior.historico ? JSON.parse(JSON.stringify(anterior.historico)) : { cotas: {}, painel: {}, fechamento: {} };
    if (novo.cota && novo.cota.data) h.cotas[novo.cota.data] = { fonte: 'dimensionamento', frentes: novo.cota.frentes };
    if (novo.fechamento && novo.fechamento.data) {
      const d = novo.fechamento.data;
      if (!h.cotas[d] || h.cotas[d].fonte !== 'dimensionamento') h.cotas[d] = { fonte: 'fechamento', frentes: Object.fromEntries(FRENTES.map(f => [f, { potencial: novo.fechamento.dimensionado[f] }])) };
      h.fechamento[d] = { dimensionado: novo.fechamento.dimensionado, turnos: novo.fechamento.turnos };
    }
    if (novo.painel && novo.painel.data) h.painel[novo.painel.data] = novo.painel.frentes;
    // sem planilha de dimensionamento nesta leitura: a cota em uso continua a última gravada
    let cota = novo.cota;
    if (!cota || !cota.data) {
      const ult = Object.keys(h.cotas).filter(d => h.cotas[d].fonte === 'dimensionamento').sort().pop();
      cota = ult ? { data: ult, frentes: h.cotas[ult].frentes, origem: (anterior && anterior.cota && anterior.cota.origem) || null } : (anterior && anterior.cota) || { data: null, frentes: {} };
    }
    // histórico das variáveis online: o que já estava publicado continua; a leitura nova vence no mesmo turno
    const sgpa = juntaSg(anterior && anterior.sgpa, novo.sgpa);
    return { ...novo, cota, sgpa, historico: h };
  }

  const api = { ler, lerDim, lerFTurno, mesclar, motivo, VERSAO };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FertPlanilha = api;
})(typeof window !== 'undefined' ? window : globalThis);
