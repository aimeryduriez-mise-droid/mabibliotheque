import { useState, useEffect, useCallback, useRef } from 'react';

// ── Fonts & Global Styles ─────────────────────────────────────────────────────

(function bootstrap() {
  if (!document.getElementById('biblio-fonts')) {
    const l = document.createElement('link');
    l.id = 'biblio-fonts'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400;1,600&family=Lora:ital,wght@0,400;0,500;1,400&family=DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500;9..40,600&display=swap';
    document.head.appendChild(l);
  }
  if (!document.getElementById('biblio-styles')) {
    const s = document.createElement('style');
    s.id = 'biblio-styles';
    s.textContent = `
      *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
      html, body, #root { height: 100%; }
      body { font-family: 'DM Sans', system-ui, sans-serif; background: #F7F3ED; color: #1C1509; -webkit-font-smoothing: antialiased; }
      ::-webkit-scrollbar { width: 5px; } ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: #D4C4A8; border-radius: 3px; }
      @keyframes fadeIn  { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:translateY(0); } }
      @keyframes slideUp { from { opacity:0; transform:translateY(24px); } to { opacity:1; transform:translateY(0); } }
      @keyframes spin    { to { transform:rotate(360deg); } }
      input, textarea, select { font-family: inherit; }
      button { cursor: pointer; font-family: inherit; }
      ::placeholder { color: #B8A898; }
    `;
    document.head.appendChild(s);
  }
})();

// ── Design Tokens ─────────────────────────────────────────────────────────────

const C = {
  bg:          '#F7F3ED',
  surface:     '#FFFFFF',
  surfaceHigh: '#FBF8F4',
  surfaceHov:  '#F5EFE6',
  border:      '#E8DDD0',
  borderMid:   '#D4C4A8',
  text:        '#1C1509',
  textSub:     '#5C4A35',
  textMuted:   '#9B8878',
  accent:      '#8B4513',
  accentHov:   '#A0522D',
  accentLight: '#8B451318',
  livre:       '#7A5C2E',
  bd:          '#1A7A8A',
  comic:       '#B83232',
  manga:       '#6B3FA0',
  success:     '#2E7D4F',
  danger:      '#B83232',
  ai:          '#4A6741',
  overlay:     'rgba(28,21,9,0.55)',
};

const FONT_DISPLAY = "'Playfair Display', Georgia, serif";
const FONT_SERIF   = "'Lora', Georgia, serif";
const FONT_BODY    = "'DM Sans', system-ui, sans-serif";

const CATS = {
  all:   { label: 'Tous',  color: C.accent, icon: '📚' },
  livre: { label: 'Livre', color: C.livre,  icon: '📖' },
  bd:    { label: 'BD',    color: C.bd,     icon: '🎨' },
  comic: { label: 'Comic', color: C.comic,  icon: '💥' },
  manga: { label: 'Manga', color: C.manga,  icon: '⛩️'  },
};

// ── Utilities ─────────────────────────────────────────────────────────────────

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2));

const toBase64 = (file) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result.split(',')[1]);
  r.onerror = rej;
  r.readAsDataURL(file);
});

const getMissingVolumes = (books) => {
  const map = {};
  books.filter(b => b.saga?.name).forEach(b => {
    const key = `${b.saga.name}__${b.category}`;
    if (!map[key]) map[key] = { name: b.saga.name, category: b.category, owned: new Set(), total: 0 };
    map[key].owned.add(b.saga.volume);
    if ((b.saga.totalVolumes || 0) > map[key].total) map[key].total = b.saga.totalVolumes;
  });
  return Object.values(map).map(s => {
    const maxOwned = Math.max(...s.owned);
    const total = s.total || maxOwned;
    const missing = [];
    for (let i = 1; i <= total; i++) if (!s.owned.has(i)) missing.push(i);
    return { ...s, owned: [...s.owned].sort((a,b) => a-b), missing, total };
  }).filter(s => s.missing.length > 0);
};

const groupBooksForSagas = (books) => {
  const livres = books.filter(b => b.category === 'livre');
  const others = books.filter(b => b.category !== 'livre');
  const byAuthor = {};
  livres.forEach(b => {
    const key = b.author || 'Auteur inconnu';
    if (!byAuthor[key]) byAuthor[key] = [];
    byAuthor[key].push(b);
  });
  const authorGroups = Object.entries(byAuthor)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([author, books]) => ({ type:'author', name:author, books, category:'livre' }));
  const bySaga = {};
  const standalone = [];
  others.forEach(b => {
    if (b.saga?.name) {
      const key = `${b.saga.name}__${b.category}`;
      if (!bySaga[key]) bySaga[key] = { name:b.saga.name, category:b.category, books:[] };
      bySaga[key].books.push(b);
    } else standalone.push(b);
  });
  const sagaGroups = Object.values(bySaga)
    .sort((a,b) => a.name.localeCompare(b.name))
    .map(g => ({ ...g, type:'saga', books: g.books.sort((a,b) => (a.saga?.volume||0)-(b.saga?.volume||0)) }));
  const standaloneByCat = {};
  standalone.forEach(b => {
    if (!standaloneByCat[b.category]) standaloneByCat[b.category] = [];
    standaloneByCat[b.category].push(b);
  });
  const standaloneGroups = Object.entries(standaloneByCat)
    .map(([cat, books]) => ({ type:'standalone', name:CATS[cat]?.label||cat, category:cat, books }));
  return { authorGroups, sagaGroups, standaloneGroups };
};

// ── API Layer ─────────────────────────────────────────────────────────────────

const LS_KEY = 'ma-bibliotheque-v2';

const api = {
  async load() {
    try { const r = await fetch('/api/data'); if (r.ok) { const d = await r.json(); return d.books || []; } } catch {}
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; }
  },
  async save(books) {
    localStorage.setItem(LS_KEY, JSON.stringify(books));
    try { await fetch('/api/data', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ books }) }); } catch {}
  },
  async scan(base64, mediaType) {
    const r = await fetch('/api/vision', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ imageBase64:base64, mediaType }) });
    if (!r.ok) throw new Error(`Vision error ${r.status}`);
    return r.json();
  },
  async fetchBook(title, author, category) {
    const p = new URLSearchParams({ title, author:author||'', category:category||'livre' });
    const r = await fetch(`/api/books?${p}`);
    if (!r.ok) return { books:[] };
    return r.json();
  },
  async searchBooks(query) {
    const p = new URLSearchParams({ title:query });
    const r = await fetch(`/api/books?${p}`);
    if (!r.ok) return { books:[] };
    return r.json();
  },
  async chat(question, books, history) {
    const r = await fetch('/api/chat', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ question, books, history }) });
    if (!r.ok) throw new Error(`Chat error ${r.status}`);
    return r.json();
  },
};

// ── Small Components ──────────────────────────────────────────────────────────

const Spinner = ({ size=18, color=C.accent }) => (
  <span style={{ display:'inline-block', width:size, height:size, border:`2px solid ${color}30`,
    borderTop:`2px solid ${color}`, borderRadius:'50%', animation:'spin .8s linear infinite', flexShrink:0 }} />
);

const Badge = ({ category, sm }) => {
  const c = CATS[category] || CATS.livre;
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:3,
      padding:sm?'2px 7px':'3px 10px', borderRadius:20,
      background:`${c.color}14`, border:`1px solid ${c.color}30`,
      color:c.color, fontSize:sm?10:11, fontWeight:600,
      letterSpacing:'.05em', textTransform:'uppercase', whiteSpace:'nowrap' }}>
      {c.icon} {c.label}
    </span>
  );
};

