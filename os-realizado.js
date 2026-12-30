/* =========================================================================
   Página "Planejado × Realizado por OS" (prefixo or-)
   Planejado = Área Produtiva do PDF da OS. Realizado = área trabalhada do SGPA (Mapa Analítico)
   na mesma fazenda, talhão e operação, com qualquer equipamento, limitada à área de cada talhão.
   A base "os_planejado_realizado.json" é gerada pelo script do Tampermonkey (4h, 9h e 15h) e
   publicada pelo Sincronizar em osrealizado.json (compactada e criptografada).
   window.OSRealizado = { iniciar(dados), definir(dados), empacotar(), desempacotar(), conferir(), VERSAO, ARQ }
   ========================================================================= */
window.OSRealizado = (function () {
  'use strict';
  const VERSAO = 1, ARQ = 'osrealizado.json';
  let U, D = null, montado = false; const S = { ver: 'todas', op: '', q: '', ab: null };
  const $ = (s, r = document) => r.querySelector(s);
  const ST = { finalizada: ['ok', 'Finalizada'], andamento: ['warn', 'Em andamento'], nao_iniciada: ['', 'Não iniciada'], sem_sgpa: ['', 'Sem registro no SGPA'] };
  const dif = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
  /* OS encerradas manualmente pelo COA, com o motivo. A base é refeita a cada leitura do SGPA, por isso a decisão fica aqui.
     Aparecem como Finalizada e 100%; os hectares realizados continuam sendo os medidos. */
  const ENCERRADAS = {
    '54021': { em: '2026-12-30', motivo: 'parte da área não foi aplicada porque a cana não foi colhida' },
  };
  const encerra = o => { const m = ENCERRADAS[o.os]; return m && o.st !== 'finalizada' ? { ...o, st: 'finalizada', pct: 100, pctR: o.pct, fin: m.em, atraso: 0, reab: false, manual: m } : o; };
  const lista = () => ((D && D.os) || []).map(encerra);
  const faz = o => { const m = new Map(); o.tal.forEach(t => m.set(t.f, t.fn)); return [...m]; };
  const nomeFaz = s => String(s).replace(/^FAZENDA\s+/i, '').toLowerCase().replace(/(^|[\s.'-])([a-zà-ú])/g, (x, a, b) => a + b.toUpperCase()).replace(/\b(D[aeo]s?|E)\b/g, (x, _, i) => i ? x.toLowerCase() : x);
  const opNome = s => String(s).replace(/^\(T\)\s*/i, '');
  const corPc = p => p >= D.meta.total ? 'ok' : p > 0 ? 'warn' : 'nd';
  const tag = o => { const [c, n] = ST[o.st] || ['', o.st]; return `<span class="ft-tag ${c}">${n}</span>` + (o.st === 'finalizada' ? `<small class="or-sub">${o.manual ? 'encerrada manualmente' : o.val ? 'validada' : 'em validação'}</small>` : o.reab ? '<small class="or-sub">voltou a abrir</small>' : ''); };

  function pKpis() {
    const { kpi, sum, nf } = U, T = lista(), M = T.filter(o => o.st !== 'sem_sgpa'), n = s => T.filter(o => o.st === s);
    const pl = sum(M.map(o => o.produtiva)), re = sum(M.map(o => o.real)), fin = n('finalizada'), sem = n('sem_sgpa');
    const el = $('#orK');
    el.innerHTML = [
      kpi({ t: 'Planejado', ic: 'fa-clipboard-list', v: pl, dec: 1, un: 'ha', sub: `${M.length} OS com registro no SGPA` }),
      kpi({ t: 'Realizado', ic: 'fa-draw-polygon', v: re, dec: 1, un: 'ha', bar: pl ? re / pl : null, sub: pl ? `${nf(100 * re / pl, 1)}% da área produtiva` : '' }),
      kpi({ t: 'Finalizadas', ic: 'fa-circle-check', v: fin.length, un: `de ${T.length}`, st: fin.length ? 'ok' : '', sub: `${fin.filter(o => o.val).length} validadas` }),
      kpi({ t: 'Em andamento', ic: 'fa-tractor', v: n('andamento').length, sub: `faltam ${nf(sum(n('andamento').map(o => Math.max(0, o.produtiva - o.real))), 1)} ha` }),
      kpi({ t: 'Sem registro no SGPA', ic: 'fa-satellite-dish', v: sem.length, sub: `${nf(sum(sem.map(o => o.produtiva)), 1)} ha · terceiros` }),
    ].join('');
    U.cascata(el); U.animar(el);
  }

  const VER = [['todas', 'Todas', () => true], ['abertas', 'Em aberto', o => o.st === 'andamento' || o.st === 'nao_iniciada'], ['fin', 'Finalizadas', o => o.st === 'finalizada'], ['sem', 'Sem registro', o => o.st === 'sem_sgpa']];
  function pFiltros() {
    const { esc } = U, T = lista(), sg = $('#orVer'), ops = [...new Map(T.map(o => [o.op, opNome(o.opNome)]))].sort();
    sg.innerHTML = '<span class="ind"></span>' + VER.map(([k, n, f]) => `<button type="button" data-v="${k}">${n} (${T.filter(f).length})</button>`).join('');
    requestAnimationFrame(() => U.mover(sg, $(`button[data-v="${S.ver}"]`, sg), true));
    sg.onclick = e => { const b = e.target.closest('button[data-v]'); if (b) { S.ver = b.dataset.v; U.mover(sg, b); pTab(); } };
    const se = $('#orOp'); se.innerHTML = '<option value="">Todas as operações</option>' + ops.map(([c, n]) => `<option value="${esc(c)}"${c === S.op ? ' selected' : ''}>${esc(c)} · ${esc(n)}</option>`).join('');
    se.onchange = () => { S.op = se.value; pTab(); };
    const q = $('#orQ'); q.oninput = () => { S.q = q.value; pTab(); };
  }

  /* ---------- mapa: contorno dos talhões + passadas das máquinas (metros) ---------- */
  function mapa(o) {
    const m = o.mapa; if (!m || !m.t || !m.t.length) return `<div class="ft-vazio or-semmapa">${o.st === 'sem_sgpa' && o.tal.every(t => t.sc) ? 'Talhão sem cadastro no SGPA: não há desenho.' : 'Mapa ainda não disponível.'}</div>`;
    const { esc, nf } = U; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    m.t.forEach(t => t.a.forEach(a => { for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]); } }));
    const mg = Math.max(x1 - x0, y1 - y0) * .04, W = x1 - x0 + 2 * mg, H = y1 - y0 + 2 * mg, un = Math.max(W, H) / 100, id = 'orc' + o.os;
    const dA = a => { let s = 'M'; for (let i = 0; i < a.length; i += 2) s += (i ? 'L' : '') + a[i] + ' ' + a[i + 1]; return s; };
    const forma = m.t.map(t => t.a.map(a => dA(a) + 'Z').join('')), P = {}; o.tal.forEach(t => { P[t.f + '|' + t.t] = t; });
    const centro = a => { let A = 0, X = 0, Y = 0; for (let i = 0, n = a.length; i < n; i += 2) { const j = (i + 2) % n, c = a[i] * a[j + 1] - a[j] * a[i + 1]; A += c; X += (a[i] + a[j]) * c; Y += (a[i + 1] + a[j + 1]) * c; } return A ? [X / (3 * A), Y / (3 * A)] : [a[0], a[1]]; };
    const maior = t => t.a.slice().sort((p, q) => q.length - p.length)[0];
    return `<svg class="or-map" viewBox="${x0 - mg} ${y0 - mg} ${W} ${H}" role="img" aria-label="Mapa da área trabalhada da OS ${esc(o.os)}"><defs><clipPath id="${id}"><path clip-rule="evenodd" d="${forma.join('')}"/></clipPath></defs>
      ${m.t.map((t, i) => { const p = P[t.n] || { ha: 0, fe: 0, t: '' }, pc = p.ha ? 100 * p.fe / p.ha : 0; return `<path class="or-tal" fill-rule="evenodd" d="${forma[i]}" data-tip="${esc(`<b>Talhão ${p.t}</b><br>${nf(p.fe, 2)} de ${nf(p.ha, 2)} ha · ${nf(pc, 1)}%`)}"/>`; }).join('')}
      ${m.p ? `<g clip-path="url(#${id})"><path class="or-pas" stroke-width="${m.p.lar}" d="${m.p.l.map(dA).join('')}"/></g>` : ''}
      ${m.t.map((t, i) => `<path class="or-lin" d="${forma[i]}" stroke-width="${un * .35}"/>`).join('')}
      ${m.t.map(t => { const [x, y] = centro(maior(t)), n = (P[t.n] || {}).t || ''; return `<text x="${x}" y="${y}" font-size="${un * 3.6}" stroke-width="${un * .9}">${esc(n)}</text>`; }).join('')}</svg>
      <div class="or-leg"><span><i class="f"></i>Trabalhado</span><span><i></i>Sem registro</span></div>`;
  }
  function detalhe(o) {
    const { nf, esc, dBRa } = U, varias = faz(o).length > 1, h = o.hist || [], ga = h.length > 1 ? h[h.length - 1][1] - h[h.length - 2][1] : null;
    const info = [['Período planejado', `${dBRa(o.ini)} a ${dBRa(o.fim)}`], ['Prestador', o.prestador], ['Município', o.municipio], ['Acumulado no SGPA', `${dBRa(o.ini)} a ${dBRa(o.ate)}`], o.fin && ['Finalizada em', dBRa(o.fin)], ga > .05 && ['Avanço na última leitura', `+${nf(ga, 1)} ha`]].filter(x => x && x[1]);
    const nota = o.manual ? `Encerrada manualmente em ${dBRa(o.manual.em)}: ${o.manual.motivo}. Aplicado: ${nf(o.real, 2)} de ${nf(o.produtiva, 2)} ha (${nf(o.pctR, 1)}%).`
      : o.st === 'sem_sgpa' ? 'O SGPA não tem registro desta operação nestes talhões. Normal em serviço de terceiro sem equipamento monitorado: confirme a execução com o prestador.'
      : o.st === 'finalizada' && !o.val ? `Área atingida. A OS continua sendo recalculada e fica validada após ${D.meta.validacao} dias sem mudança.` : o.aviso || '';
    return `<div class="or-det"><div class="or-det__m">${mapa(o)}</div><div class="or-det__t">
      ${nota ? `<p class="or-nota">${esc(nota)}</p>` : ''}
      <table><thead><tr>${varias ? '<th>Fazenda</th>' : ''}<th>Talhão</th><th class="n">Planejado</th><th class="n">Realizado</th><th>%</th><th class="n">Sobrep.</th></tr></thead><tbody>
      ${o.tal.map(t => { const p = t.ha ? 100 * t.fe / t.ha : 0; return `<tr>${varias ? `<td>${esc(t.f)}</td>` : ''}<td><b>${esc(t.t)}</b>${t.sc ? ' <small class="or-sub">sem cadastro no SGPA</small>' : ''}</td><td class="n">${nf(t.ha, 2)}</td><td class="n">${nf(t.fe, 2)}</td><td><div class="or-b ${corPc(p)}"><i style="width:${Math.min(100, p)}%"></i></div><span class="or-pc">${nf(p, 1)}%</span></td><td class="n">${nf(t.so, 2)}</td></tr>`; }).join('')}
      <tr class="tot">${varias ? '<td></td>' : ''}<td>Total</td><td class="n">${nf(o.produtiva, 2)}</td><td class="n">${nf(o.real, 2)}</td><td><span class="or-pc">${nf(o.manual ? o.pctR : o.pct, 1)}%</span></td><td class="n">${nf(o.sobre, 2)}</td></tr></tbody></table>
      <dl>${info.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl></div></div>`;
  }

  function pTab() {
    const { nf, esc, dBR } = U, f = VER.find(v => v[0] === S.ver)[2], lim = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), q = lim(S.q.trim());
    const peso = o => o.atraso ? 0 : { andamento: 1, nao_iniciada: 2, finalizada: 3, sem_sgpa: 4 }[o.st];
    const L = lista().filter(o => f(o) && (!S.op || o.op === S.op) && (!q || lim([o.os, o.op, o.opNome, ...faz(o).flat()].join(' ')).includes(q))).sort((a, b) => peso(a) - peso(b) || b.ini.localeCompare(a.ini) || b.os - a.os);
    $('#orN').textContent = `${L.length} OS`;
    $('#orTab').innerHTML = L.length ? `<table><thead><tr><th>OS</th><th>Operação</th><th>Fazenda</th><th class="n">Planejado</th><th class="n">Realizado</th><th>Avanço</th><th>Situação</th><th class="n">Prazo</th></tr></thead><tbody>${L.map(o => {
      const F = faz(o), ab = S.ab === o.os;
      return `<tr class="or-tr${ab ? ' is-on' : ''}" data-os="${esc(o.os)}" tabindex="0" aria-expanded="${ab}"><td><b>${esc(o.os)}</b></td><td><span class="or-op">${esc(o.op)}</span> ${esc(opNome(o.opNome))}</td><td>${esc(nomeFaz(F[0][1]))}<small class="or-sub">${esc(F[0][0])}${F.length > 1 ? ` · mais ${F.length - 1}` : ''}</small></td><td class="n">${nf(o.produtiva, 2)} ha</td><td class="n">${o.st === 'sem_sgpa' ? '—' : nf(o.real, 2) + ' ha'}</td><td>${o.st === 'sem_sgpa' ? '—' : `<div class="or-b ${o.st === 'finalizada' ? 'ok' : o.real ? 'warn' : 'nd'}"><i style="width:${Math.min(100, o.pct)}%"></i></div><span class="or-pc">${nf(o.pct, 1)}%</span>`}</td><td>${tag(o)}</td><td class="n">${dBR(o.fim)}${o.atraso ? `<small class="or-sub bad">${o.atraso} dias vencida</small>` : ''}</td></tr>${ab ? `<tr class="or-trd"><td colspan="8">${detalhe(o)}</td></tr>` : ''}`; }).join('')}</tbody></table>` : `<div class="ft-vazio">${lista().length ? 'Nenhuma OS com esses filtros.' : 'Ainda não há OS publicadas. Rode o script no SGPA e use “Sincronizar pasta”.'}</div>`;
  }
  const alterna = e => { const r = e.target.closest('tr.or-tr'); if (!r) return; S.ab = S.ab === r.dataset.os ? null : r.dataset.os; pTab(); const n = $(`#orTab tr[data-os="${S.ab || r.dataset.os}"]`); if (n) n.focus({ preventScroll: true }); };

  function tudo() {
    if (!D || !U) return;
    D.meta = D.meta || { total: 95.5, talhao: 0, validacao: 3 };
    $('#orData').textContent = D.atualizado ? `Leitura do SGPA em ${U.dBRa(D.atualizado.slice(0, 10))} às ${D.atualizado.slice(11)}` : 'Ordens de serviço';
    $('#orRegra').textContent = `Finalizada: ${String(D.meta.total).replace('.', ',')}% ou mais da área produtiva${D.meta.talhao ? `, sem talhão abaixo de ${D.meta.talhao}%` : ''}. Carreador não entra.`;
    const av = $('#orAviso'); av.hidden = !(D.avisos || []).length; av.textContent = (D.avisos || []).length ? 'PDF não lido: ' + D.avisos.join(' | ') : '';
    pKpis(); pFiltros(); pTab();
  }
  function montar() {
    U = Fertirrigacao.util;
    if (!montado) { const t = $('#orTab'); t.onclick = alterna; t.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.or-tr')) { e.preventDefault(); alterna(e); } }; }
    montado = true; tudo();
  }
  if (window.Layout) { const ant = Layout.aoEntrar; Layout.aoEntrar = pg => { if (typeof ant === 'function') ant(pg); if (pg.dataset.p === 'osr' && montado) tudo(); }; }
  async function iniciar(dados) {
    if (!window.Fertirrigacao || !Fertirrigacao.util || !$('#orTab')) return;
    D = dados || null;
    if (!D) try { const r = await fetch(ARQ, { cache: 'no-store' }); if (r.ok) D = await desempacotar((await Acesso.readJson(await r.json())).data); } catch (e) { /* ainda sem arquivo */ }
    D = D || { os: [] }; montar();
  }
  function definir(dados) { D = dados; montar(); }

  /* ---------- usado pelo Sincronizar ---------- */
  function conferir(d) { if (!d || !Array.isArray(d.os) || !d.atualizado || d.os.some(o => !o.os || !Array.isArray(o.tal))) throw new Error('formato não reconhecido'); return d; }
  const passa = async (bytes, f) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(f)).arrayBuffer());
  async function empacotar(d) { // gzip antes de criptografar: os mapas ocupam bem menos
    const { os, ...resto } = d, b = await passa(new TextEncoder().encode(JSON.stringify(os)), new CompressionStream('gzip'));
    let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192));
    return { ...resto, z: btoa(t) };
  }
  async function desempacotar(d) {
    if (!d || !d.z) return d;
    const { z, ...resto } = d, b = await passa(Uint8Array.from(atob(z), c => c.charCodeAt(0)), new DecompressionStream('gzip'));
    return { ...resto, os: JSON.parse(new TextDecoder().decode(b)) };
  }
  return { iniciar, definir, conferir, empacotar, desempacotar, VERSAO, ARQ, get dados() { return D; } };
})();
