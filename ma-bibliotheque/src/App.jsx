import { useState, useEffect, useCallback, useRef } from 'react';

// ── Fonts & Global Styles ─────────────────────────────────────────────────────

(function bootstrap() {
  if (!document.getElementById('biblio-fonts')) {
    const l = document.createElement('link');
    l.id = 'biblio-fonts'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400&family=DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500;9..40,600&display=swap';
    document.head.appendChild(l);
  }
  if (!document.getElementById('biblio-styles')) {
    const s = document.createElement('style');
    s.id = 'biblio-styles';
    s.textContent = `
      *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
      html, body, #root { height: 100%; }
      body { font-family: 'DM Sans', system-ui, sans-serif; background: #0C0D1A; color: #EDE8DC; -webkit-font-smoothing: antialiased; }
      ::-webkit-scrollbar { width: 5px; } ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: #252540; border-radius: 3px; }
      @keyframes fadeIn  { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:translateY(0); } }
      @keyframes slideUp { from { opacity:0; transform:translateY(20px); } to { opacity:1; transform:translateY(0); } }
      @keyframes spin    { to { transform:rotate(360deg); } }
      @keyframes pulse   { 0%,100% { opacity:1; } 50% { opacity:.4; } }
      @keyframes shimmer { from { background-position:-200% 0; } to { background-position:200% 0; } }
      input, textarea, select { font-family: inherit; }
      button { cursor: pointer; font-family: inherit; }
    `;
    document.head.appendChild(s);
  }
})();

// ── Design Tokens ─────────────────────────────────────────────────────────────

const C = {
  bg:          '#0C0D1A',
  surface:     '#131424',
  surfaceHigh: '#191A30',
  surfaceHov:  '#1E1F38',
  border:      '#252540',
  borderMid:   '#2E2F54',
  text:        '#EDE8DC',
  textSub:     '#9B9BB8',
  textMuted:   '#5A5A7A',
  accent:      '#C9853A',
  accentHov:   '#D4955A',
  livre:       '#C9853A',
  bd:          '#38B2C8',
  comic:       '#E05A5A',
  manga:       '#9B7FE8',
  success:     '#4DB887',
  danger:      '#E05A5A',
  overlay:     'rgba(8,9,20,0.88)',
};

const FONT_DISPLAY = "'Playfair Display', Georgia, serif";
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

// ── API Layer ─────────────────────────────────────────────────────────────────

const LS_KEY = 'ma-bibliotheque-v1';

const api = {
  async load() {
    try {
      const r = await fetch('/api/data');
      if (r.ok) { const d = await r.json(); return d.books || []; }
    } catch {}
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; }
  },
  async save(books) {
    localStorage.setItem(LS_KEY, JSON.stringify(books));
    try {
      await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ books }),
      });
    } catch {}
  },
  async scan(base64, mediaType) {
    const r = await fetch('/api/vision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: base64, mediaType }),
    });
    if (!r.ok) throw new Error(`Vision error ${r.status}`);
    return r.json();
  },
  async fetchBook(title, author, category) {
    const p = new URLSearchParams({ title, author: author || '', category: category || 'livre' });
    const r = await fetch(`/api/books?${p}`);
    if (!r.ok) return { books: [] };
    return r.json();
  },
};

// ── Small Components ──────────────────────────────────────────────────────────

const Spinner = ({ size = 18, color = C.accent }) => (
  <span style={{ display:'inline-block', width:size, height:size, border:`2px solid ${color}33`,
    borderTop:`2px solid ${color}`, borderRadius:'50%', animation:'spin .8s linear infinite', flexShrink:0 }} />
);

const Badge = ({ category, sm }) => {
  const c = CATS[category] || CATS.livre;
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:3,
      padding: sm ? '2px 7px' : '3px 9px', borderRadius:20,
      background:`${c.color}20`, border:`1px solid ${c.color}40`,
      color:c.color, fontSize: sm ? 10 : 11, fontWeight:600,
      letterSpacing:'.04em', textTransform:'uppercase', whiteSpace:'nowrap' }}>
      {c.icon} {c.label}
    </span>
  );
};