const Placeholder = ({ category, title }) => {
  const c = CATS[category] || CATS.livre;
  return (
    <div style={{ width:'100%', height:'100%', background:`linear-gradient(160deg,${c.color}12,${c.color}05)`,
      display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:8, padding:12, textAlign:'center' }}>
      <span style={{ fontSize:22 }}>{c.icon}</span>
      <span style={{ color:C.textMuted, fontSize:10, lineHeight:1.4, fontFamily:FONT_SERIF,
        display:'-webkit-box', WebkitLineClamp:3, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{title}</span>
    </div>
  );
};

const Btn = ({ children, onClick, variant='primary', sm, disabled, style:extra }) => {
  const [hov, setHov] = useState(false);
  const base = { display:'inline-flex', alignItems:'center', gap:6,
    padding:sm?'5px 13px':'9px 20px', borderRadius:7, border:'none', fontFamily:FONT_BODY,
    fontSize:sm?12:13, fontWeight:600, cursor:disabled?'not-allowed':'pointer',
    opacity:disabled?.5:1, transition:'all .18s ease', ...extra };
  const v = {
    primary: { background:hov?C.accentHov:C.accent, color:'#fff', boxShadow:hov?`0 4px 14px ${C.accent}44`:`0 2px 8px ${C.accent}28` },
    ghost:   { background:hov?C.surfaceHov:'transparent', color:hov?C.text:C.textSub, border:`1px solid ${C.border}` },
    soft:    { background:hov?C.accentHov+'22':C.accentLight, color:C.accent, border:`1px solid ${C.accent}22` },
    danger:  { background:hov?'#c03030':`${C.danger}12`, color:C.danger, border:`1px solid ${C.danger}30` },
    success: { background:hov?'#2a7045':`${C.success}12`, color:C.success, border:`1px solid ${C.success}30` },
    ai:      { background:hov?'#3a5c32':`${C.ai}12`, color:C.ai, border:`1px solid ${C.ai}30` },
  };
  return (
    <button onClick={disabled?undefined:onClick} onMouseEnter={()=>setHov(true)} onMouseLeave={()=>setHov(false)}
      style={{ ...base, ...v[variant] }}>{children}</button>
  );
};

const Input = ({ label, value, onChange, placeholder, multiline, rows=4, type='text', hint }) => (
  <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
    {label && <label style={{ fontSize:11, fontWeight:600, color:C.textSub, letterSpacing:'.05em', textTransform:'uppercase' }}>{label}</label>}
    {multiline
      ? <textarea value={value} onChange={e=>onChange(e.target.value)} rows={rows} placeholder={placeholder}
          style={{ background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8, padding:'10px 12px',
            color:C.text, fontSize:13, resize:'vertical', outline:'none', lineHeight:1.7 }}
          onFocus={e=>e.target.style.borderColor=C.accent} onBlur={e=>e.target.style.borderColor=C.border} />
      : <input type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}
          style={{ background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 12px',
            color:C.text, fontSize:13, outline:'none' }}
          onFocus={e=>e.target.style.borderColor=C.accent} onBlur={e=>e.target.style.borderColor=C.border} />}
    {hint && <span style={{ fontSize:11, color:C.textMuted }}>{hint}</span>}
  </div>
);

const Select = ({ label, value, onChange, options }) => (
  <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
    {label && <label style={{ fontSize:11, fontWeight:600, color:C.textSub, letterSpacing:'.05em', textTransform:'uppercase' }}>{label}</label>}
    <select value={value} onChange={e=>onChange(e.target.value)}
      style={{ background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8, padding:'9px 12px',
        color:C.text, fontSize:13, outline:'none', appearance:'none' }}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </div>
);

// ── Modal Shell ───────────────────────────────────────────────────────────────

const Modal = ({ children, onClose, width=560 }) => (
  <div onClick={onClose} style={{ position:'fixed', inset:0, background:C.overlay,
    display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000,
    padding:20, backdropFilter:'blur(3px)' }}>
    <div onClick={e=>e.stopPropagation()} style={{ background:C.surface, borderRadius:16,
      border:`1px solid ${C.border}`, width:'100%', maxWidth:width, maxHeight:'90vh',
      overflow:'hidden', display:'flex', flexDirection:'column',
      animation:'slideUp .22s ease both',
      boxShadow:'0 24px 64px rgba(28,21,9,.18)' }}>
      {children}
    </div>
  </div>
);

const ModalHeader = ({ title, onClose, subtitle }) => (
  <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between',
    padding:'20px 24px 16px', borderBottom:`1px solid ${C.border}` }}>
    <div>
      <span style={{ fontFamily:FONT_DISPLAY, fontSize:19, fontWeight:700, color:C.text, display:'block' }}>{title}</span>
      {subtitle && <span style={{ fontSize:12, color:C.textMuted, marginTop:3, display:'block' }}>{subtitle}</span>}
    </div>
    <button onClick={onClose} style={{ background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:6,
      color:C.textMuted, fontSize:16, padding:'4px 9px', marginLeft:12, flexShrink:0 }}
      onMouseEnter={e=>{e.target.style.color=C.text}} onMouseLeave={e=>{e.target.style.color=C.textMuted}}>×</button>
  </div>
);

// ── Book Card ─────────────────────────────────────────────────────────────────

