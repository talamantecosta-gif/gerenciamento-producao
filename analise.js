/* =========================================================================
   Página "Análise por equipamento" (prefixo an-)
   Análise do dia anterior (D-1) escrita pela IA a partir do SGPA, publicada em analise.json
   (criptografado) pelo Sincronizar a partir do arquivo "analise_equipamentos_AAAA-MM-DD.json".
   Visões: Pulverizadores · Calda Pronta · Adubação · Corretivos · Pulverizador × Calda Pronta (hora a hora).
   Novos grupos de equipamentos (preparo etc.) entram como mais um item em "grupos" no arquivo
   e ganham um botão sozinhos.
   window.Analise = { iniciar(dados), definir(dados), aoEntrar(), VERSAO, ARQ }
   ========================================================================= */
window.Analise = (function () {
  'use strict';
  const VERSAO = 6, MAX_DIAS = 400, ARQ = 'analise.json';
  const FORA = new Set(['10059']); // vendidos: podem vir do SGPA, mas não aparecem no painel
  let U, D = null, S = { dia: null, ver: null, eqh: '', mo: 'h' }, montado = false;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------- estados da timeline: só três, para leitura rápida ----------
     Operando = o que o SGPA conta como produtivo na Eficiência Operacional. */
  const semAc = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const EST = [['on', 'Operando'], ['ag', 'Aguardando'], ['ps', 'Outras paradas'], ['nd', 'Sem dados']];
  const estado = o => { const t = semAc(o.op); return o.g === 'PRODUTIVA' || /^(DESLOCAMENTO|MUDANCA DE AREA|AGITANDO CALDA|REGULAGEM IMPLEMENTO)/.test(t) ? 'on' : /^(AGUARD|FALTA)/.test(t) ? 'ag' : 'ps'; };
  // o SGPA manda as operações em maiúsculas e sem acento: devolve o nome como se escreve
  const ACENTO = { aplicacao: 'aplicação', mudanca: 'mudança', area: 'área', desobstrucao: 'desobstrução', catacao: 'catação', quimica: 'química', pulverizacao: 'pulverização', agua: 'água', manutencao: 'manutenção', operacao: 'operação', calibracao: 'calibração', regulagem: 'regulagem', tpl: 'TPL', umido: 'úmido', climaticos: 'climáticos', mecanica: 'mecânica', insumos: 'insumos', inseticida: 'inseticida', inset: 'inseticida', ins: 'inseticida', aplic: 'aplicação', apl: 'aplicação', ping: 'pingente', dessecacao: 'dessecação', refeicao: 'refeição', adubacao: 'adubação', media: 'média', calcario: 'calcário', patio: 'pátio', combustivel: 'combustível', mecanico: 'mecânico', aguard: 'aguardando', lubrif: 'lubrificante', carreg: 'carregamento de', manut: 'manutenção', comput: 'computador', bordo: 'de bordo', qto: '' };
  const opNome = o => { const s = String(o || '').trim(); if (s !== s.toUpperCase()) return s; const t = s.toLowerCase().replace(/([a-zà-ú]+)\.?/g, (m, w) => w in ACENTO ? ACENTO[w] : m).trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  const h1 = v => v == null ? '—' : U.nf(v, 1) + ' h';
  const p1 = v => v == null ? '—' : U.nf(v, 1) + '%';
  const st = v => v == null ? '' : v >= 85 ? 'ok' : v >= 70 ? 'warn' : 'bad';
  const ROT = { pulverizador: 'Pulverizador', calda: 'Calda Pronta', adubacao: 'Adubação', corretivo: 'Corretivos' };

  /* ---------- dados ---------- */
  const diasAna = () => Object.keys((D && D.dias) || {}).sort();
  const dias = () => [...new Set(diasAna().concat(Object.keys((D && D.areas) || {})))].sort(); // com análise ou só com área trabalhada
  const area = () => (D && D.areas && D.areas[S.dia]) || null;
  const A = () => (D && D.dias && D.dias[S.dia]) || null;
  const semVendidos = g => { const f = l => (l || []).filter(e => !FORA.has(String(e.eq))); return { ...g, equipamentos: f(g.equipamentos), offline: f(g.offline) }; };
  const grupos = () => ((A() && A().grupos) || []).map(semVendidos);
  const visoes = () => {
    const g = grupos(), v = g.map(x => [x.id, 'Análise · ' + x.nome]);
    // o comparativo fica logo depois da Calda Pronta
    if (A() && A().cruzamento && g.some(x => x.id === 'pulv') && g.some(x => x.id === 'calda')) v.splice(v.findIndex(x => x[0] === 'calda') + 1, 0, ['cruz', 'Pulverizador × Calda Pronta']);
    return v;
  };

  const irDia = d => { S.dia = d; S.ach = null; S.eqh = ''; tudo(); };

  /* ---------- topo: filtro de data + botões ---------- */
  function pTopo() {
    const ds = dias(), el = $('#anNav');
    el.innerHTML = '';
    if (ds.length) {
      // setas pulam para o dia anterior/seguinte QUE TEM análise; o campo aceita qualquer data
      const ant = ds.filter(d => d < S.dia).pop(), prox = ds.find(d => d > S.dia);
      el.innerHTML = `<span class="an-hist">${ds.length} ${ds.length > 1 ? 'dias' : 'dia'} no histórico · desde ${U.dBRa(ds[0])}</span><div class="pv-dia"><button type="button" data-d="${ant || ''}" ${ant ? '' : 'disabled'} aria-label="Análise anterior"><i class="fa-solid fa-chevron-left"></i></button><input type="date" aria-label="Data da análise" value="${S.dia}" min="${ds[0]}" max="${ds[ds.length - 1]}"><button type="button" data-d="${prox || ''}" ${prox ? '' : 'disabled'} aria-label="Próxima análise"><i class="fa-solid fa-chevron-right"></i></button></div>`;
      el.onclick = e => { const b = e.target.closest('button[data-d]'); if (b && !b.disabled) irDia(b.dataset.d); };
      $('input', el).onchange = e => { const v = e.target.value; if (/^20\d\d-\d\d-\d\d$/.test(v)) irDia(v); else e.target.value = S.dia; };
    }
    const vs = visoes(); if (vs.length && !vs.some(v => v[0] === S.ver)) S.ver = vs[0][0]; // dia sem análise: guarda a visão escolhida
    const sg = $('#anVer'); sg.hidden = !vs.length;
    sg.innerHTML = '<span class="ind"></span>' + vs.map(([k, t]) => `<button type="button" data-v="${k}">${k === 'cruz' ? '<i class="fa-solid fa-code-compare"></i>' : ''}${U.esc(t)}</button>`).join('');
    requestAnimationFrame(() => U.mover(sg, $(`button[data-v="${S.ver}"]`, sg), true));
    sg.onclick = e => { const b = e.target.closest('button[data-v]'); if (b && b.dataset.v !== S.ver) { S.ver = b.dataset.v; S.eqh = ''; U.mover(sg, b); corpo(); } };
    const a = A();
    $('#anData').textContent = a ? `Análise de ${U.dBR(a.data)} · ${a.fonte || 'Solinftec SGPA'}` : 'Análise por equipamento';
  }

  /* ---------- cartão de resumo (texto da IA) ---------- */
  const resumoCard = (txt, tit, acao) => txt ? `<article class="an-res"><i class="fa-solid fa-clipboard-check"></i><div>${tit ? `<b>${U.esc(tit)}</b>` : ''}<p>${U.esc(txt)}</p>${acao ? `<p class="an-acao"><i class="fa-solid fa-arrow-right"></i>${U.esc(acao)}</p>` : ''}</div></article>` : '';

  /* ---------- timeline: cada hora fica com o estado que ocupou mais tempo; horas iguais seguidas viram um bloco ---------- */
  function blocos(eq, horas) {
    const por = {}, L = []; (eq.horas24 || []).forEach(x => { por[x.h] = x.ops; });
    horas.forEach(h => {
      const t = { on: 0, ag: 0, ps: 0 }, ops = por[h] || []; ops.forEach(o => { t[estado(o)] += o.h; });
      const e = ops.length ? ['ag', 'on', 'ps'].reduce((a, b) => t[b] > t[a] ? b : a) : 'nd';
      const top = ops.filter(o => estado(o) === e).sort((a, b) => b.h - a.h)[0], op = top ? top.op : '';
      const u = L[L.length - 1];
      if (u && u.e === e && (e === 'on' || e === 'nd' || u.op === op)) { u.n++; u.fim = h; } else L.push({ e, op, n: 1, ini: h, fim: h, soma: {}, prod: false });
      const b = L[L.length - 1]; ops.forEach(o => { b.soma[o.op] = (b.soma[o.op] || 0) + o.h; if (o.g === 'PRODUTIVA') b.prod = true; });
    });
    return L;
  }
  const hh = (a, b) => a === b ? a + 'h' : `${a}h–${b}h`;
  function faixa(eq, horas, mini) {
    return `<div class="an-fx${mini ? ' an-fx--mini' : ''}" style="grid-template-columns:repeat(${horas.length},minmax(0,1fr))">${blocos(eq, horas).map(b => {
      const ops = Object.entries(b.soma).sort((x, y) => y[1] - x[1]).slice(0, 5), nome = EST.find(x => x[0] === b.e)[1];
      const rot = b.e === 'on' && b.prod ? nome : opNome(b.op);
      const tip = `<b>${hh(b.ini, b.fim)} · ${nome}</b>${ops.map(([o, v]) => `<br>${U.esc(opNome(o))}: ${U.nf(v, 1)} h`).join('')}`;
      return `<span class="an-bl ${b.e}" style="grid-column:span ${b.n}" data-tip="${U.esc(tip)}">${mini || b.e === 'nd' ? '' : `<em>${U.esc(rot)}</em>`}</span>`;
    }).join('')}</div>`;
  }
  /** Horários em que a operação ocupou 15 min ou mais. */
  function quando(eq, op) {
    const hs = (eq.horas24 || []).filter(x => x.ops.some(o => o.op === op && o.h >= .25)).map(x => +x.h), L = [];
    hs.forEach(h => { const u = L[L.length - 1]; if (u && u[1] === h - 1) u[1] = h; else L.push([h, h]); });
    const z = n => String(n).padStart(2, '0'), t = L.slice(0, 3).map(([a, b]) => hh(z(a), z(b)));
    return t.join(', ') + (L.length > 3 ? '…' : '');
  }
  const faixaHoras = eqs => {
    const hs = new Set(); eqs.forEach(e => (e.horas24 || []).forEach(x => hs.add(x.h)));
    if (!hs.size) return [];
    const ns = [...hs].map(Number), a = Math.min(...ns), b = Math.max(...ns);
    return Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(2, '0'));
  };
  const eixo = horas => `<div class="an-eixo">${horas.map((h, i) => `<span>${i % 2 === 0 || horas.length < 12 ? h + 'h' : ''}</span>`).join('')}</div>`;
  const legenda = () => `<div class="an-leg">${EST.map(([k, t]) => `<span><i class="an-bl ${k}"></i>${t}</span>`).join('')}</div>`;
  /* motor ocioso em horas ou em % de TODAS as horas apontadas no dia, produtivas + improdutivas (vale para a página toda).
     Calculado aqui, a partir das horas, para valer também nos dias já publicados. */
  const pcDia = (h, tot) => h != null && tot ? 100 * h / tot : null;
  const mo = (x, tot) => S.mo === 'pct' ? p1(pcDia(x.h, tot)) : h1(x.h);
  const kpiMotor = k => U.kpi({ t: 'Motor ocioso', ic: 'fa-temperature-half', v: S.mo === 'pct' ? pcDia(k.motorParado, k.horas) : k.motorParado, dec: 1, un: S.mo === 'pct' ? '%' : 'h', sub: S.mo === 'pct' ? 'das horas do dia' : 'parado com motor ligado' });

  /* ---------- área trabalhada (SGPA · Mapa Analítico), por pulverizador e operação ---------- */
  function areaEq(eq) {
    const L = (area() || {})[eq]; if (!area()) return '';
    const tit = `<div class="an-sub"><i class="fa-solid fa-draw-polygon"></i>Área trabalhada${(L || []).some(o => o.parcial) ? '<span class="ft-tag warn" title="O SGPA ainda não terminou o cálculo deste dia">parcial</span>' : ''}</div>`;
    if (!L || !L.length) return tit + '<p class="an-ar0">Sem área calculada no dia.</p>';
    const s = k => L.reduce((t, o) => t + (o[k] || 0), 0), n2 = v => U.nf(v, 2);
    const lin = (nome, ha, so, sp, cls) => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row" title="${U.esc(nome)}">${U.esc(nome)}</th><td><b>${n2(ha)}</b></td><td>${n2(so)}</td><td>${n2(sp)}%</td></tr>`;
    return `${tit}<table class="an-ar"><thead><tr><th>Operação</th><th>Área (ha)</th><th>Sobrep. (ha)</th><th>Sobrep. (%)</th></tr></thead><tbody>${L.slice().sort((a, b) => b.ha - a.ha).map(o => lin(opNome(o.op), o.ha, o.so, o.sp)).join('')}${L.length > 1 ? lin('Total', s('ha'), s('so'), s('to') ? 100 * s('so') / s('to') : 0, 'tot') : ''}</tbody></table>`;
  }
  /* dia que só tem a área trabalhada (sem análise da IA) */
  const pSoArea = () => `<div class="an-eqs an-eqs--ar">${Object.keys(area()).filter(e => !FORA.has(e)).sort().map((e, i) => `<article class="an-eq" style="--i:${i}"><header><div><b>Pulverizador ${U.esc(e)}</b></div></header>${areaEq(e)}</article>`).join('')}</div>`;

  /* ---------- visão por grupo ---------- */
  function pGrupo(g) {
    const k = g.kpis || {}, el = $('#anCorpo');
    const kp = [
      U.kpi({ t: 'Equipamentos analisados', ic: 'fa-tractor', v: k.equip, sub: (g.offline || []).length ? `${g.offline.length} sem dados (offline?)` : 'todos com dados' }),
      U.kpi({ t: 'Horas apontadas', ic: 'fa-clock', v: k.horas, dec: 1, un: 'h', sub: 'soma dos equipamentos' }),
      U.kpi({ t: '% Produtiva', ic: 'fa-seedling', v: k.produtiva, dec: 1, un: '%', bar: (k.produtiva || 0) / 100, sub: 'grupo Produtiva' }),
      U.kpi({ t: g.id === 'corr' ? 'Aguardando carregamento' : 'Aguardando insumos', ic: 'fa-box-open', v: (k.aguardInsumos || {}).h, dec: 1, un: 'h', st: (k.aguardInsumos || {}).pct >= 10 ? 'bad' : '', sub: `${p1((k.aguardInsumos || {}).pct)} das horas` }),
      U.kpi({ t: 'Eficiência Operacional', ic: 'fa-gauge-high', v: k.efOp, dec: 1, un: '%', bar: (k.efOp || 0) / 100, st: k.efOp == null ? '' : k.efOp >= 60 ? 'ok' : k.efOp >= 40 ? 'warn' : 'bad', sub: 'ponderada pelas horas' }),
      U.kpi({ t: 'Eficiência do Motor', ic: 'fa-gears', v: k.efMotor, dec: 1, un: '%', bar: (k.efMotor || 0) / 100, mk: .85, st: st(k.efMotor), sub: 'referência 85%' }),
      kpiMotor(k),
      U.kpi({ t: 'Maior ofensor', ic: 'fa-triangle-exclamation', v: (g.ofensores || [])[0] ? g.ofensores[0].h : null, dec: 1, un: 'h', sub: (g.ofensores || [])[0] ? U.esc(opNome(g.ofensores[0].op)) : '' }),
    ].join('');
    const eqs = g.equipamentos || [], horas = faixaHoras(eqs);
    const maxOf = Math.max(1, ...(g.ofensores || []).map(o => o.h));
    const bar = (lbl, v, max, cor, dir) => `<div class="an-br"><span title="${U.esc(lbl)}">${U.esc(lbl)}</span><div><i style="width:${Math.min(100, v / max * 100)}%;background:${cor}"></i></div><b>${dir}</b></div>`;
    const frota = `<div class="an-fr">
      <article class="card card--flat"><header class="card__head"><div><h3>Ofensores da frota</h3></div></header>
        ${(g.ofensores || []).map(o => bar(opNome(o.op), o.h, maxOf, '#C0453B', `${U.nf(o.h, 1)} h · ${U.nf(o.pct, 1)}%`)).join('') || '<div class="ft-vazio">Sem ofensores.</div>'}</article>
      <article class="card card--flat"><header class="card__head"><div><h3>Velocidade média por operação</h3></div></header>
        ${(g.velocidade || []).map(v => bar(opNome(v.op), v.vel, Math.max(30, ...(g.velocidade || []).map(x => x.vel)), '#3D7A3A', `${U.nf(v.vel, 1)} km/h · ${U.nf(v.h, 1)} h`)).join('') || '<div class="ft-vazio">Sem velocidade.</div>'}</article>
      <article class="card card--flat" id="anMotor"></article>
    </div>`;
    const efHora = (g.efHora || []).some(x => x.v != null) ? '<article class="card card--flat an-efh" id="anEfh"></article>' : '';
    const cards = () => eqs.map((e, i) => {
      const of = e.ofensores || [], mp = e.motorParado || {};
      return `<article class="an-eq" style="--i:${i}">
        <header><div><b>${U.esc(e.nome || ROT[e.tipo] || '')} ${U.esc(e.eq)}</b>${e.titulo ? `<span class="ft-tag ${e.status || ''}">${U.esc(e.titulo)}</span>` : ''}</div><span class="an-eq__h">${h1(e.horas)}</span></header>
        ${e.analise ? `<p class="an-txt">${U.esc(e.analise)}</p>` : ''}
        ${e.acao ? `<p class="an-acao"><i class="fa-solid fa-arrow-right"></i>${U.esc(e.acao)}</p>` : ''}
        <div class="an-tb">
          <span>Eficiência Operacional</span><b class="an-d ${e.efOp == null ? '' : e.efOp >= 60 ? 'ok' : e.efOp >= 40 ? 'warn' : 'bad'}">${p1(e.efOp)}</b>
          <span>Eficiência do Motor</span><b class="an-d ${st(e.efMotor)}">${p1(e.efMotor)}</b>
          <span>Disponibilidade Manutenção</span><b class="an-d ${st(e.disp)}">${p1(e.disp)}</b>
          <span>% Produtiva</span><b>${p1(e.produtiva)}</b>
          <span>Motor ocioso</span><b>${mo(mp, e.horas)}</b>
        </div>
        ${g.id === 'pulv' ? areaEq(e.eq) : ''}
        <div class="an-sub"><i class="fa-regular fa-clock"></i>Timeline do dia</div>
        ${faixa(e, horas, true)}${eixo(horas)}
        <div class="an-sub"><i class="fa-solid fa-triangle-exclamation"></i>Ofensores</div>
        <ul class="an-of">${of.slice(0, 4).map(o => `<li><span title="${U.esc(opNome(o.op))}">${U.esc(opNome(o.op))}<em>${quando(e, o.op)}</em></span><b>${U.nf(o.h, 1)} h</b><small>${U.nf(o.pct, 1)}%</small></li>`).join('')}</ul>
        ${(e.vel || []).length ? `<div class="an-sub"><i class="fa-solid fa-gauge"></i>Velocidade média</div><div class="an-vel">${e.vel.map(v => `<span>${U.esc(opNome(v.op))} <b>${U.nf(v.vel, 1)} km/h</b></span>`).join('')}</div>` : ''}
        ${(mp.ops || []).length ? `<div class="an-sub"><i class="fa-solid fa-temperature-half"></i>Motor ocioso por operação</div><div class="an-vel">${mp.ops.map(o => `<span>${U.esc(opNome(o.op))} <b>${mo(o, e.horas)}</b></span>`).join('')}</div>` : ''}
      </article>`;
    }).join('') + (g.offline || []).map(o => `<article class="an-eq an-eq--off"><header><div><b>${U.esc(o.nome || ROT[g.tipo] || '')} ${U.esc(o.eq)}</b><span class="ft-tag">Possivelmente offline</span></div></header><p class="an-txt">Fora da análise: ${U.esc(o.motivo)}. Verificar a conexão, caso tenha operado.</p>${g.id === 'pulv' && (area() || {})[o.eq] ? areaEq(o.eq) : ''}</article>`).join('');
    el.innerHTML = `${resumoCard(g.resumo, g.titulo, g.acao)}
      <div class="ft-k8 an-k" id="anKpis">${kp}</div>
      ${frota}${efHora}
      <div class="section__head an-sh"><h2><i class="fa-solid fa-list-check"></i>Análise por equipamento</h2><span class="pz-sub">${eqs.length} com dados${(g.offline || []).length ? ` · ${g.offline.length} sem dados` : ''}</span></div>
      ${legenda()}
      <div class="an-eqs">${cards()}</div>`;
    U.cascata($('#anKpis')); U.animar($('#anKpis')); U.cascata($('.an-eqs', el));
    pMotor(g, bar, () => { $('.an-eqs', el).innerHTML = cards(); const n = document.createElement('div'); n.innerHTML = kpiMotor(k); const v = $('#anKpis').children[6]; n.firstElementChild.style.setProperty('--i', 0); v.replaceWith(n.firstElementChild); U.animar($('#anKpis').children[6]); });
    if (efHora) pEfHora(g);
  }

  /* ---------- motor ocioso: horas ⇄ % ---------- */
  function pMotor(g, bar, mudou) {
    const el = $('#anMotor'), L = g.motorParado || [], pc = S.mo === 'pct', tot = (g.kpis || {}).horas, max = Math.max(.1, ...L.map(m => m.h || 0));
    el.innerHTML = `<header class="card__head"><div><h3>Motor ocioso</h3></div><div class="pv-seg an-mini" role="group" aria-label="Unidade do motor ocioso"><span class="ind"></span><button type="button" data-mo="h">Horas</button><button type="button" data-mo="pct" title="Motor ocioso ÷ todas as horas do dia (produtivas + improdutivas)">%</button></div></header>
      ${L.map(m => bar(opNome(m.op), m.h || 0, max, '#C98F00', mo(m, tot))).join('') || '<div class="ft-vazio">Sem motor ocioso.</div>'}`;
    const sg = $('.an-mini', el); requestAnimationFrame(() => U.mover(sg, $(`[data-mo="${S.mo}"]`, sg), true));
    sg.onclick = e => { const b = e.target.closest('[data-mo]'); if (b && b.dataset.mo !== S.mo) { S.mo = b.dataset.mo; pMotor(g, bar, mudou); mudou(); } };
  }

  /* ---------- eficiência por hora: frota ou um equipamento ---------- */
  function pEfHora(g) {
    const el = $('#anEfh'), eqs = g.equipamentos || [], q = eqs.find(e => e.eq === S.eqh); if (!q) S.eqh = '';
    const por = {}; ((q || g).efHora || []).forEach(x => { por[x.h] = x.v; });
    const horas = (g.efHora || []).map(x => x.h), ops = {}; if (q) (q.horas24 || []).forEach(x => { ops[x.h] = x.ops; });
    el.innerHTML = `<header class="card__head"><div><h3>Eficiência Operacional por hora</h3></div></header>
      <div class="an-chips" role="group" aria-label="Escolher a frota">${[['', 'Todos']].concat(eqs.map(e => [e.eq, e.eq])).map(([k, t]) => `<button type="button" data-eq="${k}" aria-pressed="${S.eqh === k}">${t}</button>`).join('')}</div>
      ${q && !(q.efHora || []).length ? '<div class="ft-vazio">Este dia foi gerado sem a eficiência por hora de cada equipamento.</div>' : `<div class="an-efh__b">${horas.map(h => { const v = por[h] == null ? null : por[h];
        const tip = `<b>${h}h · ${v == null ? 'sem eficiência apurada' : p1(v)}</b>${(ops[h] || []).slice().sort((a, b) => b.h - a.h).slice(0, 4).map(o => `<br>${U.esc(opNome(o.op))}: ${U.nf(o.h, 1)} h`).join('')}`;
        return `<span data-tip="${U.esc(tip)}"><em><b>${v == null ? '–' : U.nf(v, 0)}</b><i style="height:${v == null ? 0 : Math.max(2, v * .8)}%" class="${v == null ? '' : v < 40 ? 'bad' : v < 60 ? 'warn' : 'ok'}"></i></em><small>${h}h</small></span>`; }).join('')}</div>`}`;
    $('.an-chips', el).onclick = e => { const b = e.target.closest('[data-eq]'); if (b && b.dataset.eq !== S.eqh) { S.eqh = b.dataset.eq; pEfHora(g); } };
  }

  /* ---------- visão comparativa pulverizador × calda pronta ---------- */
  function pCruz() {
    const a = A(), cz = a.cruzamento || {}, el = $('#anCorpo');
    const gp = grupos().find(x => x.id === 'pulv'), gc = grupos().find(x => x.id === 'calda');
    const ep = gp.equipamentos || [], ec = gc.equipamentos || [], todos = ep.concat(ec), horas = faixaHoras(todos);
    const ach = cz.achados || [];
    const sel = S.ach && ach.find(x => x.id === S.ach);
    const marca = h => sel && sel.horas.includes(h);
    const linha = e => `<div class="an-gl${sel && !sel.eqs.includes(e.eq) ? ' is-apag' : ''}"><span class="an-gl__n"><b>${U.esc(e.eq)}</b><small>${U.nf(e.efOp, 0)}% ef. op.</small></span>${faixa(e, horas)}</div>`;
    const banda = `<div class="an-gl an-gl--banda"><span class="an-gl__n"></span><div class="an-fx">${horas.map(h => `<span class="an-mk${marca(h) ? ' on' : ''}"></span>`).join('')}</div></div>`;
    const NIV = { bad: ['bad', 'fa-circle-exclamation'], warn: ['warn', 'fa-triangle-exclamation'], info: ['', 'fa-circle-info'] };
    el.innerHTML = `${resumoCard(cz.resumo || a.resumo, 'O que um fazia enquanto o outro esperava')}
      <article class="card card--flat an-gantt">
        <header class="card__head"><div><h3>Timeline pulverizador × Calda Pronta</h3></div></header>
        ${legenda()}
        <div class="an-gx">
          <div class="an-gg"><div class="an-gg__t">Pulverizadores</div>${ep.map(linha).join('')}</div>
          <div class="an-gg"><div class="an-gg__t">Calda Pronta</div>${ec.map(linha).join('')}</div>
          <div class="an-gl"><span class="an-gl__n"></span>${eixo(horas)}</div>
          ${sel ? banda : ''}
        </div>
      </article>
      <div class="section__head an-sh"><h2><i class="fa-solid fa-code-compare"></i>Achados do cruzamento</h2><span class="pz-sub">${ach.length} achado(s) · regra: operação com 15 min ou mais na hora</span></div>
      <div class="an-achs">${ach.map((x, i) => { const n = NIV[x.nivel] || NIV.info; return `<button type="button" class="an-ach ${n[0]}${S.ach === x.id ? ' is-on' : ''}" data-ach="${x.id}" style="--i:${i}">
        <header><i class="fa-solid ${n[1]}"></i><b>${U.esc(x.titulo)}</b></header>
        <div class="an-ach__h">${x.faixas.map(f => `<span>${f}</span>`).join('')}<small>${x.horas.length} h</small></div>
        ${x.texto ? `<p>${U.esc(x.texto)}</p>` : ''}
        ${(x.contexto || []).length ? `<p class="an-ach__c">Pulverizadores nesses horários: ${x.contexto.map(o => U.esc(opNome(o))).join(', ')}</p>` : ''}
        <p class="an-ach__e">${x.eqs.map(e => `<span>${U.esc(e)}</span>`).join('')}</p>
        ${x.acao ? `<p class="an-acao"><i class="fa-solid fa-arrow-right"></i>${U.esc(x.acao)}</p>` : ''}
      </button>`; }).join('') || '<div class="ft-vazio">Nenhum desencontro entre pulverizador e Calda Pronta no dia.</div>'}</div>`;
    U.cascata($('.an-achs', el));
    $('.an-achs', el).onclick = e => { const b = e.target.closest('[data-ach]'); if (b) { S.ach = S.ach === b.dataset.ach ? null : b.dataset.ach; pCruz(); } };
  }

  function corpo() {
    const el = $('#anCorpo'), a = A();
    $('#anResGeral').innerHTML = '';
    if (!a && dias().length) {
      const ds = diasAna(), ant = ds.filter(d => d < S.dia).pop(), prox = ds.find(d => d > S.dia);
      el.innerHTML = `${area() ? pSoArea() : ''}<div class="ft-vazio">Não há análise publicada em ${U.dBRa(S.dia)}.<div class="an-perto">${[ant, prox].filter(Boolean).map(d => `<button type="button" data-d="${d}">Ver ${U.dBRa(d)}</button>`).join('')}</div></div>`;
      $('.an-perto', el).onclick = e => { const b = e.target.closest('button[data-d]'); if (b) irDia(b.dataset.d); };
      return;
    }
    if (!a) { el.innerHTML = '<div class="ft-vazio">Ainda não há análise publicada. A IA grava o arquivo da análise do dia anterior na pasta; use “Sincronizar pasta”.</div>'; return; }
    if (S.ver === 'cruz') return pCruz();
    const g = grupos().find(x => x.id === S.ver);
    if (g) pGrupo(g); else el.innerHTML = '<div class="ft-vazio">Sem dados para esta visão.</div>';
  }
  /* "Atualizado …" do topo: nesta página, a hora da última publicação da análise; nas outras, a da própria página */
  let naPag = false, chipAnt = null;
  function chip() {
    const c = $('#ftChip span'); if (!c) return;
    if (naPag && D && D.geradoEm) { if (chipAnt == null) chipAnt = c.textContent; c.textContent = 'Atualizado ' + new Date(D.geradoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
    else if (!naPag && chipAnt != null) { c.textContent = chipAnt; chipAnt = null; }
  }
  function tudo() { if (!D || !U) return; if (!S.dia) S.dia = diasAna().pop() || dias().pop() || null; pTopo(); corpo(); chip(); }

  function montar() { U = Fertirrigacao.util; tudo(); montado = true; if (window.Pulverizacao && Pulverizacao.resumo) Pulverizacao.resumo(); }
  if (window.Layout) {
    const ant = Layout.aoEntrar;
    Layout.aoEntrar = pg => { if (typeof ant === 'function') ant(pg); naPag = pg.dataset.p === 'ana'; if (naPag) aoEntrar(); else chip(); };
  }
  function aoEntrar() { if (D && montado) tudo(); }
  async function iniciar(dados) {
    if (!window.Fertirrigacao || !Fertirrigacao.util) return;
    if (dados) { D = dados; return montar(); }
    try { const r = await fetch(ARQ, { cache: 'no-store' }); if (r.ok) D = await desempacotar((await Acesso.readJson(await r.json())).data); } catch (e) { /* ainda sem arquivo */ }
    D = D || { dias: {} }; montar();
  }
  function definir(dados) { D = dados; S.dia = null; S.ach = null; montar(); } // abre no dia mais recente

  /* ---------- junta o arquivo novo ao histórico publicado (usado pelo Sincronizar) ---------- */
  /* O dia pode vir em mais de um arquivo (pulverizadores/calda numa pasta, adubação/corretivos em outra):
     a junção é por grupo, e em cada grupo vale a versão gerada por último. */
  const ORDEM = ['pulv', 'calda', 'adub', 'corr'];
  const ver = (dia, g) => Date.parse((g && g.geradoEm) || (dia && dia.geradoEm) || 0) || 0;
  const jaTem = (h, a) => { const dia = h && h.dias && h.dias[a && a.data]; return !!dia && (a.grupos || []).every(g => { const x = (dia.grupos || []).find(y => y.id === g.id); return x && ver(dia, x) >= ver(a, g); }); };
  function mesclar(anterior, novo) {
    if (!novo || !/^\d{4}-\d{2}-\d{2}$/.test(String(novo.data || '')) || !Array.isArray(novo.grupos)) throw new Error('arquivo de análise sem "data" ou sem "grupos"');
    const d = Object.assign({}, (anterior && anterior.dias) || {});
    const dia = d[novo.data], G = {};
    ((dia && dia.grupos) || []).forEach(g => { G[g.id] = { ...g, geradoEm: g.geradoEm || dia.geradoEm }; });
    let cz = dia && dia.cruzamento;
    novo.grupos.forEach(g => { if (!G[g.id] || ver(novo, g) >= ver(dia, G[g.id])) { G[g.id] = { ...g, geradoEm: g.geradoEm || novo.geradoEm }; if (g.id === 'pulv' && novo.cruzamento) cz = novo.cruzamento; } });
    const pos = x => { const i = ORDEM.indexOf(x.id); return i < 0 ? 99 : i; };
    d[novo.data] = { ...(dia || {}), ...novo, geradoEm: dia && ver(dia) > ver(novo) ? dia.geradoEm : novo.geradoEm, grupos: Object.values(G).sort((a, b) => pos(a) - pos(b)), cruzamento: cz };
    const ks = Object.keys(d).sort(); while (ks.length > MAX_DIAS) delete d[ks.shift()];
    return { versao: VERSAO, geradoEm: new Date().toISOString(), dias: d, areas: (anterior && anterior.areas) || {} };
  }

  /* ---------- área trabalhada: area_trabalhada_historico.csv (separador ; e decimal com vírgula) ----------
     Aceita data 2026-12-21 ou 21/12/2026 (o Excel troca ao salvar) e linha repetida (vale a coletada por último). */
  function lerArea(txt) {
    const n = semAc, L = String(txt || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split(';').map(c => c.replace(/^\s*"?|"?\s*$/g, '')));
    const h = (L.shift() || []).map(n), col = rx => h.findIndex(x => rx.test(x));
    const C = { d: col(/^DATA$/), f: col(/^FROTA/), o: col(/^OPERACAO/), ha: col(/^AREA TRABALHADA/), to: col(/^AREA OPERACIONAL/), so: col(/^SOBREPOSICAO.*HA/), sp: col(/^SOBREPOSICAO.*%/), st: col(/^STATUS/), co: col(/^COLETADO/) };
    if (['d', 'f', 'o', 'ha', 'so', 'sp'].some(k => C[k] < 0)) throw new Error('colunas diferentes do esperado');
    const dt = s => { let m = /^(\d{4})-(\d\d)-(\d\d)(.*)$/.exec(s); if (m) return [m[1] + '-' + m[2] + '-' + m[3], m[4]]; m = /^(\d\d?)\/(\d\d?)\/(\d{4})(.*)$/.exec(s); return m ? [`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, m[4]] : null; };
    const num = s => { const v = parseFloat(/,/.test(s) ? String(s).replace(/\./g, '').replace(',', '.') : s); return isFinite(v) ? v : 0; };
    const out = {}, visto = {};
    L.forEach(r => {
      const d = dt(r[C.d] || ''), eq = r[C.f], ha = num(r[C.ha]); if (!d || !/^\d+$/.test(eq || '') || FORA.has(eq) || !(ha > 0)) return;
      const op = r[C.o].replace(/^\d+\s*-\s*/, '').trim(), k = [d[0], eq, r[C.o]].join('|'), co = (dt(r[C.co] || '') || []).join('');
      if (visto[k] && visto[k].co > co) return;
      const it = { op, ha, to: C.to < 0 ? 0 : num(r[C.to]), so: num(r[C.so]), sp: num(r[C.sp]) }; if (/parcial/i.test(r[C.st] || '')) it.parcial = true;
      const l = ((out[d[0]] = out[d[0]] || {})[eq] = out[d[0]][eq] || []);
      if (visto[k]) l[visto[k].i] = it; else l.push(it);
      visto[k] = { co, i: visto[k] ? visto[k].i : l.length - 1 };
    });
    return out;
  }
  /** Junta a área ao histórico: o dia que está na planilha substitui o publicado; os outros ficam. Devolve os dias alterados. */
  function juntarArea(h, areas) {
    const ant = h.areas || {}, mud = Object.keys(areas).filter(d => JSON.stringify(ant[d]) !== JSON.stringify(areas[d])).sort();
    if (mud.length) { h.areas = { ...ant, ...areas }; const ks = Object.keys(h.areas).sort(); while (ks.length > MAX_DIAS) delete h.areas[ks.shift()]; h.geradoEm = new Date().toISOString(); }
    return mud;
  }
  /* O histórico é compactado (gzip) antes de criptografar: um dia ocupa ~5 KB em vez de ~27 KB. */
  const passa = async (bytes, f) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(f)).arrayBuffer());
  async function empacotar(d) {
    const { dias: ds, ...resto } = d, b = await passa(new TextEncoder().encode(JSON.stringify(ds)), new CompressionStream('gzip'));
    let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192));
    return { ...resto, z: btoa(t) };
  }
  async function desempacotar(d) {
    if (!d || !d.z) return d; // formato antigo, sem compactar
    const { z, ...resto } = d, b = await passa(Uint8Array.from(atob(z), c => c.charCodeAt(0)), new DecompressionStream('gzip'));
    return { ...resto, dias: JSON.parse(new TextDecoder().decode(b)) };
  }
  return { iniciar, definir, aoEntrar, mesclar, jaTem, lerArea, juntarArea, empacotar, desempacotar, VERSAO, ARQ, get dados() { return D; } };
})();
