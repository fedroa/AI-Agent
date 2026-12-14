const $=s=>document.querySelector(s), PIP=0.1;
const store={get(k,d){try{return localStorage.getItem(k)??d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
const MODELS={groq:'llama-3.3-70b-versatile',gemini:'gemini-2.5-flash',openrouter:'meta-llama/llama-3.3-70b-instruct:free'};
let candles=[],ws,sig=null,timer=null,prevPrice=0;

/* ---------- UI dasar ---------- */
const AG=[['Analis Makro','#4a5de0','#2b2b2b','macro'],['Analis Teknikal','#2fae7a','#6a3d1e','tek'],['Manajer Risiko','#d9a33a','#aaa','risk'],['Eksekutor','#1b2a4a','#222','exe']];
$('#office').innerHTML=AG.map(a=>`<div class="ag" id="ag-${a[3]}"><div class="bub">Menunggu data…</div><div class="px"><i class="hr" style="background:${a[2]}"></i><i class="h"></i><i class="e"></i><i class="b" style="background:${a[1]}"></i></div><b>${a[0]}</b></div>`).join('');
function say(id,t){const el=$('#ag-'+id);if(!el)return;el.querySelector('.bub').textContent=t||'…';el.classList.add('talk');setTimeout(()=>el.classList.remove('talk'),4000)}
function log(m,err){const d=document.createElement('div');if(err)d.className='err';d.textContent=new Date().toLocaleTimeString('id-ID')+'  '+m;$('#log').prepend(d)}
setInterval(()=>$('#clock').textContent=new Date().toLocaleTimeString('id-ID',{hour12:false})+' WIB/lokal',1000);
['prov','model','key','fkey','tick','tf'].forEach(i=>{const el=$('#'+i);const v=store.get('pg3_'+i,'');if(v)el.value=v;el.addEventListener('change',()=>{store.set('pg3_'+i,el.value);if(i==='prov'){$('#model').value=MODELS[el.value];store.set('pg3_model',$('#model').value)}if(i==='tf')connect()})});
if(!$('#model').value)$('#model').value=MODELS[$('#prov').value];

/* ---------- Data realtime (Binance PAXG/USDT) ---------- */
async function connect(){
  const tf=$('#tf').value; if(ws){ws.onclose=null;ws.close()}
  try{
    const r=await fetch(`https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${tf}&limit=200`);
    const j=await r.json();candles=j.map(k=>({t:k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4]}));tick();
  }catch(e){log('Gagal mengambil data harga: '+e.message,1)}
  ws=new WebSocket(`wss://stream.binance.com:9443/ws/paxgusdt@kline_${tf}`);
  ws.onopen=()=>$('#feed').textContent='● terhubung';
  ws.onclose=()=>{$('#feed').textContent='terputus, mencoba lagi…';setTimeout(connect,3000)};
  ws.onmessage=m=>{const k=JSON.parse(m.data).k;const c={t:k.t,o:+k.o,h:+k.h,l:+k.l,c:+k.c};const L=candles[candles.length-1];
    if(L&&L.t===c.t)candles[candles.length-1]=c;else candles.push(c);tick()};
}
function tick(){
  const p=candles[candles.length-1].c;const el=$('#price');el.textContent=p.toFixed(2);el.classList.toggle('dn',p<prevPrice);prevPrice=p;
  track(p);draw();
}

/* ---------- Indikator ---------- */
const ema=(a,n)=>{const k=2/(n+1);return a.reduce((e,v,i)=>i?v*k+e*(1-k):v,a[0])};
function rsi(c,n=14){let g=0,l=0;for(let i=c.length-n;i<c.length;i++){const d=c[i]-c[i-1];d>0?g+=d:l-=d}return l===0?100:100-100/(1+g/l)}
function atr(n=14){let s=0;for(let i=candles.length-n;i<candles.length;i++){const k=candles[i],p=candles[i-1];s+=Math.max(k.h-k.l,Math.abs(k.h-p.c),Math.abs(k.l-p.c))}return s/n}
function stats(){
  const c=candles.map(k=>k.c),v=candles.slice(-60),L=c[c.length-1];
  return {harga:+L.toFixed(2),ema20:+ema(c.slice(-60),20).toFixed(2),ema50:+ema(c,50).toFixed(2),rsi14:+rsi(c).toFixed(1),atr14:+atr().toFixed(2),
    high60:Math.max(...v.map(k=>k.h)),low60:Math.min(...v.map(k=>k.l)),close_terakhir_30:c.slice(-30).map(x=>+x.toFixed(2))};
}

/* ---------- Pemanggilan AI ---------- */
async function askAI(prompt){
  const p=$('#prov').value,k=$('#key').value.trim(),m=$('#model').value.trim();
  if(!k)throw new Error('Isi API key AI dulu.');
  let r,j;
  if(p==='gemini'){
    r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${k}`,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:'application/json',temperature:.2}})});
    j=await r.json();if(!r.ok)throw new Error(j.error?.message||r.status);return j.candidates[0].content.parts[0].text;
  }
  const url=p==='groq'?'https://api.groq.com/openai/v1/chat/completions':'https://openrouter.ai/api/v1/chat/completions';
  const body={model:m,messages:[{role:'user',content:prompt}],temperature:.2};if(p==='groq')body.response_format={type:'json_object'};
  r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+k},body:JSON.stringify(body)});
  j=await r.json();if(!r.ok)throw new Error(j.error?.message||r.status);return j.choices[0].message.content;
}
const parse=t=>JSON.parse(t.slice(t.indexOf('{'),t.lastIndexOf('}')+1));

/* ---------- Analisis XAUUSD ---------- */
async function analyse(){
  if(candles.length<60)return log('Data harga belum cukup.',1);
  const b=$('#bGo');b.disabled=true;AG.forEach(a=>say(a[3],'Menganalisis…'));
  const s=stats();
  const prompt=`Kamu tim 4 agent trading XAUUSD: Analis Makro, Analis Teknikal, Manajer Risiko, Eksekutor. Timeframe ${$('#tf').value}.
Data (harga mendekati XAUUSD): ${JSON.stringify(s)}.
Aturan: SL minimal 1x ATR dan maksimal 2x ATR dari entry. TP1 = 1R (jarak sama dengan SL). TP2 = dekat level likuiditas (high60/low60). Jika tidak ada setup jelas atau RSI ekstrem melawan arah, pilih WAIT.
Balas HANYA JSON bahasa Indonesia: {"action":"BUY|SELL|WAIT","entry":angka,"sl":angka,"tp1":angka,"tp2":angka,"confidence":0-100,"macro":"1 kalimat bias","teknikal":"1 kalimat","risiko":"1 kalimat","eksekusi":"kapan entry: sekarang / tunggu pullback ke harga berapa","alasan":"2 kalimat"}`;
  try{
    const d=parse(await askAI(prompt));
    d.action=String(d.action).toUpperCase();
    sig={action:d.action,entry:+d.entry||s.harga,sl:+d.sl,tp1:+d.tp1,tp2:+d.tp2,conf:d.confidence,time:Date.now(),done:null};
    if(sig.action==='WAIT'||!isFinite(sig.sl)||!isFinite(sig.tp1)){sig.action='WAIT'}
    say('macro',d.macro);say('tek',d.teknikal);say('risk',d.risiko);say('exe',d.eksekusi);
    $('#act').textContent=sig.action;$('#act').className='tag '+sig.action;
    const f=v=>sig.action==='WAIT'?'—':(+v).toFixed(2);
    $('#e').textContent=f(sig.entry);$('#sl').textContent=f(sig.sl);$('#t1').textContent=f(sig.tp1);$('#t2').textContent=f(sig.tp2);
    $('#conf').textContent=(d.confidence??'—')+'%';$('#why').textContent=d.alasan||'';
    log(`Sinyal ${sig.action} @ ${sig.entry}`);track(s.harga);draw();
  }catch(e){log('AI error: '+e.message,1);AG.forEach(a=>say(a[3],'Gagal. Cek key/model.'))}
  b.disabled=false;
}

/* ---------- Pantau posisi ---------- */
function track(p){
  if(!sig||sig.action==='WAIT'){$('#pips').textContent='0.0 pips';return}
  const dir=sig.action==='BUY'?1:-1;
  if(!sig.done){
    if(dir*(p-sig.sl)<=0)sig.done='SL kena';
    else if(dir*(p-sig.tp2)>=0)sig.done='TP2 tercapai';
  }
  const pips=sig.done?(sig.done.startsWith('SL')?dir*(sig.sl-sig.entry):dir*(sig.tp2-sig.entry))/PIP:dir*(p-sig.entry)/PIP;
  const el=$('#pips');el.textContent=(pips>=0?'+':'')+pips.toFixed(1)+' pips';el.style.color=pips>=0?'var(--g)':'var(--r)';
  const tp1=dir*(p-sig.tp1)>=0;
  $('#state').textContent=sig.done?sig.done+' · posisi selesai':(tp1?'TP1 tercapai · geser SL ke entry, menuju TP2':'Posisi berjalan · SL di luar zona · menuju TP1');
}

/* ---------- Grafik ---------- */
function draw(){
  const c=$('#cv'),dpr=devicePixelRatio||1,W=c.width=c.clientWidth*dpr,H=c.height=c.clientHeight*dpr,x=c.getContext('2d');
  const v=candles.slice(-80);if(!v.length)return;
  const lv=sig&&sig.action!=='WAIT'?[['ENTRY',sig.entry,'#d9efe6'],['SL',sig.sl,'#ff6b5e'],['TP1',sig.tp1,'#2ee6a6'],['TP2',sig.tp2,'#2ee6a6']].filter(l=>isFinite(l[1])):[];
  let hi=Math.max(...v.map(k=>k.h),...lv.map(l=>l[1])),lo=Math.min(...v.map(k=>k.l),...lv.map(l=>l[1]));const pad=(hi-lo)*.06;hi+=pad;lo-=pad;
  const Y=p=>H-(p-lo)/(hi-lo)*H,w=W/v.length;
  v.forEach((k,i)=>{const up=k.c>=k.o;x.fillStyle=x.strokeStyle=up?'#2ee6a6':'#ff6b5e';x.lineWidth=dpr;x.beginPath();x.moveTo(i*w+w/2,Y(k.h));x.lineTo(i*w+w/2,Y(k.l));x.stroke();
    x.fillRect(i*w+w*.18,Math.min(Y(k.o),Y(k.c)),w*.64,Math.max(2,Math.abs(Y(k.o)-Y(k.c))))});
  x.font=`${11*dpr}px monospace`;
  lv.forEach(l=>{x.strokeStyle=x.fillStyle=l[2];x.setLineDash([6*dpr,4*dpr]);x.beginPath();x.moveTo(0,Y(l[1]));x.lineTo(W,Y(l[1]));x.stroke();x.setLineDash([]);x.fillText(l[0]+' '+l[1].toFixed(2),6*dpr,Y(l[1])-4*dpr)});
}
addEventListener('resize',draw);

/* ---------- Saham (Finnhub) ---------- */
$('#bStock').onclick=async()=>{
  const fk=$('#fkey').value.trim(),box=$('#picks');if(!fk)return box.textContent='Isi Finnhub API key dulu (finnhub.io, gratis).';
  box.textContent='Mengambil kuotasi…';
  try{
    const syms=$('#tick').value.split(',').map(s=>s.trim().toUpperCase()).filter(Boolean).slice(0,10);
    const q=await Promise.all(syms.map(async s=>{const r=await fetch(`https://finnhub.io/api/v1/quote?symbol=${s}&token=${fk}`);const j=await r.json();return{simbol:s,harga:j.c,ubah_persen:j.dp,high:j.h,low:j.l,buka:j.o,close_kemarin:j.pc}}));
    box.textContent='AI sedang memilih…';
    const d=parse(await askAI(`Kamu analis saham. Data kuotasi hari ini: ${JSON.stringify(q)}.
Pilih saham terbaik untuk momentum jangka pendek dan beri peringkat. Balas HANYA JSON bahasa Indonesia: {"picks":[{"simbol":"","aksi":"BELI|TAHAN|HINDARI","skor":0-100,"alasan":"1 kalimat"}]} urut dari terbaik.`));
    box.innerHTML=d.picks.map(p=>`<div class="pick"><div><b>${p.simbol}</b><p>${p.alasan}</p></div><div><b style="color:${p.aksi==='BELI'?'var(--g)':p.aksi==='HINDARI'?'var(--r)':'var(--y)'}">${p.aksi}</b><p>skor ${p.skor}</p></div></div>`).join('');
  }catch(e){box.textContent='Gagal: '+e.message;log('Saham error: '+e.message,1)}
};

/* ---------- Kontrol ---------- */
$('#bGo').onclick=analyse;
$('#auto').onchange=e=>{clearInterval(timer);if(e.target.checked){analyse();timer=setInterval(analyse,+$('#every').value*60000);log('Mode otomatis aktif')}};
$('#every').onchange=()=>{if($('#auto').checked){$('#auto').onchange({target:$('#auto')})}};
connect();