const BookCard = ({ book, showCover, onClick, compact }) => {
  const [hov, setHov] = useState(false);
  const cat = CATS[book.category] || CATS.livre;
  if (!showCover || compact) {
    return (
      <div onClick={()=>onClick(book)} onMouseEnter={()=>setHov(true)} onMouseLeave={()=>setHov(false)}
        style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 14px',
          background:hov?C.surfaceHov:'transparent', borderRadius:8,
          border:`1px solid ${hov?cat.color+'44':'transparent'}`,
          cursor:'pointer', transition:'all .18s', animation:'fadeIn .25s ease both' }}>
        <div style={{ width:3, height:36, borderRadius:2, background:cat.color, flexShrink:0 }} />
        {book.cover && (
          <div style={{ width:32, height:46, borderRadius:3, overflow:'hidden', border:`1px solid ${C.border}`, flexShrink:0 }}>
            <img src={book.cover} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} />
          </div>
        )}
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontFamily:FONT_SERIF, fontSize:13, fontWeight:500, color:C.text,
            whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.title}</div>
          {!compact && <div style={{ fontSize:11, color:C.textSub, marginTop:2 }}>{book.author}</div>}
        </div>
        {book.saga && <span style={{ fontSize:10, color:C.textMuted, background:C.surfaceHigh,
          border:`1px solid ${C.border}`, padding:'2px 7px', borderRadius:4, flexShrink:0, fontWeight:600 }}>T.{book.saga.volume}</span>}
        {!compact && <Badge category={book.category} sm />}
      </div>
    );
  }
  return (
    <div onClick={()=>onClick(book)} onMouseEnter={()=>setHov(true)} onMouseLeave={()=>setHov(false)}
      style={{ cursor:'pointer', transform:hov?'translateY(-3px)':'none',
        transition:'all .22s ease', animation:'fadeIn .3s ease both' }}>
      <div style={{ width:'100%', aspectRatio:'2/3', borderRadius:8, overflow:'hidden',
        boxShadow:hov?`0 12px 32px ${cat.color}28,0 4px 12px rgba(28,21,9,.12)`:'0 3px 12px rgba(28,21,9,.09)',
        border:`1px solid ${hov?cat.color+'44':C.border}`, transition:'all .22s', position:'relative' }}>
        {book.cover
          ? <img src={book.cover} alt={book.title} style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }} />
          : <Placeholder category={book.category} title={book.title} />}
        {book.saga && (
          <div style={{ position:'absolute', top:5, right:5, background:'rgba(255,255,255,.92)',
            color:cat.color, fontSize:9, fontWeight:700, padding:'2px 6px', borderRadius:4 }}>T.{book.saga.volume}</div>
        )}
      </div>
      <div style={{ marginTop:8 }}>
        <div style={{ fontFamily:FONT_SERIF, fontSize:12, fontWeight:500, color:C.text, lineHeight:1.35,
          display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{book.title}</div>
        <div style={{ fontSize:11, color:C.textMuted, marginTop:2, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.author}</div>
      </div>
    </div>
  );
};

// ── Book Detail Modal ─────────────────────────────────────────────────────────

const BookModal = ({ book, onClose, onSave, onDelete }) => {
  const [edit, setEdit] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [form, setForm] = useState({ ...book });
  const cat = CATS[form.category] || CATS.livre;
  const f = (k) => (v) => setForm(p => ({ ...p, [k]:v }));
  const fSaga = (k) => (v) => setForm(p => ({
    ...p, saga:p.saga?{...p.saga,[k]:k==='name'?v:(parseInt(v)||null)}:{name:'',volume:1,totalVolumes:null,[k]:k==='name'?v:(parseInt(v)||null)}
  }));
  return (
    <Modal onClose={onClose} width={600}>
      <ModalHeader title={edit?'Modifier':'Détail'} subtitle={!edit?book.author:undefined} onClose={onClose} />
      <div style={{ overflowY:'auto', padding:24, display:'flex', flexDirection:'column', gap:20 }}>
        {!edit ? (
          <div style={{ display:'flex', gap:20 }}>
            <div style={{ width:110, height:165, borderRadius:8, overflow:'hidden', border:`1px solid ${C.border}`,
              boxShadow:'0 4px 16px rgba(28,21,9,.1)', flexShrink:0 }}>
              {book.cover ? <img src={book.cover} alt={book.title} style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                : <Placeholder category={book.category} title={book.title} />}
            </div>
            <div style={{ flex:1, display:'flex', flexDirection:'column', gap:12 }}>
              <div style={{ fontFamily:FONT_DISPLAY, fontSize:19, fontWeight:700, color:C.text, lineHeight:1.3 }}>{book.title}</div>
              <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                <Badge category={book.category} />
                {book.saga && (
                  <span style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'3px 10px', borderRadius:20,
                    background:cat.color+'12', border:`1px solid ${cat.color}28`, color:cat.color, fontSize:11, fontWeight:600 }}>
                    📚 {book.saga.name} — T.{book.saga.volume}{book.saga.totalVolumes?`/${book.saga.totalVolumes}`:''}
                  </span>
                )}
              </div>
              {book.summary
                ? <p style={{ fontSize:13, color:C.textSub, lineHeight:1.75, fontFamily:FONT_SERIF,
                    display:'-webkit-box', WebkitLineClamp:7, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{book.summary}</p>
                : <p style={{ fontSize:13, color:C.textMuted, fontStyle:'italic' }}>Aucun résumé disponible.</p>}
              {book.publishedDate && <span style={{ fontSize:11, color:C.textMuted }}>📅 {book.publishedDate}</span>}
            </div>
          </div>
        ) : (
          <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
              <div style={{ gridColumn:'1/-1' }}><Input label="Titre" value={form.title} onChange={f('title')} /></div>
              <Input label="Auteur" value={form.author} onChange={f('author')} />
              <Select label="Catégorie" value={form.category} onChange={f('category')}
                options={[{value:'livre',label:'Livre'},{value:'bd',label:'BD'},{value:'comic',label:'Comic'},{value:'manga',label:'Manga'}]} />
              <div style={{ gridColumn:'1/-1' }}><Input label="URL jaquette" value={form.cover||''} onChange={f('cover')} /></div>
              <div style={{ gridColumn:'1/-1' }}><Input label="Résumé" value={form.summary||''} onChange={f('summary')} multiline rows={4} /></div>
            </div>
            <div style={{ borderTop:`1px solid ${C.border}`, paddingTop:14 }}>
              <div style={{ fontSize:11, fontWeight:600, color:C.textSub, letterSpacing:'.05em', textTransform:'uppercase', marginBottom:10 }}>Saga</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 90px 90px', gap:10 }}>
                <Input label="Nom" value={form.saga?.name||''} onChange={fSaga('name')} />
                <Input label="Tome" value={form.saga?.volume||''} onChange={fSaga('volume')} type="number" />
                <Input label="Total" value={form.saga?.totalVolumes||''} onChange={fSaga('totalVolumes')} type="number" />
              </div>
            </div>
          </div>
        )}
        <div style={{ display:'flex', justifyContent:'space-between', paddingTop:4, borderTop:`1px solid ${C.border}` }}>
          {confirmDel ? (
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontSize:13, color:C.danger, fontWeight:500 }}>Confirmer ?</span>
              <Btn variant="danger" sm onClick={()=>{onDelete(book.id);onClose()}}>Supprimer</Btn>
              <Btn variant="ghost" sm onClick={()=>setConfirmDel(false)}>Annuler</Btn>
            </div>
          ) : <Btn variant="danger" sm onClick={()=>setConfirmDel(true)}>🗑 Supprimer</Btn>}
          <div style={{ display:'flex', gap:8 }}>
            {edit ? (
              <><Btn variant="ghost" sm onClick={()=>{setEdit(false);setForm({...book})}}>Annuler</Btn>
              <Btn variant="success" sm onClick={()=>{onSave({...form});onClose()}}>✓ Enregistrer</Btn></>
            ) : <Btn variant="ghost" sm onClick={()=>setEdit(true)}>✏️ Modifier</Btn>}
          </div>
        </div>
      </div>
    </Modal>
  );
};

// ── Scan Modal ────────────────────────────────────────────────────────────────

