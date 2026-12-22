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
  const VERSAO = 3, MAX_DIAS = 400, ARQ = 'analise.json';
  let U, D = null, S = { dia: null, ver: null }, montado = false;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------- categorias de operação (cor da timeline) ---------- */
  const CAT = [
    ['ins', 'Aguardando insumos / carregamento', '#C62828', /AGUARDANDO (CARREGAMENTO DE )?INS/],
    ['agp', 'Aguardando pulverizador', '#E67E22', /AGUARDANDO PUL/],
    ['opr', 'Falta operador', '#C9A227', /FALTA OPERADOR/],
    ['prod', 'Em operação', '#3D7A3A', /APLICACAO|CATACAO|ADUBACAO|GRADE|APOIO|MANOBRA|DESLOCAMENTO (CARREGADO|VAZIO) CALDA/],
    ['calda', 'Carregamento e preparo', '#2A6FB0', /ABASTECIMENTO DE CALDA|CARREG(ANDO)? INS|PREPARO|AGITANDO|ABASTECIMENTO DE AGUA/],
    ['man', 'Manutenção, regulagem e bicos', '#7A4FA0', /DESOBSTRU|REGULAGEM|CALIBRANDO|LAVA|MANUT|MECAN|BORRACH/],
    ['desl', 'Deslocamento / mudança de área', '#5B9A8B', /DESLOCAMENTO|MUDANCA/],
    ['ges', 'Aguardando ordens, área ou pátio', '#8D6E63', /ORDENS|FALTA DE AREA|PATIO/],
    ['pausa', 'Refeição, abastecimento e pausas', '#B0BEC5', /REFEI|CHECK|TROCA|SEM APONT|BANHEIRO|COMBUSTIVEL/],
    ['clima', 'Fatores climáticos', '#90A4AE', /SOLO|CHUVA|CLIM|INCEND/],
  ];
  const OUTRA = ['out', 'Outras', '#D5DBD3'];
  const semAc = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const cat = op => { const t = semAc(op); return CAT.find(c => c[3].test(t)) || OUTRA; };
  // o SGPA manda as operações em maiúsculas e sem acento: devolve o nome como se escreve
  const ACENTO = { aplicacao: 'aplicação', mudanca: 'mudança', area: 'área', desobstrucao: 'desobstrução', catacao: 'catação', quimica: 'química', pulverizacao: 'pulverização', agua: 'água', manutencao: 'manutenção', operacao: 'operação', calibracao: 'calibração', regulagem: 'regulagem', tpl: 'TPL', umido: 'úmido', climaticos: 'climáticos', mecanica: 'mecânica', insumos: 'insumos', inseticida: 'inseticida', refeicao: 'refeição', adubacao: 'adubação', media: 'média', calcario: 'calcário', patio: 'pátio', combustivel: 'combustível', mecanico: 'mecânico', aguard: 'aguardando', lubrif: 'lubrificante', carreg: 'carregamento de', manut: 'manutenção', comput: 'computador', bordo: 'de bordo', qto: '' };
  const opNome = o => { const s = String(o || '').trim(); if (s !== s.toUpperCase()) return s; const t = s.toLowerCase().replace(/([a-zà-ú]+)\.?/g, (m, w) => w in ACENTO ? ACENTO[w] : m).trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  const h1 = v => v == null ? '—' : U.nf(v, 1) + ' h';
  const p1 = v => v == null ? '—' : U.nf(v, 1) + '%';
  const st = v => v == null ? '' : v >= 85 ? 'ok' : v >= 70 ? 'warn' : 'bad';
  const ROT = { pulverizador: 'Pulverizador', calda: 'Calda Pronta', adubacao: 'Adubação', corretivo: 'Corretivos' };

  /* ---------- dados ---------- */
  const dias = () => Object.keys((D && D.dias) || {}).sort();
  const A = () => (D && D.dias && D.dias[S.dia]) || null;
  const grupos = () => (A() && A().grupos) || [];
  const visoes = () => {
    const g = grupos(), v = g.map(x => [x.id, 'Análise · ' + x.nome]);
    if (A() && A().cruzamento && g.some(x => x.id === 'pulv') && g.some(x => x.id === 'calda')) v.push(['cruz', 'Pulverizador × Calda Pronta']);
    return v;
  };

  const irDia = d => { S.dia = d; S.ach = null; tudo(); };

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
    sg.onclick = e => { const b = e.target.closest('button[data-v]'); if (b && b.dataset.v !== S.ver) { S.ver = b.dataset.v; U.mover(sg, b); corpo(); } };
    const a = A();
    $('#anData').textContent = a ? `Análise de ${U.dBR(a.data)} · ${a.fonte || 'Solinftec SGPA'}` : 'Análise por equipamento';
  }

  /* ---------- cartão de resumo (texto da IA) ---------- */
  const resumoCard = (txt, tit, acao) => txt ? `<article class="an-res"><i class="fa-solid fa-clipboard-check"></i><div>${tit ? `<b>${U.esc(tit)}</b>` : ''}<p>${U.esc(txt)}</p>${acao ? `<p class="an-acao"><i class="fa-solid fa-arrow-right"></i>${U.esc(acao)}</p>` : ''}</div></article>` : '';

  /* ---------- faixa de 24 h de um equipamento ---------- */
  function faixa(eq, horas, mini) {
    const por = {}; (eq.horas24 || []).forEach(x => { por[x.h] = x.ops; });
    return `<div class="an-fx${mini ? ' an-fx--mini' : ''}">${horas.map(h => {
      const ops = por[h] || [], tot = ops.reduce((s, o) => s + o.h, 0);
      const tip = ops.length ? `${h}h · ${ops.map(o => `${opNome(o.op)} ${U.nf(o.h * 60, 0)} min`).join(' · ')}` : `${h}h · sem dado`;
      return `<span class="an-fx__h${ops.length ? '' : ' is-vz'}" title="${U.esc(tip)}">${ops.map(o => `<i style="flex:${Math.max(o.h, .02)};background:${cat(o.op)[2]}"></i>`).join('')}${tot < .95 && ops.length ? `<i style="flex:${1 - tot}" class="vz"></i>` : ''}</span>`;
    }).join('')}</div>`;
  }
  const faixaHoras = eqs => {
    const hs = new Set(); eqs.forEach(e => (e.horas24 || []).forEach(x => hs.add(x.h)));
    if (!hs.size) return [];
    const ns = [...hs].map(Number), a = Math.min(...ns), b = Math.max(...ns);
    return Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(2, '0'));
  };
  const eixo = horas => `<div class="an-eixo">${horas.map((h, i) => `<span>${i % 2 === 0 || horas.length < 12 ? h + 'h' : ''}</span>`).join('')}</div>`;
  const legenda = usadas => `<div class="an-leg">${CAT.concat([OUTRA]).filter(c => usadas.has(c[0])).map(c => `<span><i style="background:${c[2]}"></i>${c[1]}</span>`).join('')}</div>`;
  const catsUsadas = eqs => { const s = new Set(); eqs.forEach(e => (e.horas24 || []).forEach(x => x.ops.forEach(o => s.add(cat(o.op)[0])))); return s; };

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
      U.kpi({ t: 'Parado com motor ligado', ic: 'fa-temperature-half', v: k.motorParado, dec: 1, un: 'h', sub: 'sem o grupo Produtiva' }),
      U.kpi({ t: 'Maior ofensor', ic: 'fa-triangle-exclamation', v: (g.ofensores || [])[0] ? g.ofensores[0].h : null, dec: 1, un: 'h', sub: (g.ofensores || [])[0] ? U.esc(opNome(g.ofensores[0].op)) : '' }),
    ].join('');
    const eqs = g.equipamentos || [], horas = faixaHoras(eqs);
    const maxOf = Math.max(1, ...(g.ofensores || []).map(o => o.h));
    const bar = (lbl, v, max, cor, dir) => `<div class="an-br"><span title="${U.esc(lbl)}">${U.esc(lbl)}</span><div><i style="width:${Math.min(100, v / max * 100)}%;background:${cor}"></i></div><b>${dir}</b></div>`;
    const frota = `<div class="an-fr">
      <article class="card card--flat"><header class="card__head"><div><h3>Ofensores da frota</h3><p>fora do grupo Produtiva · horas e % do tempo</p></div></header>
        ${(g.ofensores || []).map(o => bar(opNome(o.op), o.h, maxOf, cat(o.op)[2], `${U.nf(o.h, 1)} h · ${U.nf(o.pct, 1)}%`)).join('') || '<div class="ft-vazio">Sem ofensores.</div>'}</article>
      <article class="card card--flat"><header class="card__head"><div><h3>Velocidade média por operação</h3><p>km/h, ponderada pelas horas</p></div></header>
        ${(g.velocidade || []).map(v => bar(opNome(v.op), v.vel, Math.max(30, ...(g.velocidade || []).map(x => x.vel)), cat(v.op)[2], `${U.nf(v.vel, 1)} km/h · ${U.nf(v.h, 1)} h`)).join('') || '<div class="ft-vazio">Sem velocidade.</div>'}</article>
      <article class="card card--flat"><header class="card__head"><div><h3>Parado com motor ligado</h3><p>por apontamento, sem o grupo Produtiva</p></div></header>
        ${(g.motorParado || []).map(m => bar(opNome(m.op), m.h, Math.max(.1, ...(g.motorParado || []).map(x => x.h)), cat(m.op)[2], `${U.nf(m.h, 1)} h`)).join('') || '<div class="ft-vazio">Sem motor ligado parado.</div>'}</article>
    </div>`;
    const efh = (g.efHora || []).filter(x => x.v != null);
    const efHora = efh.length ? `<article class="card card--flat an-efh"><header class="card__head"><div><h3>Eficiência Operacional por hora</h3><p>frota · vermelho abaixo de 40%</p></div></header><div class="an-efh__b">${(g.efHora || []).map(x => `<span title="${x.h}h · ${x.v == null ? 'sem dado' : U.nf(x.v, 1) + '%'}"><em><b>${x.v == null ? '' : U.nf(x.v, 0)}</b><i style="height:${x.v == null ? 0 : Math.max(2, x.v * .8)}%" class="${x.v == null ? '' : x.v < 40 ? 'bad' : x.v < 60 ? 'warn' : 'ok'}"></i></em><small>${x.h}</small></span>`).join('')}</div></article>` : '';
    const cards = eqs.map((e, i) => {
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
          <span>Parado com motor ligado</span><b>${h1(mp.h)}</b>
        </div>
        <div class="an-sub"><i class="fa-regular fa-clock"></i>Timeline do dia</div>
        ${faixa(e, horas, true)}${eixo(horas)}
        <div class="an-sub"><i class="fa-solid fa-triangle-exclamation"></i>Ofensores</div>
        <ul class="an-of">${of.slice(0, 4).map(o => `<li><i style="background:${cat(o.op)[2]}"></i><span>${U.esc(opNome(o.op))}</span><b>${U.nf(o.h, 1)} h</b><small>${U.nf(o.pct, 1)}%</small></li>`).join('')}</ul>
        ${(e.vel || []).length ? `<div class="an-sub"><i class="fa-solid fa-gauge"></i>Velocidade média</div><div class="an-vel">${e.vel.map(v => `<span>${U.esc(opNome(v.op))} <b>${U.nf(v.vel, 1)} km/h</b></span>`).join('')}</div>` : ''}
        ${(mp.ops || []).length ? `<div class="an-sub"><i class="fa-solid fa-temperature-half"></i>Motor ligado parado</div><div class="an-vel">${mp.ops.map(o => `<span>${U.esc(opNome(o.op))} <b>${U.nf(o.h, 1)} h</b></span>`).join('')}</div>` : ''}
      </article>`;
    }).join('') + (g.offline || []).map(o => `<article class="an-eq an-eq--off"><header><div><b>${U.esc(o.nome || ROT[g.tipo] || '')} ${U.esc(o.eq)}</b><span class="ft-tag">Possivelmente offline</span></div></header><p class="an-txt">Fora da análise: ${U.esc(o.motivo)}. Verificar a conexão, caso tenha operado.</p></article>`).join('');
    el.innerHTML = `${resumoCard(g.resumo, g.titulo, g.acao)}
      <div class="ft-k8 an-k" id="anKpis">${kp}</div>
      ${frota}${efHora}
      <div class="section__head an-sh"><h2><i class="fa-solid fa-list-check"></i>Análise por equipamento</h2><span class="pz-sub">${eqs.length} com dados${(g.offline || []).length ? ` · ${g.offline.length} sem dados` : ''}</span></div>
      ${legenda(catsUsadas(eqs))}
      <div class="an-eqs">${cards}</div>`;
    U.cascata($('#anKpis')); U.animar($('#anKpis')); U.cascata($('.an-eqs', el));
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
    const banda = `<div class="an-gl an-gl--banda"><span class="an-gl__n"></span><div class="an-fx">${horas.map(h => `<span class="an-fx__h${marca(h) ? ' is-mk' : ''}"></span>`).join('')}</div></div>`;
    const NIV = { bad: ['bad', 'fa-circle-exclamation'], warn: ['warn', 'fa-triangle-exclamation'], info: ['', 'fa-circle-info'] };
    el.innerHTML = `${resumoCard(cz.resumo || a.resumo, 'O que um fazia enquanto o outro esperava')}
      <article class="card card--flat an-gantt">
        <header class="card__head"><div><h3>Timeline pulverizador × Calda Pronta</h3><p>cada hora mostra as operações apontadas em proporção ao tempo · passe o mouse para ver os minutos · clique num achado para marcar os horários</p></div></header>
        ${legenda(catsUsadas(todos))}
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
      const ds = dias(), ant = ds.filter(d => d < S.dia).pop(), prox = ds.find(d => d > S.dia);
      el.innerHTML = `<div class="ft-vazio">Não há análise publicada em ${U.dBRa(S.dia)}.<div class="an-perto">${[ant, prox].filter(Boolean).map(d => `<button type="button" data-d="${d}">Ver ${U.dBRa(d)}</button>`).join('')}</div></div>`;
      $('.an-perto', el).onclick = e => { const b = e.target.closest('button[data-d]'); if (b) irDia(b.dataset.d); };
      return;
    }
    if (!a) { el.innerHTML = '<div class="ft-vazio">Ainda não há análise publicada. A IA grava o arquivo da análise do dia anterior na pasta; use “Sincronizar pasta”.</div>'; return; }
    if (S.ver === 'cruz') return pCruz();
    const g = grupos().find(x => x.id === S.ver);
    if (g) pGrupo(g); else el.innerHTML = '<div class="ft-vazio">Sem dados para esta visão.</div>';
  }
  function tudo() { if (!D || !U) return; if (!S.dia) S.dia = dias().pop() || null; pTopo(); corpo(); }

  function montar() { U = Fertirrigacao.util; tudo(); montado = true; }
  if (window.Layout) {
    const ant = Layout.aoEntrar;
    Layout.aoEntrar = pg => { if (typeof ant === 'function') ant(pg); if (pg.dataset.p === 'ana') aoEntrar(); };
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
  function mesclar(anterior, novo) {
    if (!novo || !/^\d{4}-\d{2}-\d{2}$/.test(String(novo.data || '')) || !Array.isArray(novo.grupos)) throw new Error('arquivo de análise sem "data" ou sem "grupos"');
    const d = Object.assign({}, (anterior && anterior.dias) || {});
    d[novo.data] = novo;
    const ks = Object.keys(d).sort(); while (ks.length > MAX_DIAS) delete d[ks.shift()];
    return { versao: VERSAO, geradoEm: new Date().toISOString(), dias: d };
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
  return { iniciar, definir, aoEntrar, mesclar, empacotar, desempacotar, VERSAO, ARQ, get dados() { return D; } };
})();