const Placeholder = ({ category, title }) => {
  const c = CATS[category] || CATS.livre;
  return (
    <div style={{ width:'100%', height:'100%', background:`linear-gradient(135deg,${c.color}18,${c.color}08)`,
      border:`1px solid ${c.color}22`, display:'flex', flexDirection:'column',
      alignItems:'center', justifyContent:'center', gap:8, padding:12, textAlign:'center' }}>
      <span style={{ fontSize:26 }}>{c.icon}</span>
      <span style={{ color:C.textMuted, fontSize:10, lineHeight:1.4,
        display:'-webkit-box', WebkitLineClamp:3, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{title}</span>
    </div>
  );
};

const Btn = ({ children, onClick, variant='primary', sm, disabled, style: extra }) => {
  const [hov, setHov] = useState(false);
  const base = {
    display:'inline-flex', alignItems:'center', gap:6,
    padding: sm ? '6px 14px' : '9px 20px',
    borderRadius:8, border:'none', fontFamily:FONT_BODY,
    fontSize: sm ? 12 : 13, fontWeight:600,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? .5 : 1,
    transition:'all .18s ease',
    ...extra,
  };
  const v = {
    primary:   { background: hov ? C.accentHov : C.accent, color:'#fff' },
    ghost:     { background: hov ? C.surfaceHov : 'transparent', color: hov ? C.text : C.textSub, border:`1px solid ${C.border}` },
    danger:    { background: hov ? '#c04545' : C.danger+'22', color: C.danger, border:`1px solid ${C.danger}44` },
    success:   { background: hov ? '#3da870' : C.success+'22', color: C.success, border:`1px solid ${C.success}44` },
  };
  return (
    <button onClick={disabled ? undefined : onClick}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{ ...base, ...v[variant] }}>
      {children}
    </button>
  );
};

const Input = ({ label, value, onChange, placeholder, multiline, rows = 4, type = 'text' }) => (
  <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
    {label && <label style={{ fontSize:11, fontWeight:600, color:C.textSub, letterSpacing:'.05em', textTransform:'uppercase' }}>{label}</label>}
    {multiline ? (
      <textarea value={value} onChange={e => onChange(e.target.value)} rows={rows} placeholder={placeholder}
        style={{ background:C.surface, border:`1px solid ${C.borderMid}`, borderRadius:8, padding:'10px 12px',
          color:C.text, fontSize:13, resize:'vertical', outline:'none', lineHeight:1.6 }} />
    ) : (
      <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        style={{ background:C.surface, border:`1px solid ${C.borderMid}`, borderRadius:8, padding:'9px 12px',
          color:C.text, fontSize:13, outline:'none' }} />
    )}
  </div>
);

const Select = ({ label, value, onChange, options }) => (
  <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
    {label && <label style={{ fontSize:11, fontWeight:600, color:C.textSub, letterSpacing:'.05em', textTransform:'uppercase' }}>{label}</label>}
    <select value={value} onChange={e => onChange(e.target.value)}
      style={{ background:C.surface, border:`1px solid ${C.borderMid}`, borderRadius:8, padding:'9px 12px',
        color:C.text, fontSize:13, outline:'none', appearance:'none' }}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </div>
);

// ── Modal Shell ───────────────────────────────────────────────────────────────

const Modal = ({ children, onClose, width = 560 }) => (
  <div onClick={onClose} style={{ position:'fixed', inset:0, background:C.overlay,
    display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, padding:20,
    backdropFilter:'blur(4px)' }}>
    <div onClick={e => e.stopPropagation()} style={{ background:C.surface, borderRadius:16,
      border:`1px solid ${C.borderMid}`, width:'100%', maxWidth:width, maxHeight:'90vh',
      overflow:'hidden', display:'flex', flexDirection:'column', animation:'slideUp .25s ease both' }}>
      {children}
    </div>
  </div>
);

const ModalHeader = ({ title, onClose }) => (
  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between',
    padding:'18px 24px', borderBottom:`1px solid ${C.border}` }}>
    <span style={{ fontFamily:FONT_DISPLAY, fontSize:18, fontWeight:600, color:C.text }}>{title}</span>
    <button onClick={onClose} style={{ background:'none', border:'none', color:C.textMuted,
      fontSize:20, lineHeight:1, padding:'2px 6px', borderRadius:4, transition:'color .15s' }}
      onMouseEnter={e => e.target.style.color=C.text} onMouseLeave={e => e.target.style.color=C.textMuted}>
      ×
    </button>
  </div>
);

// ── Book Card ─────────────────────────────────────────────────────────────────