const ScanModal = ({ onClose, onAdd }) => {
  const [step, setStep] = useState('upload');
  const [detected, setDetected] = useState([]);
  const [progress, setProgress] = useState({ current:0, total:0, label:'' });
  const [editIdx, setEditIdx] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef();

  const processImage = async (file) => {
    setStep('analyzing');
    setProgress({ current:0, total:1, label:'Analyse de la photo...' });
    try {
      const base64 = await toBase64(file);
      const { books: raw = [] } = await api.scan(base64, file.type||'image/jpeg');
      if (!raw.length) { alert('Aucun ouvrage détecté. Réessayez avec une photo plus nette.'); setStep('upload'); return; }
      setProgress({ current:0, total:raw.length, label:'Récupération des métadonnées...' });
      const enriched = [];
      for (let i = 0; i < raw.length; i++) {
        const r = raw[i];
        setProgress({ current:i+1, total:raw.length, label:`« ${r.title.slice(0,28)}... »` });
        try {
          const { books } = await api.fetchBook(r.title, r.author, r.category);
          enriched.push(books?.[0] ? { id:uid(), ...books[0], category:r.category, addedAt:Date.now() }
            : { id:uid(), title:r.title, author:r.author||'Auteur inconnu', category:r.category, cover:null, summary:null, saga:null, addedAt:Date.now() });
        } catch {
          enriched.push({ id:uid(), title:r.title, author:r.author||'Auteur inconnu', category:r.category, cover:null, summary:null, saga:null, addedAt:Date.now() });
        }
        await new Promise(r => setTimeout(r, 100));
      }
      setDetected(enriched); setStep('review');
    } catch (err) { alert('Erreur : ' + err.message); setStep('upload'); }
  };

  const ef = (k) => (v) => setEditForm(p => ({ ...p, [k]:v }));

  return (
    <Modal onClose={onClose} width={660}>
      <ModalHeader title={step==='upload'?'📷 Scanner une photo':step==='analyzing'?'Analyse en cours...':`${detected.length} ouvrage(s) détecté(s)`} onClose={onClose} />
      <div style={{ padding:24, overflowY:'auto', display:'flex', flexDirection:'column', gap:20 }}>
        {step==='upload' && (
          <div onDragOver={e=>{e.preventDefault();setDragOver(true)}} onDragLeave={()=>setDragOver(false)}
            onDrop={e=>{e.preventDefault();setDragOver(false);const f=e.dataTransfer.files[0];if(f?.type.startsWith('image/'))processImage(f)}}
            onClick={()=>inputRef.current?.click()}
            style={{ border:`2px dashed ${dragOver?C.accent:C.borderMid}`, borderRadius:14, padding:52,
              textAlign:'center', cursor:'pointer', background:dragOver?C.accentLight:'transparent', transition:'all .2s' }}>
            <input ref={inputRef} type="file" accept="image/*" style={{ display:'none' }}
              onChange={e=>e.target.files[0]&&processImage(e.target.files[0])} />
            <div style={{ fontSize:36, marginBottom:12 }}>📷</div>
            <div style={{ fontFamily:FONT_DISPLAY, fontSize:17, fontWeight:600, color:C.text, marginBottom:6 }}>Déposez une photo de votre bibliothèque</div>
            <div style={{ fontSize:13, color:C.textSub }}>ou cliquez pour sélectionner une image</div>
            <div style={{ fontSize:11, color:C.textMuted, marginTop:10 }}>JPG, PNG, HEIC · Tous les ouvrages détectés automatiquement</div>
          </div>
        )}
        {step==='analyzing' && (
          <div style={{ textAlign:'center', padding:'44px 20px', display:'flex', flexDirection:'column', alignItems:'center', gap:18 }}>
            <Spinner size={48} color={C.accent} />
            <div>
              <div style={{ fontFamily:FONT_DISPLAY, fontSize:16, color:C.text }}>{progress.label}</div>
              {progress.total>1 && <div style={{ fontSize:13, color:C.textSub, marginTop:6 }}>{progress.current} / {progress.total}</div>}
            </div>
            {progress.total>1 && (
              <div style={{ width:'100%', maxWidth:300, height:3, background:C.border, borderRadius:2 }}>
                <div style={{ height:'100%', borderRadius:2, background:C.accent, transition:'width .3s', width:`${(progress.current/progress.total)*100}%` }} />
              </div>
            )}
          </div>
        )}
        {step==='review' && editIdx===null && (
          <>
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {detected.map((book, i) => (
                <div key={book.id} style={{ display:'flex', alignItems:'center', gap:12, background:C.surfaceHigh,
                  borderRadius:10, padding:'10px 14px', border:`1px solid ${C.border}`,
                  animation:`fadeIn .25s ease ${i*0.04}s both` }}>
                  <div style={{ width:36, height:52, borderRadius:4, overflow:'hidden', border:`1px solid ${C.border}`, flexShrink:0 }}>
                    {book.cover ? <img src={book.cover} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                      : <Placeholder category={book.category} title={book.title} />}
                  </div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontFamily:FONT_SERIF, fontSize:13, fontWeight:500, color:C.text, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.title}</div>
                    <div style={{ fontSize:11, color:C.textSub, marginTop:2 }}>{book.author}</div>
                    <div style={{ display:'flex', gap:5, marginTop:5 }}>
                      <Badge category={book.category} sm />
                      {book.saga && <span style={{ fontSize:10, color:C.textMuted, background:C.surface, border:`1px solid ${C.border}`, padding:'2px 6px', borderRadius:4 }}>{book.saga.name} T.{book.saga.volume}</span>}
                    </div>
                  </div>
                  <Btn variant="ghost" sm onClick={()=>{setEditIdx(i);setEditForm({...book})}}>✏️</Btn>
                  <Btn variant="danger" sm onClick={()=>setDetected(d=>d.filter(b=>b.id!==book.id))}>🗑</Btn>
                </div>
              ))}
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', borderTop:`1px solid ${C.border}`, paddingTop:16 }}>
              <Btn variant="ghost" onClick={onClose}>Annuler</Btn>
              <Btn variant="primary" onClick={()=>{onAdd(detected);onClose()}}>✓ Ajouter {detected.length} ouvrage(s)</Btn>
            </div>
          </>
        )}
        {step==='review' && editIdx!==null && editForm && (
          <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
              <div style={{ gridColumn:'1/-1' }}><Input label="Titre" value={editForm.title} onChange={ef('title')} /></div>
              <Input label="Auteur" value={editForm.author} onChange={ef('author')} />
              <Select label="Catégorie" value={editForm.category} onChange={ef('category')}
                options={[{value:'livre',label:'Livre'},{value:'bd',label:'BD'},{value:'comic',label:'Comic'},{value:'manga',label:'Manga'}]} />
            </div>
            <div style={{ display:'flex', justifyContent:'flex-end', gap:8, borderTop:`1px solid ${C.border}`, paddingTop:14 }}>
              <Btn variant="ghost" onClick={()=>{setEditIdx(null);setEditForm(null)}}>Annuler</Btn>
              <Btn variant="success" onClick={()=>{setDetected(d=>d.map((b,i)=>i===editIdx?{...editForm}:b));setEditIdx(null);setEditForm(null)}}>✓ Valider</Btn>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

// ── Text Search Modal ─────────────────────────────────────────────────────────

const SearchAddModal = ({ onClose, onAdd }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('livre');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const search = async () => {
    if (!query.trim()) return;
    setLoading(true); setSearched(true);
    const { books } = await api.searchBooks(query);
    setResults(books || []); setLoading(false);
  };

  return (
    <Modal onClose={onClose} width={620}>
      <ModalHeader title="🔍 Rechercher un ouvrage" subtitle="Recherche dans Google Books" onClose={onClose} />
      <div style={{ padding:20, display:'flex', flexDirection:'column', gap:16, overflowY:'auto' }}>
        <div style={{ display:'flex', gap:10 }}>
          <input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>e.key==='Enter'&&search()}
            placeholder="Titre, auteur, ISBN..."
            style={{ flex:1, background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8,
              padding:'10px 14px', color:C.text, fontSize:14, outline:'none' }}
            onFocus={e=>e.target.style.borderColor=C.accent} onBlur={e=>e.target.style.borderColor=C.border} />
          <Select label="" value={category} onChange={setCategory}
            options={[{value:'livre',label:'📖 Livre'},{value:'bd',label:'🎨 BD'},{value:'comic',label:'💥 Comic'},{value:'manga',label:'⛩️ Manga'}]} />
          <Btn variant="primary" onClick={search} disabled={loading||!query.trim()}>
            {loading ? <Spinner size={14} color="#fff" /> : '🔍'} Chercher
          </Btn>
        </div>
        {loading && <div style={{ textAlign:'center', padding:'32px', color:C.textMuted, display:'flex', alignItems:'center', justifyContent:'center', gap:12 }}><Spinner size={20} /> Recherche...</div>}
        {!loading && searched && results.length===0 && (
          <div style={{ textAlign:'center', padding:'32px', color:C.textMuted }}>
            <div style={{ fontSize:32, marginBottom:10 }}>🔍</div>Aucun résultat pour « {query} »
          </div>
        )}
        {!loading && results.length>0 && (
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            <div style={{ fontSize:12, color:C.textMuted }}>{results.length} résultat(s)</div>
            {results.map((book, i) => (
              <div key={i} style={{ display:'flex', gap:14, padding:'12px 14px', background:C.surfaceHigh,
                borderRadius:10, border:`1px solid ${C.border}`, animation:`fadeIn .2s ease ${i*0.03}s both` }}>
                <div style={{ width:44, height:64, borderRadius:5, overflow:'hidden', border:`1px solid ${C.border}`, flexShrink:0 }}>
                  {book.cover ? <img src={book.cover} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                    : <Placeholder category={category} title={book.title} />}
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontFamily:FONT_SERIF, fontSize:13, fontWeight:500, color:C.text,
                    display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{book.title}</div>
                  <div style={{ fontSize:12, color:C.textSub, marginTop:3 }}>{book.author}</div>
                  {book.saga && <div style={{ fontSize:11, color:C.textMuted, marginTop:4 }}>📚 {book.saga.name} T.{book.saga.volume}</div>}
                  {book.summary && <div style={{ fontSize:11, color:C.textMuted, marginTop:4, lineHeight:1.5,
                    display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{book.summary}</div>}
                </div>
                <div style={{ display:'flex', alignItems:'center', flexShrink:0 }}>
                  <Btn variant="soft" sm onClick={()=>{onAdd([{id:uid(),...book,category,addedAt:Date.now()}]);onClose()}}>+ Ajouter</Btn>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};

// ── Manual Add Modal ──────────────────────────────────────────────────────────

const ManualAddModal = ({ onClose, onAdd }) => {
  const [form, setForm] = useState({ title:'', author:'', category:'livre', cover:'', summary:'', publishedDate:'' });
  const [hasSaga, setHasSaga] = useState(false);
  const [saga, setSaga] = useState({ name:'', volume:'', totalVolumes:'' });
  const f = (k) => (v) => setForm(p => ({ ...p, [k]:v }));
  const fs = (k) => (v) => setSaga(p => ({ ...p, [k]:v }));
  const valid = form.title.trim() && form.author.trim();
  const submit = () => {
    const book = { id:uid(), ...form, addedAt:Date.now(),
      saga: hasSaga && saga.name ? { name:saga.name, volume:parseInt(saga.volume)||1, totalVolumes:parseInt(saga.totalVolumes)||null } : null };
    onAdd([book]); onClose();
  };
  return (
    <Modal onClose={onClose} width={560}>
      <ModalHeader title="✍️ Saisie manuelle" subtitle="Renseignez les informations de l'ouvrage" onClose={onClose} />
      <div style={{ padding:24, overflowY:'auto', display:'flex', flexDirection:'column', gap:14 }}>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
          <div style={{ gridColumn:'1/-1' }}><Input label="Titre *" value={form.title} onChange={f('title')} placeholder="ex: Le Petit Prince" /></div>
          <Input label="Auteur *" value={form.author} onChange={f('author')} placeholder="ex: Saint-Exupéry" />
          <Select label="Catégorie" value={form.category} onChange={f('category')}
            options={[{value:'livre',label:'📖 Livre'},{value:'bd',label:'🎨 BD'},{value:'comic',label:'💥 Comic'},{value:'manga',label:'⛩️ Manga'}]} />
          <div style={{ gridColumn:'1/-1' }}><Input label="URL jaquette" value={form.cover} onChange={f('cover')} placeholder="https://..." hint="Optionnel" /></div>
          <div style={{ gridColumn:'1/-1' }}><Input label="Résumé" value={form.summary} onChange={f('summary')} multiline rows={3} /></div>
          <Input label="Année de publication" value={form.publishedDate} onChange={f('publishedDate')} placeholder="ex: 1943" />
        </div>
        <div style={{ borderTop:`1px solid ${C.border}`, paddingTop:14 }}>
          <label style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', userSelect:'none' }}>
            <input type="checkbox" checked={hasSaga} onChange={e=>setHasSaga(e.target.checked)} style={{ accentColor:C.accent, width:14, height:14 }} />
            <span style={{ fontSize:13, color:C.textSub, fontWeight:500 }}>Appartient à une saga / série</span>
          </label>
          {hasSaga && (
            <div style={{ display:'grid', gridTemplateColumns:'1fr 80px 80px', gap:10, marginTop:12 }}>
              <Input label="Nom de la saga" value={saga.name} onChange={fs('name')} placeholder="ex: Harry Potter" />
              <Input label="Tome n°" value={saga.volume} onChange={fs('volume')} type="number" />
              <Input label="Total" value={saga.totalVolumes} onChange={fs('totalVolumes')} type="number" />
            </div>
          )}
        </div>
        <div style={{ display:'flex', justifyContent:'flex-end', gap:10, borderTop:`1px solid ${C.border}`, paddingTop:14 }}>
          <Btn variant="ghost" onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={submit} disabled={!valid}>✓ Ajouter l'ouvrage</Btn>
        </div>
      </div>
    </Modal>
  );
};

// ── Sagas View ────────────────────────────────────────────────────────────────

const SagasView = ({ books, onSelect }) => {
  const [filter, setFilter] = useState('all');
  const filtered = filter==='all' ? books : books.filter(b=>b.category===filter);
  const { authorGroups, sagaGroups, standaloneGroups } = groupBooksForSagas(filtered);

  const GroupBlock = ({ group }) => {
    const [open, setOpen] = useState(true);
    const cat = CATS[group.category] || CATS.livre;
    return (
      <div style={{ background:C.surface, borderRadius:12, border:`1px solid ${C.border}`, overflow:'hidden', animation:'fadeIn .3s ease both' }}>
        <div onClick={()=>setOpen(o=>!o)} style={{ display:'flex', alignItems:'center', justifyContent:'space-between',
          padding:'13px 18px', cursor:'pointer', borderBottom:open?`1px solid ${C.border}`:'none',
          background:`linear-gradient(90deg,${cat.color}08,transparent)`, transition:'background .2s' }}
          onMouseEnter={e=>e.currentTarget.style.background=`linear-gradient(90deg,${cat.color}12,transparent)`}
          onMouseLeave={e=>e.currentTarget.style.background=`linear-gradient(90deg,${cat.color}08,transparent)`}>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ width:3, height:34, borderRadius:2, background:cat.color }} />
            <div>
              <div style={{ fontFamily:FONT_DISPLAY, fontSize:15, fontWeight:600, color:C.text }}>{group.name}</div>
              <div style={{ fontSize:11, color:C.textSub, marginTop:2 }}>
                {group.type==='saga'?`${group.books.length} tome(s)`:group.type==='author'?`${group.books.length} livre(s)`:`${group.books.length} ouvrage(s)`}
                {group.type==='saga'&&group.books[0]?.saga?.totalVolumes?` sur ${group.books[0].saga.totalVolumes}`:''}
              </div>
            </div>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
            <Badge category={group.category} sm />
            <span style={{ color:C.textMuted, fontSize:14, transition:'transform .2s', display:'inline-block', transform:open?'rotate(90deg)':'none' }}>›</span>
          </div>
        </div>
        {open && (
          <div style={{ padding:'6px 10px 10px' }}>
            {group.books.map(book => <BookCard key={book.id} book={book} showCover={false} compact onClick={onSelect} />)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
      <div style={{ display:'flex', gap:7, flexWrap:'wrap' }}>
        {Object.entries(CATS).map(([id, c]) => (
          <button key={id} onClick={()=>setFilter(id)}
            style={{ padding:'5px 14px', borderRadius:20, border:`1px solid ${filter===id?c.color+'55':C.border}`,
              background:filter===id?c.color+'12':'transparent', color:filter===id?c.color:C.textSub,
              fontSize:12, fontWeight:filter===id?600:400, cursor:'pointer', transition:'all .18s',
              display:'flex', alignItems:'center', gap:5 }}>
            {c.icon} {c.label}
          </button>
        ))}
      </div>
      {(filter==='all'||filter==='livre') && authorGroups.length>0 && (
        <div>
          <div style={{ fontFamily:FONT_DISPLAY, fontSize:11, fontWeight:600, color:C.textMuted,
            letterSpacing:'.08em', textTransform:'uppercase', marginBottom:12, paddingLeft:4 }}>
            📖 Livres — par auteur
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {authorGroups.map((g,i) => <GroupBlock key={i} group={g} />)}
          </div>
        </div>
      )}
      {sagaGroups.length>0 && (
        <div style={{ marginTop: authorGroups.length>0?16:0 }}>
          <div style={{ fontFamily:FONT_DISPLAY, fontSize:11, fontWeight:600, color:C.textMuted,
            letterSpacing:'.08em', textTransform:'uppercase', marginBottom:12, paddingLeft:4 }}>
            🎭 Sagas & Séries
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {sagaGroups.map((g,i) => <GroupBlock key={i} group={g} />)}
          </div>
        </div>
      )}
      {standaloneGroups.length>0 && (
        <div style={{ marginTop:16 }}>
          <div style={{ fontFamily:FONT_DISPLAY, fontSize:11, fontWeight:600, color:C.textMuted,
            letterSpacing:'.08em', textTransform:'uppercase', marginBottom:12, paddingLeft:4 }}>Standalone</div>
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {standaloneGroups.map((g,i) => <GroupBlock key={i} group={g} />)}
          </div>
        </div>
      )}
      {authorGroups.length===0 && sagaGroups.length===0 && standaloneGroups.length===0 && (
        <div style={{ textAlign:'center', padding:'60px 20px', color:C.textMuted }}>
          <div style={{ fontSize:36, marginBottom:12 }}>📚</div>
          <div style={{ fontFamily:FONT_DISPLAY, fontSize:16, color:C.textSub }}>Aucun ouvrage dans cette catégorie</div>
        </div>
      )}
    </div>
  );
};

// ── Missing Volumes View ──────────────────────────────────────────────────────

const MissingVolumesView = ({ books }) => {
  const missing = getMissingVolumes(books);
  if (!missing.length) return (
    <div style={{ textAlign:'center', padding:'80px 20px' }}>
      <div style={{ fontSize:48, marginBottom:16 }}>🎉</div>
      <div style={{ fontFamily:FONT_DISPLAY, fontSize:18, color:C.textSub, fontWeight:600 }}>Toutes vos sagas sont complètes !</div>
      <div style={{ fontSize:13, color:C.textMuted, marginTop:8 }}>Aucun tome manquant détecté.</div>
    </div>
  );
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
      <div style={{ fontSize:13, color:C.textSub }}>{missing.length} saga(s) incomplète(s)</div>
      {missing.map((saga, i) => {
        const cat = CATS[saga.category] || CATS.livre;
        return (
          <div key={i} style={{ background:C.surface, borderRadius:12, border:`1px solid ${C.border}`, overflow:'hidden', animation:`fadeIn .3s ease ${i*0.05}s both` }}>
            <div style={{ background:`linear-gradient(90deg,${cat.color}10,transparent)`, padding:'14px 18px',
              borderBottom:`1px solid ${C.border}`, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                <div style={{ width:3, height:36, borderRadius:2, background:cat.color }} />
                <div>
                  <div style={{ fontFamily:FONT_DISPLAY, fontSize:15, fontWeight:600, color:C.text }}>{saga.name}</div>
                  <div style={{ fontSize:12, color:C.textSub, marginTop:2 }}>{saga.owned.length} possédé(s) sur {saga.total} · {saga.missing.length} manquant(s)</div>
                </div>
              </div>
              <Badge category={saga.category} />
            </div>
            <div style={{ padding:'14px 18px' }}>
              <div style={{ fontSize:11, fontWeight:600, color:C.textMuted, letterSpacing:'.05em', textTransform:'uppercase', marginBottom:10 }}>Tomes manquants</div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:6, marginBottom:12 }}>
                {saga.missing.map(n => (
                  <span key={n} style={{ padding:'4px 12px', borderRadius:6, fontSize:12, fontWeight:600,
                    background:cat.color+'14', border:`1px dashed ${cat.color}40`, color:cat.color }}>Tome {n}</span>
                ))}
              </div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
                {Array.from({length:saga.total},(_,i)=>i+1).map(n => (
                  <div key={n} style={{ width:24, height:24, borderRadius:4, fontSize:9, fontWeight:700,
                    display:'flex', alignItems:'center', justifyContent:'center',
                    background:saga.owned.includes(n)?cat.color+'22':'transparent',
                    border:`1px solid ${saga.owned.includes(n)?cat.color+'44':C.border}`,
                    color:saga.owned.includes(n)?cat.color:C.textMuted }}>{n}</div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ── AI Chat View ──────────────────────────────────────────────────────────────

const AIChatView = ({ books }) => {
  const [input, setInput] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef();

  const suggestions = [
    'Quels auteurs ai-je le plus dans ma bibliothèque ?',
    'Liste les ouvrages de Romain Gary que je n\'ai pas encore',
    'Quelles sagas sont incomplètes ?',
    'Recommande-moi des livres selon mes goûts',
    'Combien d\'ouvrages par catégorie ?',
    'Quel est le livre le plus récent que j\'ai ajouté ?',
  ];

  const send = async (q = input.trim()) => {
    if (!q || loading) return;
    setInput('');
    const userMsg = { role:'user', content:q };
    setHistory(h => [...h, userMsg]);
    setLoading(true);
    try {
      const { answer } = await api.chat(q, books, history);
      setHistory(h => [...h, { role:'assistant', content:answer }]);
    } catch (err) {
      setHistory(h => [...h, { role:'assistant', content:`❌ Erreur : ${err.message}` }]);
    }
    setLoading(false);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior:'smooth' }), 100);
  };

  const renderMsg = (text) => text.split('\n').map((line, i) => {
    const isBullet = /^[-•*]\s/.test(line);
    const html = line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/^[-•*]\s/,'');
    return <div key={i} style={{ marginBottom:3, paddingLeft:isBullet?16:0, position:'relative' }}>
      {isBullet && <span style={{ position:'absolute', left:4, color:C.accent, fontWeight:700 }}>·</span>}
      <span dangerouslySetInnerHTML={{ __html:html }} />
    </div>;
  });

  return (
    <div style={{ display:'flex', flexDirection:'column', maxHeight:'calc(100vh - 200px)' }}>
      <div style={{ background:`linear-gradient(135deg,${C.ai}0e,${C.ai}05)`,
        border:`1px solid ${C.ai}22`, borderRadius:12, padding:'14px 18px', marginBottom:16,
        display:'flex', alignItems:'center', gap:12 }}>
        <div style={{ fontSize:22 }}>✨</div>
        <div>
          <div style={{ fontFamily:FONT_DISPLAY, fontSize:14, fontWeight:600, color:C.text }}>Assistant Bibliothécaire IA</div>
          <div style={{ fontSize:12, color:C.textSub, marginTop:2 }}>
            {books.length} ouvrage(s) indexé(s) · Posez vos questions en langage naturel
          </div>
        </div>
      </div>
      <div style={{ flex:1, overflowY:'auto', display:'flex', flexDirection:'column', gap:14, paddingBottom:8, minHeight:200, maxHeight:480 }}>
        {history.length===0 ? (
          <div>
            <div style={{ fontSize:12, color:C.textMuted, marginBottom:12 }}>Suggestions :</div>
            <div style={{ display:'flex', flexWrap:'wrap', gap:8 }}>
              {suggestions.map((s, i) => (
                <button key={i} onClick={()=>send(s)}
                  style={{ padding:'7px 13px', borderRadius:20, background:C.surfaceHigh,
                    border:`1px solid ${C.border}`, color:C.textSub, fontSize:12,
                    cursor:'pointer', transition:'all .18s', fontFamily:FONT_BODY, textAlign:'left' }}
                  onMouseEnter={e=>{e.currentTarget.style.background=C.surfaceHov;e.currentTarget.style.borderColor=C.ai+'44';e.currentTarget.style.color=C.ai}}
                  onMouseLeave={e=>{e.currentTarget.style.background=C.surfaceHigh;e.currentTarget.style.borderColor=C.border;e.currentTarget.style.color=C.textSub}}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : history.map((msg, i) => (
          <div key={i} style={{ display:'flex', justifyContent:msg.role==='user'?'flex-end':'flex-start', animation:'fadeIn .25s ease both' }}>
            {msg.role==='assistant' && (
              <div style={{ width:28, height:28, borderRadius:'50%', background:`${C.ai}14`,
                border:`1px solid ${C.ai}28`, display:'flex', alignItems:'center', justifyContent:'center',
                fontSize:13, flexShrink:0, marginRight:10, marginTop:4 }}>✨</div>
            )}
            <div style={{ maxWidth:'78%', padding:'11px 16px', borderRadius:12,
              background:msg.role==='user'?C.accent:C.surface,
              color:msg.role==='user'?'#fff':C.text,
              border:msg.role==='user'?'none':`1px solid ${C.border}`,
              fontSize:13, lineHeight:1.75, fontFamily:FONT_SERIF,
              borderTopRightRadius:msg.role==='user'?3:12,
              borderTopLeftRadius:msg.role==='assistant'?3:12,
              boxShadow:msg.role==='assistant'?'0 2px 8px rgba(28,21,9,.06)':'none' }}>
              {msg.role==='assistant' ? renderMsg(msg.content) : msg.content}
            </div>
          </div>
        ))}
        {loading && (
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ width:28, height:28, borderRadius:'50%', background:`${C.ai}14`, border:`1px solid ${C.ai}28`,
              display:'flex', alignItems:'center', justifyContent:'center', fontSize:13 }}>✨</div>
            <div style={{ padding:'11px 16px', borderRadius:12, borderTopLeftRadius:3, background:C.surface,
              border:`1px solid ${C.border}`, display:'flex', alignItems:'center', gap:8, color:C.textMuted, fontSize:13 }}>
              <Spinner size={13} color={C.ai} /> En train de réfléchir...
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>
      <div style={{ borderTop:`1px solid ${C.border}`, paddingTop:14, display:'flex', gap:10 }}>
        <input value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>e.key==='Enter'&&!e.shiftKey&&send()}
          placeholder="Posez une question sur votre bibliothèque..." disabled={loading}
          style={{ flex:1, background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8,
            padding:'11px 14px', color:C.text, fontSize:14, outline:'none', fontFamily:FONT_BODY }}
          onFocus={e=>e.target.style.borderColor=C.ai} onBlur={e=>e.target.style.borderColor=C.border} />
        <Btn variant="ai" onClick={()=>send()} disabled={!input.trim()||loading}>
          {loading ? <Spinner size={14} color={C.ai} /> : '↵'} Envoyer
        </Btn>
        {history.length>0 && <Btn variant="ghost" sm onClick={()=>setHistory([])}>🗑</Btn>}
      </div>
    </div>
  );
};

// ── Main App ──────────────────────────────────────────────────────────────────

export default function App() {
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('library');
  const [category, setCategory] = useState('all');
  const [showCovers, setShowCovers] = useState(true);
  const [search, setSearch] = useState('');
  const [addMode, setAddMode] = useState(null);
  const [selected, setSelected] = useState(null);
  const [saving, setSaving] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  useEffect(() => { api.load().then(b => { setBooks(b); setLoading(false); }); }, []);

  const saveBooks = useCallback(async (next) => {
    setBooks(next); setSaving(true);
    await api.save(next);
    setSaving(false);
  }, []);

  const addBooks   = (nb) => saveBooks([...books, ...nb]);
  const updateBook = (u)  => saveBooks(books.map(b => b.id===u.id ? u : b));
  const deleteBook = (id) => saveBooks(books.filter(b => b.id!==id));

  const filtered = books.filter(b => {
    if (category!=='all' && b.category!==category) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q) || b.saga?.name?.toLowerCase().includes(q);
  });

  const missingCount = getMissingVolumes(books).length;

  const TABS = [
    { id:'library', label:'Bibliothèque', count:books.length },
    { id:'sagas',   label:'Sagas & Auteurs' },
    { id:'missing', label:'Tomes manquants', count:missingCount, alert:missingCount>0 },
    { id:'ai',      label:'✨ Recherche IA', special:true },
  ];

  return (
    <div style={{ minHeight:'100vh', background:C.bg }}>

      {/* ── Header ── */}
      <header style={{ background:C.surface, borderBottom:`1px solid ${C.border}`,
        padding:'0 28px', display:'flex', alignItems:'center', gap:20, height:62,
        position:'sticky', top:0, zIndex:100, boxShadow:'0 1px 6px rgba(28,21,9,.06)' }}>
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          <span style={{ fontSize:22 }}>📚</span>
          <span style={{ fontFamily:FONT_DISPLAY, fontSize:21, fontWeight:700, color:C.text, letterSpacing:'-.02em' }}>Ma Bibliothèque</span>
        </div>
        <div style={{ flex:1, maxWidth:400 }}>
          <div style={{ position:'relative' }}>
            <span style={{ position:'absolute', left:11, top:'50%', transform:'translateY(-50%)', fontSize:13, color:C.textMuted }}>🔍</span>
            <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Titre, auteur, saga..."
              style={{ width:'100%', background:C.surfaceHigh, border:`1px solid ${C.border}`, borderRadius:8,
                padding:'8px 12px 8px 33px', color:C.text, fontSize:13, outline:'none' }}
              onFocus={e=>e.target.style.borderColor=C.accent} onBlur={e=>e.target.style.borderColor=C.border} />
          </div>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginLeft:'auto' }}>
          {saving && <div style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:C.textMuted }}><Spinner size={13} /> Sauvegarde...</div>}
          {view==='library' && (
            <button onClick={()=>setShowCovers(s=>!s)}
              style={{ background:showCovers?C.accentLight:'transparent',
                border:`1px solid ${showCovers?C.accent+'44':C.border}`, borderRadius:7,
                padding:'6px 13px', color:showCovers?C.accent:C.textSub, fontSize:12, fontWeight:600, cursor:'pointer', transition:'all .2s' }}>
              {showCovers ? '🖼 Jaquettes' : '📄 Liste'}
            </button>
          )}
          <div style={{ position:'relative' }}>
            <Btn variant="primary" onClick={()=>setAddMenuOpen(o=>!o)}>+ Ajouter ▾</Btn>
            {addMenuOpen && (
              <>
                <div onClick={()=>setAddMenuOpen(false)} style={{ position:'fixed', inset:0, zIndex:50 }} />
                <div style={{ position:'absolute', right:0, top:'calc(100% + 8px)', zIndex:100,
                  background:C.surface, border:`1px solid ${C.border}`, borderRadius:10,
                  boxShadow:'0 8px 24px rgba(28,21,9,.12)', padding:6, minWidth:210,
                  animation:'slideUp .15s ease both' }}>
                  {[
                    { icon:'📷', label:'Scanner une photo',    mode:'scan' },
                    { icon:'🔍', label:'Rechercher un ouvrage', mode:'search' },
                    { icon:'✍️', label:'Saisie manuelle',       mode:'manual' },
                  ].map(opt => (
                    <button key={opt.mode} onClick={()=>{setAddMode(opt.mode);setAddMenuOpen(false)}}
                      style={{ display:'flex', alignItems:'center', gap:10, width:'100%', padding:'10px 14px',
                        background:'transparent', border:'none', color:C.text, fontSize:13,
                        fontFamily:FONT_BODY, borderRadius:7, cursor:'pointer', transition:'background .15s' }}
                      onMouseEnter={e=>e.currentTarget.style.background=C.surfaceHov}
                      onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
                      <span style={{ fontSize:16 }}>{opt.icon}</span> {opt.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* ── Tabs ── */}
      <div style={{ background:C.surface, borderBottom:`1px solid ${C.border}`, padding:'0 28px', display:'flex', gap:0, overflowX:'auto' }}>
        {TABS.map(tab => (
          <button key={tab.id} onClick={()=>setView(tab.id)}
            style={{ padding:'14px 20px', background:'none', border:'none',
              borderBottom:`2px solid ${view===tab.id?(tab.special?C.ai:C.accent):'transparent'}`,
              color:view===tab.id?(tab.special?C.ai:C.text):C.textSub,
              fontSize:13, fontWeight:view===tab.id?600:400, cursor:'pointer', transition:'all .18s',
              whiteSpace:'nowrap', display:'flex', alignItems:'center', gap:8, fontFamily:FONT_BODY }}>
            {tab.label}
            {tab.count > 0 && (
              <span style={{ background:tab.alert?`${C.danger}14`:C.surfaceHigh,
                border:`1px solid ${tab.alert?C.danger+'40':C.border}`,
                color:tab.alert?C.danger:C.textMuted,
                borderRadius:20, padding:'1px 7px', fontSize:10, fontWeight:600 }}>{tab.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* ── Category Filter ── */}
      {view==='library' && (
        <div style={{ background:C.surface, padding:'10px 28px', borderBottom:`1px solid ${C.border}`, display:'flex', gap:7, overflowX:'auto' }}>
          {Object.entries(CATS).map(([id, c]) => {
            const count = id==='all'?books.length:books.filter(b=>b.category===id).length;
            const active = category===id;
            return (
              <button key={id} onClick={()=>setCategory(id)}
                style={{ padding:'5px 14px', borderRadius:20, border:`1px solid ${active?c.color+'55':C.border}`,
                  background:active?c.color+'12':'transparent', color:active?c.color:C.textSub,
                  fontSize:12, fontWeight:active?600:400, cursor:'pointer', transition:'all .18s',
                  whiteSpace:'nowrap', display:'flex', alignItems:'center', gap:5 }}>
                {c.icon} {c.label}
                <span style={{ fontSize:10, color:active?c.color+'99':C.textMuted }}>{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ── Content ── */}
      <main style={{ padding:'24px 28px', maxWidth:1400, margin:'0 auto' }}>
        {loading ? (
          <div style={{ display:'flex', justifyContent:'center', alignItems:'center', height:300, gap:14, color:C.textSub }}>
            <Spinner size={22} /> Chargement...
          </div>
        ) : view==='sagas' ? (
          <SagasView books={books} onSelect={setSelected} />
        ) : view==='missing' ? (
          <MissingVolumesView books={books} />
        ) : view==='ai' ? (
          <AIChatView books={books} />
        ) : filtered.length===0 ? (
          <div style={{ textAlign:'center', padding:'80px 20px' }}>
            <div style={{ fontSize:44, marginBottom:16 }}>{search?'🔍':'📭'}</div>
            <div style={{ fontFamily:FONT_DISPLAY, fontSize:20, fontWeight:600, color:C.textSub, marginBottom:8 }}>
              {search?'Aucun résultat':'Bibliothèque vide'}
            </div>
            <div style={{ fontSize:13, color:C.textMuted }}>
              {search?`Aucun ouvrage pour « ${search} »`:'Commencez par ajouter vos ouvrages.'}
            </div>
            {!search && (
              <div style={{ display:'flex', gap:10, justifyContent:'center', marginTop:24 }}>
                <Btn variant="primary" onClick={()=>setAddMode('scan')}>📷 Scanner</Btn>
                <Btn variant="ghost" onClick={()=>setAddMode('search')}>🔍 Rechercher</Btn>
                <Btn variant="ghost" onClick={()=>setAddMode('manual')}>✍️ Saisie manuelle</Btn>
              </div>
            )}
          </div>
        ) : showCovers ? (
          <div style={{ display:'grid', gap:20, gridTemplateColumns:'repeat(auto-fill, minmax(130px, 1fr))' }}>
            {filtered.map(book => <BookCard key={book.id} book={book} showCover onClick={setSelected} />)}
          </div>
        ) : (
          <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
            {filtered.map(book => <BookCard key={book.id} book={book} showCover={false} onClick={setSelected} />)}
          </div>
        )}
      </main>

      {addMode==='scan'   && <ScanModal      onClose={()=>setAddMode(null)} onAdd={addBooks} />}
      {addMode==='search' && <SearchAddModal onClose={()=>setAddMode(null)} onAdd={addBooks} />}
      {addMode==='manual' && <ManualAddModal onClose={()=>setAddMode(null)} onAdd={addBooks} />}
      {selected && (
        <BookModal book={selected} onClose={()=>setSelected(null)}
          onSave={b=>{updateBook(b);setSelected(null)}}
          onDelete={id=>{deleteBook(id);setSelected(null)}} />
      )}
    </div>
  );
}
