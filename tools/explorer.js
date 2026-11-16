/* Runs within the original simulation closure; uses its existing metrics and cameras. */
var exHistory = typeof LISTING_HISTORY === 'undefined' ? {groups:{},runs:[]} : LISTING_HISTORY;
var exLastFocus = null;
function exEl(id){return document.getElementById(id);}
function exEsc(v){return String(v == null ? '' : v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function exDate(v){if(!v)return '기록 없음';if(v.length===10)return v+' (시간 미기록)';return new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});}
function exDialog(id){exLastFocus=document.activeElement;exEl(id).showModal();}
function exClose(id){exEl(id).close();if(exLastFocus && exLastFocus.isConnected)exLastFocus.focus();}
function exHistoryPanel(){
  var runs=exHistory.runs||[],run=runs[+exEl('history-run').value||0],filter=exEl('history-filter').value;
  if(!run){exEl('history-content').innerHTML='<p>아직 업데이트 기록이 없습니다. 매물 최신화를 실행하면 기록됩니다.</p>';return;}
  var labels={added:'신규',missing:'이번 조회에서 미확인',price:'가격 변경',returned:'재등장',details:'정보 변경'},counts={};
  run.changes.forEach(function(c){counts[c.kind]=(counts[c.kind]||0)+1;});
  var h='<p class="ex-note">'+(run.baseline?'첫 저장 자료: 비교 기준으로만 사용합니다.':exDate(run.previousAt)+' → '+exDate(run.at))+'<br>광고 식별번호 기준입니다. 같은 집의 여러 중개사 광고가 별도 집계될 수 있습니다. 식별번호가 바뀐 재등록은 신규/미확인으로 나타날 수 있습니다.</p><div class="history-stats">';
  Object.keys(labels).forEach(function(k){h+='<span>'+labels[k]+' <b>'+(counts[k]||0)+'</b>건</span>';});h+='</div>';
  var changes=run.changes.filter(function(c){return filter==='all'||c.kind===filter;});
  if(!changes.length)h+='<p>해당 변경 기록이 없습니다.</p>';
  changes.forEach(function(c){var r=c.after||c.before;
    h+='<div class="history-entry"><b>'+labels[c.kind]+'</b>'+exEsc(r.dong)+'동 '+exEsc(r.floor)+'층 · 공급 '+r.area.toFixed(2)+'㎡<br>';
    if(c.kind==='price')h+='호가 '+fmtMan(c.before.price)+' → <b>'+fmtMan(c.after.price)+'</b> · P '+fmtMan(c.before.premium)+' → '+fmtMan(c.after.premium)+' · 분양가 '+fmtMan(c.before.base)+' → '+fmtMan(c.after.base);
    else if(c.kind==='details')h+=exEsc(c.before.dong+'동 '+c.before.floor+'층')+' → '+exEsc(r.dong+'동 '+r.floor+'층');
    else h+='호가 '+fmtMan(r.price)+' · P '+fmtMan(r.premium);
    h+='<br><small>'+exEsc(r.id)+'</small></div>';
  });exEl('history-content').innerHTML=h;
}
function exRefresh(){
  var u=findUnit(cur.dong,cur.line);if(!u)return;var L=curListing>=0?LISTINGS[curListing]:null;
  exEl('selected-title').textContent=u.dong+'동 '+hosu(u.dong,cur.floor,u.line);
  exEl('selected-meta').textContent='84'+u.type+' · '+cur.floor+'층 · '+(L?'호라인 추정'+(isNaN(parseInt(L[1],10))?' / 층 추정':''):'직접 선택');
  exEl('selected-price').textContent=L?fmtMan(L[5]):'선택 세대';
  exEl('selected-stats').textContent=dateLabel(doy)+' '+ROOMDEF[CURROOM].n+' · 일조 '+exEl('sunHours').textContent;
  exEl('ex-status').textContent='저장 매물 '+(exHistory.updatedAt?exDate(exHistory.updatedAt):'날짜 미확인');
}
function exSetup(){
  exEl('app').appendChild(exEl('bar'));
  ['list','info'].forEach(function(id){var el=document.createElement('div');el.className='drawer-head';el.innerHTML='<span>'+(id==='list'?'전체 매물 · 세대 찾기':'선택 세대 상세 분석')+'</span><button aria-label="닫기" data-drawer-close="'+id+'">×</button>';exEl(id).prepend(el);});
  var tools=document.createElement('div');tools.id='explore-tools';tools.innerHTML='<button class="ex-btn" id="list-toggle" aria-expanded="false" aria-controls="list">☰ 매물 목록</button><button class="ex-btn" id="history-open">업데이트 내역</button><span id="ex-status"></span>';stage.appendChild(tools);
  var selected=document.createElement('section');selected.id='ex-selection';selected.innerHTML='<h2 id="selected-title"></h2><p id="selected-meta"></p><div class="price" id="selected-price"></div><p id="selected-stats"></p><div class="actions"><button class="ex-btn" id="info-toggle" aria-expanded="false" aria-controls="info">상세 분석</button><button class="ex-btn" id="living-open">실내 조망</button></div>';stage.appendChild(selected);
  var dialogs=document.createElement('div');dialogs.innerHTML='<dialog class="ex-dialog" id="history-dialog" aria-labelledby="history-title"><header><h2 id="history-title">업데이트 내역</h2><button class="ex-btn" data-close="history-dialog">닫기</button></header><div class="content"><label>조회 기록 <select id="history-run"></select></label> <label>변경 종류 <select id="history-filter"><option value="all">전체</option><option value="added">신규</option><option value="missing">미확인</option><option value="price">가격 변경</option><option value="returned">재등장</option><option value="details">정보 변경</option></select></label><div id="history-content"></div></div></dialog>';document.body.appendChild(dialogs);
  exEl('history-run').innerHTML=(exHistory.runs||[]).map(function(r,i){return '<option value="'+i+'">'+exEsc(exDate(r.at))+'</option>';}).join('');
  function drawer(id,on){document.body.classList.toggle('show-'+id,on);exEl(id==='list'?'list-toggle':'info-toggle').setAttribute('aria-expanded',String(on));if(on){update();if(window.innerWidth<=1100){document.body.classList.remove('show-'+(id==='list'?'info':'list'));exEl(id==='list'?'info-toggle':'list-toggle').setAttribute('aria-expanded','false');}}}
  exEl('list-toggle').onclick=function(){drawer('list',!document.body.classList.contains('show-list'));};exEl('info-toggle').onclick=function(){drawer('info',!document.body.classList.contains('show-info'));};
  document.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;if(b.dataset.drawerClose)drawer(b.dataset.drawerClose,false);if(b.dataset.close)exClose(b.dataset.close);});
  exEl('living-open').onclick=function(){setMode('living');};
  exEl('history-open').onclick=function(){exHistoryPanel();exDialog('history-dialog');};exEl('history-run').onchange=exHistoryPanel;exEl('history-filter').onchange=exHistoryPanel;
  [tools,selected].forEach(function(el){['pointerdown','pointerup','wheel','dblclick','contextmenu'].forEach(function(ev){el.addEventListener(ev,function(e){e.stopPropagation();});});});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'){drawer('list',false);drawer('info',false);}});
  rowsEl.addEventListener('click',function(e){if(e.target.closest('.row')&&e.target.closest('.row').id!=='moreBtn')drawer('list',false);});
  if(window.innerWidth>1100){document.body.classList.add('show-list','show-info');exEl('list-toggle').setAttribute('aria-expanded','true');exEl('info-toggle').setAttribute('aria-expanded','true');}
  var originalUpdate=update;update=function(){originalUpdate();exRefresh();};
}
exSetup();