const BookCard = ({ book, showCover, onClick }) => {
  const [hov, setHov] = useState(false);
  const cat = CATS[book.category] || CATS.livre;

  if (!showCover) {
    return (
      <div onClick={() => onClick(book)}
        onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
        style={{ display:'flex', alignItems:'center', gap:14, padding:'12px 16px',
          background: hov ? C.surfaceHov : C.surface, borderRadius:10,
          border:`1px solid ${hov ? cat.color+'44' : C.border}`,
          cursor:'pointer', transition:'all .2s', animation:'fadeIn .3s ease both' }}>
        <div style={{ width:3, height:40, borderRadius:2, background:cat.color, flexShrink:0 }} />
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontFamily:FONT_DISPLAY, fontSize:14, fontWeight:600, color:C.text,
            whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.title}</div>
          <div style={{ fontSize:12, color:C.textSub, marginTop:2 }}>{book.author}</div>
        </div>
        {book.saga && (
          <span style={{ fontSize:10, color:C.textMuted, background:C.surfaceHigh,
            padding:'2px 7px', borderRadius:4, flexShrink:0, fontWeight:600 }}>
            T.{book.saga.volume}
          </span>
        )}
        <Badge category={book.category} sm />
        <span style={{ color:C.textMuted }}>›</span>
      </div>
    );
  }

  return (
    <div onClick={() => onClick(book)}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{ cursor:'pointer', transform: hov ? 'translateY(-4px) scale(1.02)' : 'none',
        transition:'all .25s ease', animation:'fadeIn .3s ease both' }}>
      <div style={{ width:'100%', aspectRatio:'2/3', borderRadius:8, overflow:'hidden',
        boxShadow: hov ? `0 14px 36px ${cat.color}30,0 4px 14px rgba(0,0,0,.5)` : '0 4px 16px rgba(0,0,0,.4)',
        border:`1px solid ${hov ? cat.color+'44' : C.border}`,
        transition:'box-shadow .25s ease', position:'relative' }}>
        {book.cover
          ? <img src={book.cover} alt={book.title} style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }} />
          : <Placeholder category={book.category} title={book.title} />}
        {book.saga && (
          <div style={{ position:'absolute', top:6, right:6, background:'rgba(0,0,0,.82)',
            color:cat.color, fontSize:9, fontWeight:700, padding:'2px 6px', borderRadius:4,
            backdropFilter:'blur(4px)' }}>
            T.{book.saga.volume}
          </div>
        )}
      </div>
      <div style={{ marginTop:8 }}>
        <div style={{ fontFamily:FONT_DISPLAY, fontSize:12, fontWeight:600, color:C.text,
          lineHeight:1.3, display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>
          {book.title}
        </div>
        <div style={{ fontSize:11, color:C.textMuted, marginTop:3,
          whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.author}</div>
      </div>
    </div>
  );
};

// ── Book Detail / Edit Modal ──────────────────────────────────────────────────

const BookModal = ({ book, onClose, onSave, onDelete }) => {
  const [edit, setEdit] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [form, setForm] = useState({ ...book });
  const cat = CATS[form.category] || CATS.livre;

  const f = (k) => (v) => setForm(p => ({ ...p, [k]: v }));
  const fSaga = (k) => (v) => setForm(p => ({
    ...p, saga: p.saga ? { ...p.saga, [k]: k === 'name' ? v : (parseInt(v) || null) } : { name:'', volume:1, totalVolumes:null, [k]: k === 'name' ? v : (parseInt(v) || null) }
  }));

  return (
    <Modal onClose={onClose} width={600}>
      <ModalHeader title={edit ? 'Modifier l\'ouvrage' : 'Détail'} onClose={onClose} />
      <div style={{ overflowY:'auto', padding:24, display:'flex', flexDirection:'column', gap:20 }}>

        {!edit ? (
          /* ── VIEW MODE ── */
          <div style={{ display:'flex', gap:20 }}>
            <div style={{ width:120, flexShrink:0 }}>
              <div style={{ width:120, height:180, borderRadius:8, overflow:'hidden', border:`1px solid ${C.border}` }}>
                {book.cover
                  ? <img src={book.cover} alt={book.title} style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                  : <Placeholder category={book.category} title={book.title} />}
              </div>
            </div>
            <div style={{ flex:1, display:'flex', flexDirection:'column', gap:10 }}>
              <div>
                <div style={{ fontFamily:FONT_DISPLAY, fontSize:20, fontWeight:700, color:C.text, lineHeight:1.3 }}>{book.title}</div>
                <div style={{ fontSize:14, color:C.textSub, marginTop:4 }}>{book.author}</div>
              </div>
              <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                <Badge category={book.category} />
                {book.saga && (
                  <span style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'3px 10px',
                    borderRadius:20, background:cat.color+'18', border:`1px solid ${cat.color}33`,
                    color:cat.color, fontSize:11, fontWeight:600 }}>
                    📚 {book.saga.name} — Tome {book.saga.volume}{book.saga.totalVolumes ? `/${book.saga.totalVolumes}` : ''}
                  </span>
                )}
              </div>
              {book.summary && (
                <div style={{ fontSize:13, color:C.textSub, lineHeight:1.7,
                  display:'-webkit-box', WebkitLineClamp:6, WebkitBoxOrient:'vertical', overflow:'hidden' }}>
                  {book.summary}
                </div>
              )}
              {book.publishedDate && (
                <div style={{ fontSize:11, color:C.textMuted }}>Publié: {book.publishedDate}</div>
              )}
            </div>
          </div>
        ) : (
          /* ── EDIT MODE ── */
          <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14 }}>
              <div style={{ gridColumn:'1/-1' }}>
                <Input label="Titre" value={form.title} onChange={f('title')} />
              </div>
              <Input label="Auteur" value={form.author} onChange={f('author')} />
              <Select label="Catégorie" value={form.category} onChange={f('category')}
                options={[{value:'livre',label:'Livre'},{value:'bd',label:'BD'},{value:'comic',label:'Comic'},{value:'manga',label:'Manga'}]} />
            </div>
            <Input label="URL de la jaquette" value={form.cover || ''} onChange={f('cover')} placeholder="https://..." />
            <Input label="Résumé" value={form.summary || ''} onChange={f('summary')} multiline rows={4} />
            <div style={{ borderTop:`1px solid ${C.border}`, paddingTop:14 }}>
              <div style={{ fontSize:12, fontWeight:600, color:C.textSub, marginBottom:10,
                letterSpacing:'.05em', textTransform:'uppercase' }}>Saga / Série</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr auto auto', gap:10 }}>
                <Input label="Nom de la saga" value={form.saga?.name || ''} onChange={fSaga('name')} placeholder="ex: Naruto" />
                <Input label="Tome n°" value={form.saga?.volume || ''} onChange={fSaga('volume')} type="number" />
                <Input label="Total tomes" value={form.saga?.totalVolumes || ''} onChange={fSaga('totalVolumes')} type="number" />
              </div>
            </div>
          </div>
        )}

        {/* Actions */}
        <div style={{ display:'flex', justifyContent:'space-between', paddingTop:4,
          borderTop:`1px solid ${C.border}` }}>
          {confirmDel ? (
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontSize:13, color:C.danger }}>Confirmer la suppression ?</span>
              <Btn variant="danger" sm onClick={() => { onDelete(book.id); onClose(); }}>Supprimer</Btn>
              <Btn variant="ghost" sm onClick={() => setConfirmDel(false)}>Annuler</Btn>
            </div>
          ) : (
            <Btn variant="danger" sm onClick={() => setConfirmDel(true)}>🗑 Supprimer</Btn>
          )}
          <div style={{ display:'flex', gap:8 }}>
            {edit ? (
              <>
                <Btn variant="ghost" sm onClick={() => { setEdit(false); setForm({ ...book }); }}>Annuler</Btn>
                <Btn variant="success" sm onClick={() => { onSave({ ...form }); onClose(); }}>✓ Enregistrer</Btn>
              </>
            ) : (
              <Btn variant="ghost" sm onClick={() => setEdit(true)}>✏️ Modifier</Btn>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};

// ── Scan Modal ────────────────────────────────────────────────────────────────

const ScanModal = ({ onClose, onAdd }) => {
  const [step, setStep] = useState('upload'); // upload | analyzing | review
  const [detected, setDetected] = useState([]);
  const [progress, setProgress] = useState({ current: 0, total: 0, label: '' });
  const [editIdx, setEditIdx] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef();

  const processImage = async (file) => {
    setStep('analyzing');
    setProgress({ current: 0, total: 1, label: 'Analyse de la photo...' });
    try {
      const base64 = await toBase64(file);
      const { books: raw = [] } = await api.scan(base64, file.type || 'image/jpeg');

      if (!raw.length) { alert('Aucun ouvrage détecté. Réessayez avec une photo plus nette.'); setStep('upload'); return; }

      setProgress({ current: 0, total: raw.length, label: `Récupération des métadonnées...` });

      const enriched = [];
      for (let i = 0; i < raw.length; i++) {
        const r = raw[i];
        setProgress({ current: i + 1, total: raw.length, label: `« ${r.title.slice(0, 30)}... »` });
        try {
          const { books } = await api.fetchBook(r.title, r.author, r.category);
          if (books?.[0]) {
            enriched.push({ id: uid(), ...books[0], category: r.category, addedAt: Date.now() });
          } else {
            enriched.push({ id: uid(), title: r.title, author: r.author || 'Auteur inconnu',
              category: r.category, cover: null, summary: null, saga: null, addedAt: Date.now() });
          }
        } catch {
          enriched.push({ id: uid(), title: r.title, author: r.author || 'Auteur inconnu',
            category: r.category, cover: null, summary: null, saga: null, addedAt: Date.now() });
        }
        await new Promise(r => setTimeout(r, 120)); // rate-limit courtesy
      }
      setDetected(enriched);
      setStep('review');
    } catch (err) {
      alert('Erreur lors de l\'analyse : ' + err.message);
      setStep('upload');
    }
  };

  const handleDrop = (e) => {
    e.preventDefault(); setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file?.type.startsWith('image/')) processImage(file);
  };

  const removeBook = (id) => setDetected(d => d.filter(b => b.id !== id));

  const startEdit = (i) => { setEditIdx(i); setEditForm({ ...detected[i] }); };
  const saveEdit  = () => {
    setDetected(d => d.map((b, i) => i === editIdx ? { ...editForm } : b));
    setEditIdx(null); setEditForm(null);
  };
  const ef = (k) => (v) => setEditForm(p => ({ ...p, [k]: v }));
  const efSaga = (k) => (v) => setEditForm(p => ({
    ...p, saga: p.saga ? { ...p.saga, [k]: k === 'name' ? v : (parseInt(v)||null) }
                       : { name:'', volume:1, totalVolumes:null, [k]: k === 'name' ? v : (parseInt(v)||null) }
  }));

  return (
    <Modal onClose={onClose} width={680}>
      <ModalHeader
        title={step==='upload' ? 'Scanner une photo' : step==='analyzing' ? 'Analyse en cours...' : `${detected.length} ouvrage(s) détecté(s)`}
        onClose={onClose}
      />
      <div style={{ padding:24, overflowY:'auto', display:'flex', flexDirection:'column', gap:20 }}>

        {step === 'upload' && (
          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => inputRef.current?.click()}
            style={{ border:`2px dashed ${dragOver ? C.accent : C.borderMid}`, borderRadius:14,
              padding:48, textAlign:'center', cursor:'pointer',
              background: dragOver ? C.accent+'0a' : 'transparent',
              transition:'all .2s' }}>
            <input ref={inputRef} type="file" accept="image/*" style={{ display:'none' }}
              onChange={e => e.target.files[0] && processImage(e.target.files[0])} />
            <div style={{ fontSize:40, marginBottom:12 }}>📷</div>
            <div style={{ fontFamily:FONT_DISPLAY, fontSize:18, fontWeight:600, color:C.text, marginBottom:8 }}>
              Déposez une photo de votre bibliothèque
            </div>
            <div style={{ fontSize:13, color:C.textSub }}>ou cliquez pour sélectionner un fichier</div>
            <div style={{ fontSize:11, color:C.textMuted, marginTop:12 }}>
              JPG, PNG, HEIC · Plusieurs ouvrages détectés automatiquement
            </div>
          </div>
        )}

        {step === 'analyzing' && (
          <div style={{ textAlign:'center', padding:'40px 20px', display:'flex', flexDirection:'column',
            alignItems:'center', gap:20 }}>
            <div style={{ position:'relative', width:64, height:64 }}>
              <Spinner size={64} color={C.accent} />
            </div>
            <div>
              <div style={{ fontFamily:FONT_DISPLAY, fontSize:16, fontWeight:600, color:C.text }}>
                {progress.label}
              </div>
              {progress.total > 1 && (
                <div style={{ fontSize:13, color:C.textSub, marginTop:6 }}>
                  {progress.current} / {progress.total}
                </div>
              )}
            </div>
            {progress.total > 1 && (
              <div style={{ width:'100%', maxWidth:320, height:4, background:C.border, borderRadius:2 }}>
                <div style={{ height:'100%', borderRadius:2, background:C.accent,
                  width:`${(progress.current/progress.total)*100}%`, transition:'width .3s' }} />
              </div>
            )}
          </div>
        )}

        {step === 'review' && editIdx === null && (
          <>
            <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
              {detected.map((book, i) => (
                <div key={book.id} style={{ display:'flex', alignItems:'center', gap:14,
                  background:C.surfaceHigh, borderRadius:10, padding:'10px 14px',
                  border:`1px solid ${C.border}`, animation:'fadeIn .3s ease both',
                  animationDelay:`${i*0.04}s` }}>
                  <div style={{ width:40, height:58, borderRadius:5, overflow:'hidden',
                    border:`1px solid ${C.border}`, flexShrink:0 }}>
                    {book.cover
                      ? <img src={book.cover} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} />
                      : <Placeholder category={book.category} title={book.title} />}
                  </div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontFamily:FONT_DISPLAY, fontSize:13, fontWeight:600, color:C.text,
                      whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{book.title}</div>
                    <div style={{ fontSize:11, color:C.textSub, marginTop:2 }}>{book.author}</div>
                    <div style={{ display:'flex', gap:6, marginTop:6, flexWrap:'wrap' }}>
                      <Badge category={book.category} sm />
                      {book.saga && (
                        <span style={{ fontSize:10, color:C.textMuted,
                          background:C.surface, padding:'2px 6px', borderRadius:4 }}>
                          {book.saga.name} T.{book.saga.volume}
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ display:'flex', gap:6, flexShrink:0 }}>
                    <Btn variant="ghost" sm onClick={() => startEdit(i)}>✏️</Btn>
                    <Btn variant="danger" sm onClick={() => removeBook(book.id)}>🗑</Btn>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center',
              borderTop:`1px solid ${C.border}`, paddingTop:16 }}>
              <Btn variant="ghost" onClick={onClose}>Annuler</Btn>
              <Btn variant="primary" onClick={() => { onAdd(detected); onClose(); }}>
                ✓ Ajouter {detected.length} ouvrage(s)
              </Btn>
            </div>
          </>
        )}

        {step === 'review' && editIdx !== null && editForm && (
          <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
            <div style={{ fontSize:13, color:C.textSub, marginBottom:4 }}>
              Modifier les informations de cet ouvrage avant ajout.
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
              <div style={{ gridColumn:'1/-1' }}><Input label="Titre" value={editForm.title} onChange={ef('title')} /></div>
              <Input label="Auteur" value={editForm.author} onChange={ef('author')} />
              <Select label="Catégorie" value={editForm.category} onChange={ef('category')}
                options={[{value:'livre',label:'Livre'},{value:'bd',label:'BD'},{value:'comic',label:'Comic'},{value:'manga',label:'Manga'}]} />
              <div style={{ gridColumn:'1/-1' }}><Input label="URL jaquette" value={editForm.cover||''} onChange={ef('cover')} /></div>
              <div style={{ gridColumn:'1/-1' }}><Input label="Résumé" value={editForm.summary||''} onChange={ef('summary')} multiline rows={3} /></div>
            </div>
            <div style={{ borderTop:`1px solid ${C.border}`, paddingTop:12 }}>
              <div style={{ fontSize:12, fontWeight:600, color:C.textSub, letterSpacing:'.05em',
                textTransform:'uppercase', marginBottom:10 }}>Saga</div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr auto auto', gap:10 }}>
                <Input label="Nom" value={editForm.saga?.name||''} onChange={efSaga('name')} placeholder="ex: One Piece" />
                <Input label="Tome" value={editForm.saga?.volume||''} onChange={efSaga('volume')} type="number" />
                <Input label="Total" value={editForm.saga?.totalVolumes||''} onChange={efSaga('totalVolumes')} type="number" />
              </div>
            </div>
            <div style={{ display:'flex', justifyContent:'flex-end', gap:8, borderTop:`1px solid ${C.border}`, paddingTop:14 }}>
              <Btn variant="ghost" onClick={() => { setEditIdx(null); setEditForm(null); }}>Annuler</Btn>
              <Btn variant="success" onClick={saveEdit}>✓ Valider</Btn>
            </div>
          </div>
        )}

      </div>
    </Modal>
  );
};

