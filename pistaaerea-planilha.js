/* =========================================================================
   Leitura da "Sequência Aplicação Aérea" → pistaaerea.json
   Cada aba é uma pista de voo (Pirapitinga, Tupaciguara, Café, Planalto, Drone…) com as colunas
   OS · FAZENDA · HA · OPERAÇÃO · Data abertura da OS. A aba "Resumo" NÃO é usada: os totais
   são recalculados a partir das abas das pistas (o Resumo da planilha costuma ficar desatualizado).
   O nome da pista vem do nome da aba (o título dentro da aba pode estar copiado de outra pista).
   Uma linha pode ter mais de uma OS ("53529, 53530"): cada número vira uma OS ligada à pista
   (a área da linha é dividida entre elas).
   HISTÓRICO: a planilha é salva por cima a cada nova sequência (não é acumulativa). O painel guarda
   todas as OS que já passaram por cada pista: OS que sai da planilha continua na pista com
   "ativa: false" e a data em que saiu; OS que volta é reativada; OS que muda de pista fica na nova
   pista e registra a troca em "mov". Cada OS: { os:[nº], faz, fazNome, ha, op, opNome, em,
   desde (1ª vez na sequência), visto (última vez), ativa, saiu, mov:[{d, de, para}] }.
   FORMATO NOVO (dez/2026): abas "PISTA: X" com FAZENDA · HECTARES (sem OS) → itens { os:[], faz, fazNome, ha }
   e o histórico passa a ser por fazenda (mesmas regras: ativa/saiu/mov). O formato antigo continua aceito.
   window.PistaAereaPlanilha = { ler(XLSX, buf), mesclar(anterior, novo), VERSAO }
   ========================================================================= */