// ── Missing Volumes View ──────────────────────────────────────────────────────

const MissingVolumesView = ({ books }) => {
  const missing = getMissingVolumes(books);
  const cat = CATS;

  if (!missing.length) return (
    <div style={{ textAlign:'center', padding:'80px 20px', color:C.textMuted }}>
      <div style={{ fontSize:48, marginBottom:16 }}>🎉</div>
      <div style={{ fontFamily:FONT_DISPLAY, fontSize:18, fontWeight:600, color:C.textSub }}>Toutes vos sagas sont complètes !</div>
      <div style={{ fontSize:13, marginTop:8 }}>Aucun tome manquant détecté.</div>
    </div>
  );

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
      <div style={{ fontSize:13, color:C.textSub, padding:'0 4px' }}>
        {missing.length} saga(s) incomplète(s) · tomes manquants détectés automatiquement
      </div>
      {missing.map((saga, i) => {
        const c = cat[saga.category] || cat.livre;
        return (
          <div key={i} style={{ background:C.surface, borderRadius:12, overflow:'hidden',
            border:`1px solid ${C.border}`, animation:'fadeIn .3s ease both', animationDelay:`${i*0.05}s` }}>
            <div style={{ background:`linear-gradient(90deg, ${c.color}18, transparent)`,
              padding:'14px 18px', display:'flex', alignItems:'center', justifyContent:'space-between',
              borderBottom:`1px solid ${C.border}` }}>
              <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                <div style={{ width:3, height:36, borderRadius:2, background:c.color, flexShrink:0 }} />
                <div>
                  <div style={{ fontFamily:FONT_DISPLAY, fontSize:16, fontWeight:600, color:C.text }}>{saga.name}</div>
                  <div style={{ fontSize:12, color:C.textSub, marginTop:2 }}>
                    {saga.owned.length} tome(s) possédé(s) sur {saga.total} • {saga.missing.length} manquant(s)
                  </div>
                </div>
              </div>
              <Badge category={saga.category} />
            </div>
            <div style={{ padding:'14px 18px' }}>
              <div style={{ fontSize:11, fontWeight:600, color:C.textMuted, letterSpacing:'.05em',
                textTransform:'uppercase', marginBottom:10 }}>Tomes manquants</div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                {saga.missing.map(n => (
                  <span key={n} style={{ padding:'4px 12px', borderRadius:6, fontSize:12, fontWeight:600,
                    background:c.color+'18', border:`1px dashed ${c.color}44`, color:c.color }}>
                    Tome {n}
                  </span>
                ))}
              </div>
              <div style={{ marginTop:12, display:'flex', flexWrap:'wrap', gap:4 }}>
                {Array.from({ length: saga.total }, (_, i) => i+1).map(n => (
                  <div key={n} title={`Tome ${n}`} style={{
                    width:24, height:24, borderRadius:4, fontSize:10, fontWeight:700,
                    display:'flex', alignItems:'center', justifyContent:'center',
                    background: saga.owned.includes(n) ? c.color+'30' : 'transparent',
                    border: `1px solid ${saga.owned.includes(n) ? c.color+'50' : C.border}`,
                    color: saga.owned.includes(n) ? c.color : C.textMuted,
                  }}>{n}</div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ── Main App ──────────────────────────────────────────────────────────────────

export default function App() {
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('library');     // 'library' | 'missing'
  const [category, setCategory] = useState('all');
  const [showCovers, setShowCovers] = useState(true);
  const [search, setSearch] = useState('');
  const [scanning, setScanning] = useState(false);
  const [selected, setSelected] = useState(null);
  const [saving, setSaving] = useState(false);

  // Load
  useEffect(() => {
    api.load().then(b => { setBooks(b); setLoading(false); });
  }, []);

  // Persist
  const saveBooks = useCallback(async (next) => {
    setBooks(next); setSaving(true);
    await api.save(next);
    setSaving(false);
  }, []);

  // CRUD
  const addBooks = (newBooks) => saveBooks([...books, ...newBooks]);
  const updateBook = (updated) => saveBooks(books.map(b => b.id === updated.id ? updated : b));
  const deleteBook = (id) => saveBooks(books.filter(b => b.id !== id));

  // Filter
  const filtered = books.filter(b => {
    if (category !== 'all' && b.category !== category) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
      || b.saga?.name?.toLowerCase().includes(q);
  });

  const missingCount = getMissingVolumes(books).length;

  return (
    <div style={{ minHeight:'100vh', background:C.bg, display:'flex', flexDirection:'column' }}>

      {/* ── Header ── */}
      <header style={{ background:C.surface, borderBottom:`1px solid ${C.border}`,
        padding:'0 24px', display:'flex', alignItems:'center', gap:20,
        height:64, position:'sticky', top:0, zIndex:100 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          <span style={{ fontSize:24 }}>📚</span>
          <span style={{ fontFamily:FONT_DISPLAY, fontSize:20, fontWeight:700, color:C.text,
            letterSpacing:'-.01em' }}>Ma Bibliothèque</span>
        </div>

        <div style={{ flex:1, maxWidth:380 }}>
          <div style={{ position:'relative' }}>
            <span style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)',
              fontSize:14, color:C.textMuted }}>🔍</span>
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Rechercher un titre, auteur, saga..."
              style={{ width:'100%', background:C.surfaceHigh, border:`1px solid ${C.border}`,
                borderRadius:8, padding:'8px 12px 8px 36px', color:C.text, fontSize:13, outline:'none' }} />
          </div>
        </div>

        <div style={{ display:'flex', alignItems:'center', gap:10, marginLeft:'auto' }}>
          {saving && <div style={{ display:'flex', alignItems:'center', gap:6, fontSize:12, color:C.textMuted }}><Spinner size={14} /> Sauvegarde...</div>}
          <button onClick={() => setShowCovers(s => !s)}
            style={{ background: showCovers ? C.accent+'22' : C.surfaceHigh, border:`1px solid ${showCovers ? C.accent+'44' : C.border}`,
              borderRadius:8, padding:'7px 14px', color: showCovers ? C.accent : C.textSub,
              fontSize:12, fontWeight:600, cursor:'pointer', transition:'all .2s',
              display:'flex', alignItems:'center', gap:6 }}>
            {showCovers ? '🖼 Avec jaquettes' : '📄 Sans jaquettes'}
          </button>
          <Btn variant="primary" onClick={() => setScanning(true)}>📷 Scanner</Btn>
        </div>
      </header>

      {/* ── Navigation ── */}
      <div style={{ background:C.surface, borderBottom:`1px solid ${C.border}`,
        padding:'0 24px', display:'flex', gap:0 }}>
        {[
          { id:'library', label:'Bibliothèque', count: books.length },
          { id:'missing', label:'Sagas incomplètes', count: missingCount, alert: missingCount > 0 },
        ].map(tab => (
          <button key={tab.id} onClick={() => setView(tab.id)}
            style={{ padding:'14px 20px', background:'none', border:'none',
              borderBottom: view===tab.id ? `2px solid ${C.accent}` : '2px solid transparent',
              color: view===tab.id ? C.text : C.textSub,
              fontSize:13, fontWeight: view===tab.id ? 600 : 400,
              cursor:'pointer', transition:'all .2s', display:'flex', alignItems:'center', gap:8 }}>
            {tab.label}
            {tab.count > 0 && (
              <span style={{ background: tab.alert && view!=='missing' ? C.danger+'30' : C.surfaceHigh,
                border:`1px solid ${tab.alert && view!=='missing' ? C.danger+'50' : C.border}`,
                color: tab.alert && view!=='missing' ? C.danger : C.textMuted,
                borderRadius:20, padding:'1px 7px', fontSize:11, fontWeight:600 }}>
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ── Category Filter (library only) ── */}
      {view === 'library' && (
        <div style={{ padding:'14px 24px', borderBottom:`1px solid ${C.border}`,
          display:'flex', gap:8, overflowX:'auto' }}>
          {Object.entries(CATS).map(([id, c]) => {
            const count = id === 'all' ? books.length : books.filter(b => b.category === id).length;
            const active = category === id;
            return (
              <button key={id} onClick={() => setCategory(id)}
                style={{ padding:'6px 16px', borderRadius:20, border:`1px solid ${active ? c.color+'66' : C.border}`,
                  background: active ? c.color+'20' : 'transparent',
                  color: active ? c.color : C.textSub,
                  fontSize:12, fontWeight: active ? 600 : 400,
                  cursor:'pointer', transition:'all .18s', whiteSpace:'nowrap',
                  display:'flex', alignItems:'center', gap:6 }}>
                {c.icon} {c.label}
                <span style={{ fontSize:10, color: active ? c.color+'aa' : C.textMuted }}>{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ── Content ── */}
      <main style={{ flex:1, padding:'24px', maxWidth:1400, width:'100%', margin:'0 auto' }}>
        {loading ? (
          <div style={{ display:'flex', justifyContent:'center', alignItems:'center', height:300, gap:14, color:C.textSub }}>
            <Spinner size={24} /> Chargement de la bibliothèque...
          </div>
        ) : view === 'missing' ? (
          <MissingVolumesView books={books} />
        ) : filtered.length === 0 ? (
          <div style={{ textAlign:'center', padding:'80px 20px', color:C.textMuted }}>
            <div style={{ fontSize:48, marginBottom:16 }}>{search ? '🔍' : '📭'}</div>
            <div style={{ fontFamily:FONT_DISPLAY, fontSize:18, fontWeight:600, color:C.textSub, marginBottom:8 }}>
              {search ? 'Aucun résultat' : 'Bibliothèque vide'}
            </div>
            <div style={{ fontSize:13 }}>
              {search ? `Aucun ouvrage trouvé pour « ${search} »` : 'Scannez votre bibliothèque pour commencer.'}
            </div>
            {!search && <div style={{ marginTop:20 }}><Btn variant="primary" onClick={() => setScanning(true)}>📷 Scanner ma bibliothèque</Btn></div>}
          </div>
        ) : showCovers ? (
          <div style={{ display:'grid', gap:20,
            gridTemplateColumns:'repeat(auto-fill, minmax(130px, 1fr))' }}>
            {filtered.map(book => (
              <BookCard key={book.id} book={book} showCover onClick={setSelected} />
            ))}
          </div>
        ) : (
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {filtered.map(book => (
              <BookCard key={book.id} book={book} showCover={false} onClick={setSelected} />
            ))}
          </div>
        )}
      </main>

      {/* ── Modals ── */}
      {scanning && (
        <ScanModal onClose={() => setScanning(false)} onAdd={addBooks} />
      )}
      {selected && (
        <BookModal book={selected} onClose={() => setSelected(null)}
          onSave={b => { updateBook(b); setSelected(null); }}
          onDelete={id => { deleteBook(id); setSelected(null); }} />
      )}
    </div>
  );
}