(function (root) {
  'use strict';
  const VERSAO = 4;
  const semAc = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const vazio = v => v == null || (typeof v === 'string' && !v.trim());
  const num = v => typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && /^-?[\d.,]+$/.test(v.trim()) ? parseFloat(v.replace(/\./g, '').replace(',', '.')) : null);
  const dia = v => {
    if (typeof v === 'number' && v > 30000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
    const m = String(v ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
  };
  const titulo = s => String(s).toLowerCase().replace(/(^|[\s(\-])([a-zà-ú])/g, (a, b, c) => b + c.toUpperCase()).replace(/\b(De|Da|Do|Dos|Das|E)\b/g, m => m.toLowerCase()).replace(/\b(Ii|Iii|Iv|Vi|Vii)\b/g, m => m.toUpperCase());

  /* Dois formatos de planilha:
     • NOVO (dez/2026): abas "PISTA: X" com FAZENDA · HECTARES (área programada por fazenda; sem nº de OS).
       As abas "Resumo por Pista" e "Todas as Fazendas" não são usadas (os totais são recalculados).
       A pista de cada OS passa a ser a pista da FAZENDA da OS.
     • ANTIGO: abas com OS · FAZENDA · HA · OPERAÇÃO · data (cada OS ligada à pista pelo número). */
  const fazenda = txt => { const fz = String(txt ?? '').trim(), m = fz.match(/^(\d+)\s*-\s*(.*)$/); return { faz: m ? m[1] : null, fazNome: titulo((m ? m[2] : fz).replace(/^fazenda\s+/i, '').trim()) }; };
  function ler(XLSX, buf) {
    const wb = XLSX.read(buf, { type: 'array', cellDates: false });
    const pistas = []; let formato = null;
    for (const nome of wb.SheetNames) {
      if (/^(resumo|todas)/.test(semAc(nome))) continue;
      const R = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, defval: null, raw: true });
      // formato antigo: cabeçalho com OS + FAZENDA
      const hi = R.findIndex(r => r && /^o\.?\s*s\.?$/.test(semAc(r[0])) && r.some(c => /fazenda/.test(semAc(c))));  // "OS" ou "O.S"
      if (hi >= 0) {
        const H = R[hi].map(semAc), c = rx => H.findIndex(h => rx.test(h));
        const ix = { os: 0, faz: c(/fazenda/), ha: c(/^ha$|area|hectare/), op: c(/operacao/), em: c(/abertura|emiss|data/) };
        const itens = [];
        for (const r of R.slice(hi + 1)) {
          if (!r || vazio(r[ix.os])) continue;
          const oss = String(r[ix.os]).split(/[^\d]+/).filter(x => /^\d{4,7}$/.test(x)); if (!oss.length) continue;
          const opTxt = ix.op >= 0 ? String(r[ix.op] ?? '').trim() : '', mo = opTxt.match(/^(\d{3,5})\s*-\s*(.*)$/);
          itens.push({ os: oss, ...fazenda(r[ix.faz]), ha: Math.round((num(r[ix.ha]) || 0) * 100) / 100, op: mo ? mo[1] : null, opNome: mo ? mo[2].replace(/^\(T\)\s*/, '').trim() : null, em: ix.em >= 0 ? dia(r[ix.em]) : null });
        }
        if (itens.length) { pistas.push({ nome: titulo(nome.trim()), itens }); formato = formato || 'os'; }
        continue;
      }
      // formato novo: FAZENDA · HECTARES
      const hf = R.findIndex(r => r && semAc(r[0]) === 'fazenda' && r.some(c => /hectare|^ha$|area/.test(semAc(c))));
      if (hf < 0) continue;
      const H = R[hf].map(semAc), iha = H.findIndex(h => /hectare|^ha$|area/.test(h));
      const tit = R.slice(0, hf).flat().map(x => String(x ?? '')).find(x => /^\s*pista\s*:/i.test(x));
      const itens = [], vistos = new Map();
      for (const r of R.slice(hf + 1)) {
        if (!r || vazio(r[0]) || /^total/.test(semAc(r[0]))) continue;
        const f = fazenda(r[0]), ha = Math.round((num(r[iha]) || 0) * 100) / 100; if (!f.faz) continue;
        if (vistos.has(f.faz)) { vistos.get(f.faz).ha = Math.round((vistos.get(f.faz).ha + ha) * 100) / 100; continue; } // fazenda repetida na mesma aba: soma
        const it = { os: [], ...f, ha }; vistos.set(f.faz, it); itens.push(it);
      }
      // nome da pista: o da aba (o título interno pode ter sido copiado de outra aba)
      const nm = titulo(nome.trim() || (tit ? tit.replace(/^\s*pista\s*:\s*/i, '') : ''));
      if (itens.length) { pistas.push({ nome: nm, itens }); formato = 'fazenda'; }
    }
    if (!pistas.length) throw new Error('Não encontrei nenhuma aba de pista (O.S · FAZENDA · OPERAÇÃO · HECTARES, ou FAZENDA · HECTARES).');
    return { versao: VERSAO, formato, gerado: new Date().toISOString(), pistas };
  }
  /** chave de histórico: uma OS (formato antigo; linhas "53529, 53530" viram duas, área dividida) ou uma fazenda (formato novo) */
  function porChave(dados) {
    const m = new Map();
    ((dados && dados.pistas) || []).forEach(p => p.itens.forEach(it => {
      const os = it.os || [];
      if (!os.length) { if (it.faz) m.set('f:' + it.faz, { ...it, os: [], pista: p.nome }); return; }
      const n = os.length;
      os.forEach(x => m.set(x, { ...it, os: [x], ha: n > 1 && !it.desde ? Math.round(it.ha / n * 100) / 100 : it.ha, pista: p.nome }));
    }));
    return m;
  }
  /** Junta a sequência nova com o histórico já publicado (a planilha é salva por cima e não acumula).
      Fazenda (ou OS) que sai da planilha fica na pista com ativa:false e a data em que saiu; se volta, é reativada;
      se muda de pista, registra a troca em mov. */
  function mesclar(anterior, novo) {
    const hoje = (novo.gerado || new Date().toISOString()).slice(0, 10);
    const A = porChave(anterior), N = porChave(novo), ordem = [];
    // planilha voltou a ter nº de OS: o histórico por fazenda (formato de 17/12, sem OS) é descartado
    if (novo && novo.formato === 'os') [...A.keys()].forEach(k => { if (k.startsWith('f:')) A.delete(k); });
    const addPista = n => { if (!ordem.includes(n)) ordem.push(n); };
    ((novo && novo.pistas) || []).forEach(p => addPista(p.nome));
    ((anterior && anterior.pistas) || []).forEach(p => { if ([...A.values()].some(it => it.pista === p.nome)) addPista(p.nome); });
    const tudo = new Map();
    N.forEach((it, x) => {
      const a = A.get(x), mov = (a && a.mov) ? a.mov.slice() : [];
      if (a && a.pista !== it.pista) mov.push({ d: hoje, de: a.pista, para: it.pista });
      tudo.set(x, { ...it, op: it.op || (a && a.op) || null, opNome: it.opNome || (a && a.opNome) || null, desde: (a && a.ativa !== false && a.desde) || hoje, visto: hoje, ativa: true, saiu: null, mov });
    });
    A.forEach((a, x) => { if (!tudo.has(x)) tudo.set(x, { ...a, desde: a.desde || (anterior.gerado || '').slice(0, 10) || hoje, visto: a.visto || (anterior.gerado || '').slice(0, 10) || hoje, ativa: false, saiu: a.ativa === false ? a.saiu : hoje }); });
    const pistas = ordem.map(nome => ({ nome, itens: [...tudo.values()].filter(it => it.pista === nome).map(({ pista, ...it }) => it).sort((a, b) => (b.ativa === false ? 0 : 1) - (a.ativa === false ? 0 : 1) || String(b.em || '').localeCompare(String(a.em || '')) || b.ha - a.ha) })).filter(p => p.itens.length);
    const vals = [...tudo.values()], ativas = vals.filter(i => i.ativa).length;
    return { ...novo, pistas, historico: { desde: (anterior && anterior.historico && anterior.historico.desde) || (anterior && anterior.gerado ? anterior.gerado.slice(0, 10) : hoje), atualizacoes: ((anterior && anterior.historico && anterior.historico.atualizacoes) || 0) + 1, ativas, total: tudo.size, fazendasAtivas: vals.filter(i => i.ativa && !(i.os || []).length).length } };
  }

  const api = { ler, mesclar, VERSAO };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PistaAereaPlanilha = api;
})(typeof window !== 'undefined' ? window : globalThis);
