import {openOutbox} from '../outbox.js';
import {checkEngineReport,engineBody,engineHTML,engineProvenance,engineSummary,judgmentRows,provenanceBadge,stamp} from './engine-report.js';
import * as C from './core.js';
import {connectLabels,rememberFocus,replaceViewContent,focusDialogStep} from './ui.js';
import {buildReport,validateReport,reportHTML,reportTable,TABLES,display} from './report.js';
import {convertHandoff,finishSource,relabel} from './exparsed-import.js';
const $=s=>document.querySelector(s),E=C.esc;
const icons={search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',ledger:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',funding:'<path d="M3 17 9 11l4 3 8-10M15 4h6v6"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 15h2M14 15h2"/>',strips:'<path d="M4 6h16M6 12h12M9 18h6"/>',check:'<path d="m5 12 4 4L19 6"/><path d="M20 13v7H4V4h10"/>',change:'<path d="M4 7h16l-4-4M20 17H4l4 4M20 7v5M4 17v-5"/>',chain:'<path d="m10 13 4-4M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(0 0) scale(.9)"/>',source:'<path d="M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h6"/>',upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6"/>',download:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',plus:'<path d="M12 5v14M5 12h14"/>',lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v1"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',save:'<path d="M5 3h14v18l-7-4-7 4z"/>'};
const icon=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${icons[n]||icons.ledger}</svg>`;
const nav=[['ledger','Ledger explorer','ledger'],['funding','Funding events','funding'],['seven','7 days before remit','calendar'],['strips','Stripped inflows','strips'],['reconcile','Reconciliation','check'],['changes','Last day & changes','change'],['chains','Payment chains','chain'],['report','Underwriting report','source'],['sources','Source library','source']];
let db,state={reviews:[],selected:''},view='ledger',filters={q:'',account:'',direction:'',start:'',end:''},drill=null,drillNotice=false,limit=100,importState=null,pendingCanonical=null,modalRevision=0;
function review(){return state.reviews.find(r=>r.id===state.selected)}
// Every message also goes to the Messages list in the top bar, so nothing is lost when a toast closes.
// Errors stay until closed; other toasts close after 6 seconds unless the pointer or focus is on them.
const messages=[];
function toast(message,kind='info'){
  messages.unshift({message,kind,time:new Date()});messages.length=Math.min(messages.length,20);refreshMessageLog();
  const modalStatus=$('#modal[open] #modal-status');
  if(modalStatus){modalStatus.textContent=message;return;}
  const box=$('#toast-box');clearTimeout(toast.timer);
  if(!box.contains(document.activeElement))toast.returnFocus=document.activeElement;
  $('#toast').textContent=message;box.dataset.kind=kind;
  if(box.showPopover){if(!box.matches(':popover-open'))box.showPopover();}else box.classList.add('show');
  if(typeof document.ariaNotify==='function')document.ariaNotify(message);
  else{const live=$('#toast-announce');live.textContent='';requestAnimationFrame(()=>{live.textContent=message});}
  if(kind!=='error')toast.timer=setTimeout(closeToastWhenIdle,6000);
}
function closeToastWhenIdle(){const box=$('#toast-box');if(box.matches(':hover')||box.contains(document.activeElement))toast.timer=setTimeout(closeToastWhenIdle,1000);else closeToast();}
function closeToast(){
  clearTimeout(toast.timer);
  const box=$('#toast-box'),hadFocus=box.contains(document.activeElement);
  if(box.hidePopover){if(box.matches(':popover-open'))box.hidePopover();}else box.classList.remove('show');
  $('#toast').textContent='';
  if(hadFocus){const back=toast.returnFocus;(back&&back.isConnected&&back!==document.body?back:$('#page-title'))?.focus({preventScroll:true});}
}
// Closing a focused toast returns focus to where it came from.
$('#toast-box').addEventListener('focusin',e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))toast.returnFocus=e.relatedTarget;});
const messageItems=()=>messages.map(m=>`<li class="${m.kind}"><time datetime="${m.time.toISOString()}">${E(m.time.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}))}</time> ${E(m.message)}</li>`).join('');
function messageLogHTML(){return messages.length?`<details class="message-log"><summary>Messages <span class="count">${messages.length}</span></summary><ol>${messageItems()}</ol></details>`:''}
function refreshMessageLog(){const slot=$('#message-log');if(!slot)return;const log=slot.querySelector('details');if(!log){slot.innerHTML=messageLogHTML();return;}log.querySelector('.count').textContent=messages.length;log.querySelector('ol').innerHTML=messageItems();}
let workspaceRevision=0;
async function init(){db=await new Promise((resolve,reject)=>{const r=indexedDB.open('surge-review-desk-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('workspace');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const store=db.transaction('workspace').objectStore('workspace');
  const read=key=>new Promise((resolve,reject)=>{const r=store.get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const [saved,selected,revision]=await Promise.all([read('state'),read('selected'),read('revision')]);
  workspaceRevision=revision??0;
  if(saved)state=saved;
  if(state.reviews.some(r=>r.id===selected))state.selected=selected;
  if(!state.reviews.length){const r=C.newReview('Untitled review');state.reviews=[r];state.selected=r.id;try{await persist()}catch(error){if(error.name!=='WorkspaceConflict')throw error;db.close();return init()}}render();checkInbox(true).catch(error=>toast(error.message,'error'))}
let saveStatus='saved', writeNumber=0;
function saveMessage(){
  if(saveStatus==='pending')return 'Saving in this browser…';
  if(saveStatus==='error')return 'Save failed in this browser';
  const date=new Date(review().updated);
  return Number.isFinite(date.getTime())?'Saved in this browser · '+date.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'Saved in this browser';
}
function updateSaveStatus(status){
  saveStatus=status;
  const badge=$('.local-badge');
  if(badge)badge.textContent=saveMessage();
}
async function writeWorkspace(selectionOnly=false){
  const number=++writeNumber;
  updateSaveStatus('pending');
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('workspace','readwrite');
      const store=tx.objectStore('workspace');
      const check=store.get('revision');
      let conflict=false;
      check.onsuccess=()=>{
        if((check.result??0)!==workspaceRevision){
          conflict=true;
          tx.abort();
        }else if(!selectionOnly){
          store.put(workspaceRevision+1,'revision');
        }
      };
      // IndexedDB snapshots the input now. An abort also rolls back this write.
      if(selectionOnly)store.put(state.selected,'selected');
      else{store.put(state,'state');store.delete('selected');}
      tx.oncomplete=()=>{
        if(!selectionOnly)workspaceRevision++;
        resolve();
      };
      tx.onabort=()=>reject(conflict
        ? Object.assign(Error('Another tab saved changes. Reload this tab and repeat your edit.'),{name:'WorkspaceConflict'})
        : tx.error||Error('Storage transaction aborted.'));
    });
    if(number===writeNumber)updateSaveStatus('saved');
  }catch(error){
    if(number===writeNumber){
      updateSaveStatus('error');
      const saved=await new Promise((resolve,reject)=>{
        const request=db.transaction('workspace').objectStore('workspace').get('state');
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
      });
      if(saved&&number===writeNumber){state=saved;render();}
    }
    throw error;
  }
}
async function persist(preserveReport=false){
  C.invalidateSearch(review());
  review().updated=new Date().toISOString();
  if(!preserveReport){
    const r=review();
    if(r.engineReport)r.needsUnderwriting=true;
    delete r.engineReport;
    delete r.reportSnapshot;
    delete r.reportSnapshotSource;
  }
  await writeWorkspace();
}
function badge(text,type=''){return `<span class="badge ${type}">${E(text)}</span>`}
function info(text,kind=''){return `<div class="callout ${kind}">${icon('info')}<span>${E(text)}</span></div>`}
function button(action,label,ico='',cls=''){return `<button class="${cls}${ico?' btn-icon':''}" data-action="${action}">${ico?icon(ico):''}${E(label)}</button>`}
function table(headers,rows,label='Review records'){return `<div class="table-scroll" role="region" tabindex="0" aria-label="${E(label)}"><table><caption class="visually-hidden">${E(label)}</caption><thead><tr>${headers.map(h=>h?.num!==undefined?`<th scope="col" class="num">${E(h.num)}</th>`:`<th scope="col">${E(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>'<tr>'+r.map(c=>c?.num!==undefined?`<td class="num">${c.num}</td>`:`<td>${c}</td>`).join('')+'</tr>').join(''):`<tr><td colspan="${headers.length}" class="muted">No records in this view.</td></tr>`}</tbody></table></div>`}
const opt=(v,l,selected)=>`<option value="${E(v)}"${String(v)===String(selected)?' selected':''}>${E(l)}</option>`;
const accounts=()=>[...new Set(review().transactions.map(t=>t.account))].sort();
function shell(){const r=review();return `<div class="app-shell"><aside class="sidebar"><button type="button" class="brand" data-action="new-review" aria-label="Review Desk, Surge Capital Group — start a new review"><img src="./brand/surge-symbol-reverse.svg" alt="" width="36" height="36"><span><strong>Review Desk</strong> <small>Surge Capital Group</small></span></button><div class="nav-section">UNDERWRITING WORKSPACE</div><nav aria-label="Review views">${nav.map(([id,title,ico],i)=>`${i===7?'<div class="nav-section">REPORT & EVIDENCE</div>':''}<button class="nav-btn ${view===id?'active':''}" data-view="${id}" ${view===id?'aria-current="page"':''}>${icon(ico)}<span>${title}</span>${id==='sources'?`<span class="count">${r.sources.length}</span>`:''}</button>`).join('')}</nav><div class="sidebar-footer"><strong><span class="dot"></span>Private review desk</strong>Evidence first. Unknown stays unknown.<br>V2.7 report schema</div></aside><div class="workspace"><header class="topbar"><div class="crumb"><label for="review-switch">Active review</label><select class="review-select" id="review-switch" aria-label="Select review">${state.reviews.map(x=>opt(x.id,x.name,state.selected)).join('')}</select></div><div class="top-actions"><div id="message-log">${messageLogHTML()}</div><span class="local-badge" role="status">${E(saveMessage())}</span>${button('new-review','New review','plus','subtle')}</div></header><main id="main"><div class="heading"><div><p class="eyebrow">SURGE REVIEW DESK ${r.demo?' · SYNTHETIC SAMPLE':''}</p><h1 id="page-title" tabindex="-1">${E(nav.find(n=>n[0]===view)[1])}</h1><p class="subtitle">${E(subtitle())}</p>${view==='report'?snapshotStampHTML():''}</div><div class="actions">${inbox.length?button('exparsed-inbox',`From exparsed (${inbox.length})`,'upload','primary'):''}${view==='report'&&r.engineReport?'':button('export-menu','Export','download')+button('import','Add source','plus','primary')}</div></div><div id="view-content">${content()}</div><footer class="footnote"><span>${C.DISCLAIMER}</span><span>Browser-local data · ${r.sources.length} sources · V2.7</span></footer></main></div></div>`}
function subtitle(){return {ledger:'Find every matching credit and debit. Keep the evidence in view.',funding:'Find candidate funding credits and inspect the original evidence.',seven:'Review all activity in the seven calendar days before the first observed debit.',strips:'Keep financing, transfers, refunds, and other stripped credits separate.',reconcile:'Check opening and closing balances against posted transaction totals.',changes:'Inspect the last observed debit and payment-level changes across the full history.',chains:'Link original attempts, returns, fees, and retries with source evidence.',report:'Ten tables. One canonical record. Required schema checks before every export.',sources:'Add new statements and ledgers without losing the source trail.'}[view]}
function render({focusHeading=false}={}){
  const scroll=window.scrollY,root=$('#app'),restore=rememberFocus(root);
  root.innerHTML=shell();connectLabels(root);
  document.title=nav.find(n=>n[0]===view)[1]+' · Surge Capital Group';
  if(focusHeading)$('#page-title').focus({preventScroll:true});else restore();
  window.scrollTo(0,scroll);
}
function refreshContent({preserveSearch=true,resultsOnly=false}={}){
  const root=$('#view-content');if(resultsOnly && $('#search-results')){
    const results={funding:fundingResults,seven:sevenResults,strips:stripsResults,changes:changesResults};
    if(view==='ledger'){
      const rows=ledgerRows();
      $('#search-results').innerHTML=ledgerResults(rows);
      root.querySelector('.stats').outerHTML=stats(rows);
    }else $('#search-results').innerHTML=results[view]();
  }else if(root)replaceViewContent(root,content(),preserveSearch);
  clearTimeout(refreshContent.timer);
  refreshContent.timer=setTimeout(()=>{
    const status=$('#search-status');
    if($('#modal').open||!$('#search')){status.textContent='';return;}
    status.textContent=[...root.querySelectorAll('.table-toolbar>span')].map(e=>e.textContent).join('. ');
  },250);
}
function content(){return ({ledger:ledgerView,funding:fundingView,seven:sevenView,strips:stripsView,reconcile:reconcileView,changes:changesView,chains:chainsView,report:reportView,sources:sourcesView}[view])()}
function searchControls(){return `<div class="search-block"><label class="search-label" for="search">Search a funder or entity</label><p class="search-hint" id="search-hint">Search source descriptions and entity names. Use <b>|</b> between aliases. A match does not confirm identity.</p><div class="search-row"><div class="search-wrap">${icon('search')}<input id="search" type="search" value="${E(filters.q)}" placeholder="Search a funder, entity, description, or transaction ID…" aria-describedby="search-hint"></div>${button('save-view','Save view','save')}</div><div class="filters"><label>Account<select data-filter="account">${opt('','All accounts',filters.account)}${accounts().map(a=>opt(a,a,filters.account)).join('')}</select></label>${['seven','funding','strips'].includes(view)?'':`<label>Direction<select data-filter="direction">${opt('','Credits & debits',filters.direction)}${opt('credit','Credits only',filters.direction)}${opt('debit','Debits only',filters.direction)}</select></label>`}${view==='seven'?'':`<label>From<input data-filter="start" type="date" value="${E(filters.start)}"></label><label>Through<input data-filter="end" type="date" value="${E(filters.end)}"></label>`}${button('reset-filters','Reset filters','','subtle reset')}</div>${review().savedViews.length?`<div class="saved-view"><span class="small">Saved</span>${review().savedViews.map((v,i)=>`<button data-saved="${i}">${E(v.name)}</button>`).join('')}</div>`:''}</div>`}
function stats(rows){const posted=rows.filter(t=>t.status==='posted'),credits=posted.filter(t=>t.amount>0).reduce((s,t)=>s+t.amount,0),debits=-posted.filter(t=>t.amount<0).reduce((s,t)=>s+t.amount,0);return `<div class="stats">${[['Matching transactions',String(rows.length),'Across the current filters',''],['Posted credits',C.money(credits),'Observed matching rows','green'],['Posted debits',C.money(debits),'Observed matching rows',''],['Unverified categories',String(rows.filter(t=>t.tag==='UNVERIFIED').length),'Source review required','amber']].map(([l,v,n,c])=>`<div class="stat"><span class="label">${E(l)}</span><span class="value ${c}">${E(v)}</span><small>${E(n)}</small></div>`).join('')}</div>`}
function txTable(rows,caption='Matching transactions'){const links=C.engineLinks(review());return `<div class="table-toolbar"><span><strong>${rows.length}</strong> <span class="small">${E(caption.toLowerCase())}</span></span><div class="actions">${button('export-csv','Export rows','download','subtle')}</div></div>${rows.length?`<div class="table-scroll" role="region" tabindex="0" aria-label="${E(caption)}"><table><caption class="visually-hidden">${E(caption)}</caption><thead><tr><th scope="col">Date</th><th scope="col">Description / entity</th><th scope="col">Direction</th><th scope="col" class="num">Amount</th><th scope="col">Account</th><th scope="col">Desk category</th>${links?'<th scope="col">Engine category</th>':''}<th scope="col">Source reference</th></tr></thead><tbody>${rows.slice(0,limit).map(t=>{const item=links?.get(t.engineSourceRef)?.item;const source=review().sources.find(s=>s.id===t.sourceId);return `<tr><td>${E(t.date)}</td><td class="desc"><strong>${E(t.description)}</strong><small>${E(t.entity||'Entity unverified')}${t.status==='pending'?' · Pending':''}${t.cleared?' · Cleared':''}</small></td><td>${badge(t.amount>0?'CREDIT':'DEBIT')}</td><td class="num ${t.amount>0?'green':''}">${t.amount>0?'+':''}${E(C.money(t.amount))}</td><td>${E(t.account)}</td><td>${badge(t.tag,t.tag==='UNVERIFIED'?'warning':'')}</td>${links?`<td>${item?`${E(item.tag)}<br><small>Basis: ${E(item.tag_source)}</small>`:'No linked classification'}</td>`:''}<td><button class="source-button" data-tx="${E(t.id)}">${E(source?.name||'Missing source')} · ${E(t.sourceRef)}</button></td></tr>`}).join('')}</tbody></table></div>${rows.length>limit?`<div class="result-limit">${button('show-more',`Show next ${Math.min(100,rows.length-limit)} rows`)}</div>`:''}`:`<div class="empty">${icon('search')}<h2>${review().transactions.length?'No transactions match':'Your evidence starts here'}</h2><p>${review().transactions.length?'Try another name, add an alias, or reset the filters.':'Add a ledger or statement to search every credit and debit. Original source references stay with each record.'}</p>${button(review().transactions.length?'reset-filters':'import',review().transactions.length?'Reset filters':'Add your first source',review().transactions.length?'':'plus','primary')}${!review().transactions.length?' '+button('demo','Open sample review','','subtle'):''}</div>`}<div class="table-foot"><span>Dates ascend · Amounts use integer cents · ${Math.min(limit,rows.length)} of ${rows.length} rows</span><span>Unknown categories are not treated as revenue or obligations.</span></div>`}
function ledgerResults(rows){return drillChip()+txTable(rows)}
// Issue #1 / 5e: under the report heading, whether the report shown is the current snapshot. Desk only: the HTML
// export has its own metadata header. It reflects this tab; export re-checks saves from other tabs.
function snapshotStampHTML(){
  const s=C.snapshotState(review());
  if(s.state==='current')return `<p class="snapshot-stamp"><span class="snapshot-state">Current snapshot</span>${s.exportedAt?` <span>· Ledger exported ${stamp(s.exportedAt)}</span>`:''}</p>`;
  if(s.state==='discarded')return '<p class="snapshot-stamp"><span class="snapshot-state">No current snapshot</span> <span>· discarded after a Desk change</span></p>';
  return '';
}
// Issue #2: a Table 2 figure opens exactly its ledger rows (core.table2Drill). The filter belongs to the review and
// the report it came from; when either changes it no longer applies. It is never part of a saved view.
function clearFilters(){filters={q:'',account:'',direction:'',start:'',end:''};drill=null;drillNotice=false;}
function activeDrill(){
  const r=review();
  if(drill&&(drill.reviewId!==r.id||drill.engine!==r.engineReport)){drillNotice=drill.reviewId===r.id;drill=null;}
  return drill;
}
function ledgerRows(){const rows=C.searchRows(review(),filters),d=activeDrill();return d?rows.filter(t=>d.ids.has(t.id)):rows;}
function drillChip(){
  const d=activeDrill();
  if(!d){const n=drillNotice;drillNotice=false;return n?citeNotice('The Table 2 filter was removed because the report it came from is no longer on screen.'):'';}
  return `<div class="drill-chip" role="group" aria-label="Active Table 2 filter"><span>Table 2 · ${E(d.month)} · ${E(d.column)} <span class="drill-count">(${plural(d.n,'row')})</span></span>${button('clear-drill','Clear filter','close','subtle')}</div>`;
}
function openDrill(key){
  const cell=C.table2Drill(review()).cells?.get(key);
  if(!cell?.ids.length)throw Error('This Table 2 figure is no longer linked to ledger rows.');
  clearFilters();
  drill={reviewId:review().id,engine:review().engineReport,month:cell.month,column:cell.column,ids:new Set(cell.ids),n:cell.ids.length};
  limit=100;view='ledger';history.pushState(null,'','#ledger');render({focusHeading:true});
}
function t2Figure(table,row,column,html){
  if(table!=='2'||!C.T2_COLUMNS.includes(column))return html;
  const cell=C.table2Drill(review()).cells?.get(row+'|'+column);
  if(!cell?.ids.length)return html;   // $0 with no rows stays a plain figure
  return `<button type="button" class="t2-drill" data-drill="${E(row+'|'+column)}" aria-label="${E(`Show the ${plural(cell.ids.length,'ledger row')} behind ${cell.month} ${cell.column}: ${cell.text}`)}">${html}</button>`;
}
function t2Note(){
  const d=C.table2Drill(review());
  if(d.cells)return d.cells.size?'<p class="engine-t2-note">Select a Table 2 month figure to see the ledger rows behind it.</p>':'';
  return d.reason==='unlinked'?`<p class="engine-t2-note">Table 2 figures do not open ledger rows: ${plural(d.unlinked,'engine classification')} could not be matched to exactly one ledger row.</p>`:'';
}
function ledgerView(){const rows=ledgerRows();return stats(rows)+`<section class="panel">${searchControls()}<div id="search-results">${ledgerResults(rows)}</div></section>`+(!review().transactions.length?`<div class="view-list">${[['funding','Funding-event search','Trace candidate credits to the original source.','funding'],['seven','Before the first remit','Inspect the preceding seven calendar days.','calendar'],['report','The complete report','Preserve every required table and field.','source']].map(([v,t,d,i])=>`<button class="view-card" data-view="${v}">${icon(i)}<strong>${t}</strong><span>${d}</span></button>`).join('')}</div>`:'')}
function fundingRows(){return C.searchRows(review(),{...filters,direction:'credit'}).filter(t=>filters.q.trim()||t.tag==='STRIP_FUNDING'||/funding|capital|advance|loan|financ/i.test(t.description))}
function fundingResults(){const rows=fundingRows();return `${txTable(rows,'Funding-credit candidates')}`}
function fundingView(){return info('These are search candidates. A credit requires independent purpose or identity evidence before it can be tagged STRIP_FUNDING.')+`<section class="panel">${searchControls()}<div id="search-results">${fundingResults()}</div></section>`}
function sevenWindow(){return filters.q.trim()?C.sevenDayRows(review(),{...filters,start:'',end:'',direction:''}):{anchor:null,rows:[]}}
function sevenResults(){const v=sevenWindow();return `<div class="panel-body">${v.anchor?`<div class="summary-line"><span>First observed matching debit</span><strong>${E(v.anchor.date)} · ${E(C.money(v.anchor.amount))}</strong></div><div class="summary-line"><span>Review window · excludes anchor day</span><strong>${v.start} through ${C.shiftDate(v.anchor.date,-1)}</strong></div><p class="small">${E(v.anchor.description)} · ${E(v.anchor.account)}. The selected account filter controls the surrounding rows.</p>`:`<p class="muted">${filters.q.trim()?'No posted debit matches this search.':'Search a funder or entity to select the first observed debit.'}</p>`}</div>${txTable(v.rows,'Transactions in the seven-day window')}`}
function sevenView(){return info('The anchor is the first observed posted debit for your search, not a confirmed first remit or origination date. Date filters do not change the anchor.','info')+`<section class="panel">${searchControls()}<div id="search-results">${sevenResults()}</div></section>`}
function strippedRows(){return C.searchRows(review(),{...filters,direction:'credit'}).filter(t=>t.amount>0&&t.status==='posted'&&t.tag.startsWith('STRIP_'))}
function stripsResults(){const rows=strippedRows();const months=[...new Set(rows.map(t=>t.date.slice(0,7)))].sort(),tags=C.CREDIT_TAGS.filter(t=>t.startsWith('STRIP_'));return `${table(['Month',...tags.map(t=>t.replace('STRIP_','')),'Total'],months.map(m=>[E(m),...tags.map(tag=>E(C.money(rows.filter(t=>t.date.startsWith(m)&&t.tag===tag).reduce((s,t)=>s+t.amount,0)))),E(C.money(rows.filter(t=>t.date.startsWith(m)).reduce((s,t)=>s+t.amount,0)))]),'Stripped inflows by month')}${txTable(rows,'Classified stripped credits')}`}
function stripsView(){return info('Only explicit strip classifications enter this view. Unverified credits remain unresolved until you review their source.')+`<section class="panel">${searchControls()}<div id="search-results">${stripsResults()}</div></section>`}
function reconcileView(){const r=review();return info('PASS checks period arithmetic within $0.05. It does not verify transaction classification, source authenticity, or a different calendar month.','info')+`<section class="panel"><div class="panel-head"><h2>Statement-period checks</h2>${button('add-period','Add period','plus')}</div>${table(['Account / period','Beginning','Credits','Debits','Ending','Difference','Result','Source'],r.periods.map((p,i)=>{const v=C.reconcile(r,p);return [`${E(p.account)}<br><span class="small">${p.start} → ${p.end}</span>`,E(C.money(p.beginning)),E(C.money(v.credits)),E(C.money(v.debits)),E(C.money(p.ending)),E(C.money(v.difference)),badge(v.result,v.result==='PASS'?'success':v.result==='BREAK'?'error':'warning'),`<button class="source-button" data-period="${i}">${E(p.reference)}</button>`]}),'Reconciliation checks')}<div class="panel-body"><p class="small">Beginning + posted credits − posted debits − ending = difference. Pending items stay outside the check.</p><p class="small">A full calendar month also requires complete date coverage and at least 18 covered business days.</p></div></section>`}
function changesResults(){const rows=C.searchRows(review(),filters),changed=C.changedPayments(rows),debits=rows.filter(t=>t.amount<0&&t.status==='posted').sort((a,b)=>a.date.localeCompare(b.date)),last=debits.at(-1)?.date;return `<div class="panel-head"><h2>Payment changes greater than 10%</h2>${badge(changed.length+' SIGNALS')}</div>${table(['Entity / position','Account','Prior date / amount','Changed date / amount','Change','Evidence'],changed.map(c=>[E(c.current.positionId||c.current.entity||c.current.description),E(c.current.account),`${c.previous.date}<br>${E(C.money(c.previous.amount))}`,`${c.current.date}<br>${E(C.money(c.current.amount))}`,`${c.percent.toFixed(2)}%<br>${badge(c.sustained?'3 CLEARED AT LEVEL':'UNVERIFIED',c.sustained?'success':'warning')}`,`<button class="source-button" data-tx="${E(c.current.id)}">Inspect source</button>`]))}<div class="panel-head"><h2>Last observed debit day ${last?'· '+last:''}</h2></div>${txTable(debits.filter(t=>t.date===last),'Debits on the last observed day')}`}
function changesView(){return info('A changed amount is a review signal. Three consecutive cleared payments can support a sustained level. Neither silence nor the last debit proves closure.')+`<section class="panel">${searchControls()}<div id="search-results">${changesResults()}</div></section>`}
function chainsView(){const r=review(),markers=r.transactions.filter(t=>/return|reversal|revok|unauthor|stop.pay|\br\d{2}\b|nsf|overdraft|uncollected/i.test(t.description));return info('Keep principal, fees, and OD-only events separate. Cure is measured from the return date. Bank holidays are not adjusted.')+`<div class="panel"><div class="panel-head"><h2>Linked payment chains</h2>${button('add-chain','Create chain','plus')}</div>${r.chains.length?r.chains.map((c,i)=>{const v=C.chainResult(r,c);const step=(title,t)=>`<div class="chain-step"><span>${title}</span><strong>${t?E(C.money(t.amount)):'UNVERIFIED'}</strong><small>${t?E(t.date+' · '+(t.entity||t.description)):'No source linked'}</small>${t?`<button class="source-button" data-tx="${E(t.id)}">Inspect transaction</button>`:''}</div>`;return `<div class="panel-body"><div class="actions"><h3>${E(c.counterparty||'Unknown counterparty')}</h3>${badge(c.class)}${badge(c.tier)}${badge('CURE '+v.cure,v.cure==='Y'?'success':'warning')}<button class="source-button" data-chain="${i}">Edit chain</button></div><div class="chain-flow">${step('01 · Original attempt',v.original)}<span>→</span>${step('02 · Return / recredit',v.ret)}<span>→</span>${step('03 · Linked retry',v.retries[0])}</div><p class="small">${E(c.linkEvidence||'Link evidence is unverified.')} ${v.deadline?'Cure window ends '+v.deadline+'.':''} ${c.feeIds.length} linked fee(s).</p>${v.retries.length>1?`<details><summary>All ${v.retries.length} retries</summary>${txTable(v.retries,'Linked retries')}</details>`:''}</div>`}).join(''):`<div class="empty">${icon('chain')}<h3>Build the full payment history</h3><p>Link source transactions to a chain. A marker alone does not establish a returned payment.</p>${button('add-chain','Create a payment chain','plus','primary')}</div>`}</div><section class="panel"><div class="panel-head"><h2>Return and fee marker search</h2>${badge('CANDIDATES ONLY','warning')}</div>${txTable(markers,'Marker hits for review')}</section>`}
function currentReport(){return review().reportSnapshot||buildReport(review())}
function renderEngineEvidence(disclosure,start=0){
  const engine=review()?.engineReport;
  if(!engine)return;
    const links=C.engineLinks(review()),prov=engineProvenance(engine);
    const evidence=engine.audit.transactions.slice(start,start+100).map(item=>{
      const row=links?.get(item.source_ref)?.row;
      const ref=row?`<button data-tx="${E(row.id)}">${E(item.source_ref)}</button>`:E(item.source_ref);
      return [E(item.txn_id),row?E(row.date):'—',row?(row.amount>0?'Credit':'Debit'):'—',{num:row?E(C.money(row.amount)):'—'},E(item.tag),provenanceBadge(prov.classification(item)),ref];
    });
  const target=disclosure.querySelector('.engine-evidence-page');
  const total=engine.audit.transactions.length;
  target.innerHTML=table(['Engine ID','Date','Direction',{num:'Amount'},'Engine category','Classified by','Source'],evidence,'Engine classifications')+
    `<p>Showing ${total?start+1:0}–${Math.min(start+100,total)} of ${total} classifications</p>`+
    (start>0?`<button data-evidence-page="${start-100}">Previous classifications</button>`:'')+
    (start+100<total?`<button data-evidence-page="${start+100}">Next classifications</button>`:'');
}
document.addEventListener('toggle',event=>{
  const el=event.target;
  if(el.id==='engine-judgments' && el.open && el.isConnected && !el.querySelector('.table-scroll')){
    // Issue #4: each answer with who gave it, in place of the raw judgments JSON.
    el.insertAdjacentHTML('beforeend',table(['Question','Answer','Answered by','Evidence','Status'],judgmentRows(review().engineReport),"Answers to the engine's questions"));
  }
  if(el.id==='engine-evidence'&&el.open&&!el.querySelector('table'))renderEngineEvidence(el);
},true);
document.addEventListener('click',event=>{
  const control=event.target.closest('button[data-evidence-page]');
  if(!control)return;
  const disclosure=control.closest('details');
  renderEngineEvidence(disclosure,Number(control.dataset.evidencePage));
  disclosure.querySelector('.table-scroll').focus();
});
const rerunMessage='The ledger changed. Apply the correction in exparsed, run underwriting again, and send the new report to the Desk.';
const discardWarning='This review has a completed underwriting report. Saving any change to this transaction discards that report. Desk edits are not sent back to exparsed.';
const discardedMessage='The underwriting report was discarded because the ledger changed in the Desk. To get a new report, apply the same correction in exparsed, run underwriting again, and select Send report to Desk.';
async function checkReportExport(){
  if(review().needsUnderwriting)throw Error(rerunMessage);
  const revision=await new Promise((resolve,reject)=>{
    const request=db.transaction('workspace').objectStore('workspace').get('revision');
    request.onsuccess=()=>resolve(request.result??0);
    request.onerror=()=>reject(request.error);
  });
  if(revision!==workspaceRevision)throw Error('Another tab saved changes. Reload this tab before you export the report.');
  if(review().needsUnderwriting)throw Error(rerunMessage);
}
// Engine IDs cited in Table 4 notes and Table 7 descriptors open the cited row's source evidence.
function citeHTML(text){
  const citations=C.engineCitations(review());
  return C.citedSegments(text,citations).map(s=>{
    if(!s.id)return E(s.text);
    const row=citations.rows.get(s.id);
    const label=`Open source row for ${s.id}: `+(row?`${row.date}, ${C.money(row.amount)}, ${row.description}`:'not matched to one ledger row');
    return `<button type="button" class="source-button cite-id" data-cite="${E(s.id)}" aria-label="${E(label)}">${E(s.id)}</button>`;
  }).join('');
}
const citeNotice=text=>`<div class="callout info" role="status">${icon('info')}<span>${E(text)}</span></div>`;
function openCitation(id){
  const row=C.engineCitations(review())?.rows.get(id);
  // No single row: say so, and show no source file rather than one that may not hold it.
  if(!row)return openModal('Source evidence',`<p class="small">Engine ID ${E(id)}</p>`+citeNotice(`${id} could not be matched to exactly one ledger row, so no source row is marked. Find it under Transaction classifications and source references.`),button('close-modal','Done','','primary'));
  inspectSource(row.sourceId,row);
}
function reportView(){
  if(review().needsUnderwriting)return info(discardedMessage)+`<p class="subtitle">Separate option, not a rerun: import a V2.7 report that was reviewed outside exparsed.</p><div class="actions">${button('report-json','Import a separately reviewed V2.7 report')}</div>`;

  const engine=review().engineReport;
  if(engine){
    const r=review();
    const sources=r.sources.map(source=>`<li><button class="source-button" data-source="${E(source.id)}">${E(source.name)}</button></li>`).join('');
    const index=engine.tables.map(t=>/^Table (\S+) /.exec(t.title)[1]).map(n=>`<a href="#engine-table-${E(n)}" data-jump="engine-table-${E(n)}">Table ${E(n)}</a>`).join('');
    const prov=engineProvenance(engine);
    return `${engineSummary(engine,{answers:true,provenance:true,typeset:true})}
    <nav class="report-index engine-index" aria-label="Report tables">${index}</nav>
    <p class="engine-provenance-note">${provenanceBadge('engine')} Tables are engine calculated from the classifications. Each classification shows whether a rule, an engine default, the model or the reviewer set it.</p>${t2Note()}
    <section class="engine-sources" aria-label="Source statements">
      <h2>Source statements</h2><ul>${sources || '<li>No source statements linked.</li>'}</ul>
    </section>
    <div class="actions engine-downloads">${button('download-report','Export HTML report','download','primary')}${button('download-report-json','Export report JSON','download')}</div>
    <details class="engine-snapshot"><summary>About this report snapshot</summary><p>Ledger edits discard this snapshot. Export the report to keep a copy.</p></details>
    <section class="panel"><div class="panel-body">
    <details id="engine-evidence"><summary>Transaction classifications and source references</summary><div class="engine-evidence-page"></div></details>
    ${engineBody(engine,{cite:citeHTML,figure:t2Figure,anchors:true,provenance:true,typeset:true})}
    <details id="engine-judgments" class="judgment-answers"><summary>Answers to the engine's questions (${prov.answered} answered · ${prov.open} open)</summary></details></div></section>`;
  }
  const r=currentReport(),errors=validateReport(r),ledgerErrors=C.validateLedger(review()),all=[...errors,...ledgerErrors];return `<div class="actions" style="margin-bottom:18px">${button('validate-report','Run schema validation','check')}${button('download-report','Export HTML report','download','primary')}${button('download-report-json','Export report JSON','download')}${button('report-json','Import reviewed report')}</div>${review().reportSnapshot?info('Report snapshot: '+review().reportSnapshotSource+'. Ledger changes discard this snapshot and regenerate the report.','info'):''}${info('Schema validation checks structure, field types, evidence references, and category separation. It does not certify underwriting conclusions.')}<section class="panel"><div class="report-header">${badge(all.length?'VALIDATION FAIL':'SCHEMA PASS',all.length?'error':'success')} ${badge('ANALYST REVIEW REQUIRED','warning')}<h2>${E(r.decision.verdict)}</h2><p class="subtitle">${E(r.decision.binding_constraint)}</p><p class="small">${r.revenue.qualifying_month_count} qualifying month(s) · ${r.coverage.accounts.length} account(s) · ${r.evidence.items.length} evidence records</p></div><div class="panel-body"><label>Primary servicing account<select id="primary-account">${opt('','Not verified',review().primaryAccount)}${accounts().map(a=>opt(a,a,review().primaryAccount)).join('')}</select></label><p class="small">Use source evidence to select the primary MCA-servicing account. Other accounts remain separate.</p><div class="report-index">${TABLES.map(t=>`<a href="#table-${t[0]}">Table ${t[0]}</a>`).join('')}</div>${all.length?`<pre class="error-message">${E(all.join('\n'))}</pre>`:''}</div>${TABLES.map(t=>reportTable(r,t)).join('')}<div class="panel-body"><h3>Validation results</h3>${table(['Check','Result','Detail'],r.quality.validation_checks.map(x=>[E(x.name),badge(x.result,x.result==='PASS'?'success':x.result==='FAIL'?'error':'warning'),E(x.detail)]))}<details><summary>Full canonical report data and evidence crosswalk</summary><pre>${E(JSON.stringify(r,null,2))}</pre></details></div></section>`}
function sourcesView(){const r=review();return info('Sources and review data stay in this browser. Export a backup before you change devices or clear browser storage.','info')+`<section class="panel"><div class="panel-head"><h2>Source inventory</h2><div class="actions">${button('backup','Back up review','download')}${button('restore','Restore backup')}</div></div>${r.sources.length?r.sources.map(s=>`<div class="source-card">${icon('source')}<div class="meta"><strong>${E(s.name)}</strong><p>${E(s.kind)} · ${r.transactions.filter(t=>t.sourceId===s.id).length} rows · ${E(s.account||'Account unverified')} · ${s.pages?E(s.pages)+' page(s)':''}</p>${s.gaps?badge('SOURCE GAP','warning'):badge('IMPORTED')}</div><button data-source="${E(s.id)}">Inspect source</button></div>`).join(''):`<div class="empty">${icon('source')}<h3>No sources yet</h3><p>Upload CSV, TSV, JSON, text, or a searchable PDF. Scanned pages remain marked as unavailable.</p>${button('import','Add a source','plus','primary')}</div>`}<div class="panel-body"><h3>Review settings</h3><div class="actions">${button('rename-review','Rename review')}${button('delete-review','Delete this review','','danger')}</div></div></section>`}
function openModal(title,body,footer=''){
  modalRevision++;clearTimeout(refreshContent.timer);$('#search-status').textContent='';
  const m=$('#modal');
  for(const key of Object.keys(m.dataset))delete m.dataset[key];
  m.innerHTML=`<div class="modal-head"><h2 id="modal-title">${E(title)}</h2>${button('close-modal','Close','close','subtle')}</div><div class="modal-body"><p id="modal-status" class="small" role="status" aria-live="polite" aria-atomic="true"></p>${body}</div>${footer?`<div class="modal-footer">${footer}</div>`:''}`;
  connectLabels(m);focusDialogStep(m);if(!m.open)m.showModal();m.scrollTop=0;
}
function modalError(message){
  let e=$('#modal-error');if(!e){e=document.createElement('div');e.id='modal-error';e.className='error-message';e.tabIndex=-1;$('#modal .modal-body').prepend(e)}
  e.textContent=message;e.focus();e.scrollIntoView({block:'nearest'});
}
function closeModal(){modalRevision++;$('#modal').close()}
function download(name,content,type='application/json'){const blob=content instanceof Blob?content:new Blob([content],{type});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)}
function safeName(){return review().name.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,70)||'Review'}
function formValue(id){return $('#'+id).value}
function importStart(){importState={sourceId:C.uid(),name:'Pasted ledger',kind:'pasted text',text:'',raw:'',pages:null,gaps:'',account:'',parsed:null};openModal('Add a source',`<p class="subtitle">Import a ledger, or inspect statement text before you add transactions.</p><div class="drop"><label>${icon('upload')}Choose a ledger or statement<input id="source-file" type="file" accept=".csv,.tsv,.txt,.json,.pdf"></label><p>CSV · TSV · JSON · TXT · searchable PDF · up to 20 MB</p></div><div class="field-grid"><label>Source name<input id="source-name" value="Pasted ledger" maxlength="150"></label><label>Masked account / account label<input id="source-account" placeholder="Operating · ••1234" maxlength="80"></label><label class="full">Paste ledger or statement text<textarea id="source-text" rows="8" spellcheck="false" placeholder="date,description,amount,account,source_ref&#10;2026-01-05,Original bank description,-250.00,Operating,row 12"></textarea></label></div><p class="note">Use a header row for CSV or tab-separated text. PDF text stays available for manual review. Nothing is classified automatically.</p><div id="pdf-note"></div>`,`${button('retain-source','Save evidence only')}${button('parse-source','Map columns','arrow','primary')}`)
  if(pastedDraft){$('#source-text').value=pastedDraft;pastedDraft='';}}
async function readFile(file){
  if(file.size>20*1024*1024)throw Error('This source exceeds 20 MB. Split it into smaller statement periods.');
  const revision=++modalRevision;
  const current=()=>revision===modalRevision&&$('#modal').open&&!!$('#source-file');
  const draft={sourceId:C.uid(),name:file.name,kind:file.name.split('.').at(-1).toLowerCase(),account:formValue('source-account'),raw:'',text:'',isBinary:false,pages:null,gaps:'',parsed:null};
  const controls=()=>$('#modal').querySelectorAll('#source-name,#source-account,#source-text,[data-action="parse-source"],[data-action="retain-source"]');
  for(const control of controls())control.disabled=true;
  $('#source-name').value=file.name;
  $('#pdf-note').innerHTML='<progress aria-label="Read source file"></progress><p class="small">Read and inspect the source before import.</p>';
  let pdf;
  try{
    if(draft.kind==='pdf'){
      const data=new Uint8Array(await file.arrayBuffer());if(!current())return;
      draft.raw=bytesBase64(data);draft.isBinary=true;
      const pdfjs=await import('./vendor/pdf.mjs');if(!current())return;
      pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
      pdf=await pdfjs.getDocument({data:data.slice(),isEvalSupported:false}).promise;if(!current())return;
      draft.pages=pdf.numPages;
      const lines=[],gaps=[];
      for(let page=1;page<=pdf.numPages;page++){
        if(!current())return;
        try{
          const p=await pdf.getPage(page),text=await p.getTextContent();if(!current())return;
          let line='',y=null,endX=null;const out=[];
          for(const item of text.items){
            if(item.str===undefined)continue;
            if(y!==null&&Math.abs(item.transform[5]-y)>3&&line){out.push(line);line='';endX=null;}
            const gap=endX===null?0:item.transform[4]-endX;
            line+=(line?(gap>18?'\t':gap>2?' ':''):'')+item.str;
            endX=item.transform[4]+(item.width||0);y=item.transform[5];
            if(item.hasEOL){out.push(line);line='';y=null;endX=null;}
          }
          if(line)out.push(line);
          if(!out.join('').trim())gaps.push('Page '+page+': no readable text; OCR required.');
          lines.push(`--- PAGE ${page} ---\n`+out.join('\n'));
        }catch(error){gaps.push('Page '+page+': extraction failed.');}
        if(current()){const progress=$('#pdf-note progress');progress.max=pdf.numPages;progress.value=page;}
      }
      draft.text=lines.join('\n\n');
      draft.gaps=['PDF text requires manual review. Replace the text with CSV or tab-separated rows: date, description, amount, account, source_ref. Include the original page and row in source_ref. No OCR runs.',...gaps].join(' ');
    }else{
      if(!['csv','tsv','json','txt'].includes(draft.kind))throw Error('Supported types are CSV, TSV, JSON, TXT, and PDF.');
      draft.raw=await file.text();draft.text=draft.raw;
    }
    if(!current())return;
    importState=draft;$('#source-text').value=draft.text;
    $('#pdf-note').innerHTML=draft.gaps?info(draft.gaps):'';
    toast(draft.kind==='pdf'?'PDF text is ready for review.':'Source is ready for column mapping.');
  }catch(error){
    if(!current())return;
    draft.gaps='Source unreadable: '+error.message;importState=draft;
    $('#source-text').value='';$('#pdf-note').innerHTML=info(draft.gaps);
    modalError(error.message);
  }finally{
    if(current())for(const control of controls())control.disabled=false;
    if(pdf)await pdf.destroy();
  }
}
function bytesBase64(bytes){let b='';for(let i=0;i<bytes.length;i+=8192)b+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(b)}
function base64Bytes(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}
function syncImport(){importState.name=formValue('source-name').trim()||'Pasted ledger';importState.account=C.maskAccount(formValue('source-account').trim()||'UNVERIFIED');importState.text=formValue('source-text');if(!importState.raw)importState.raw=importState.text;}
const mapFields={date:'Date',description:'Description',amount:'Signed amount',credit:'Credit column',debit:'Debit column',direction:'Direction',account:'Account label',reference:'Source page / row',entity:'Entity / funder',bankId:'Bank transaction ID',status:'Posted / pending'};
function mapImport(){syncImport();importState.parsed=C.tabular(importState.text);const headers=importState.parsed.headers;const guesses={date:['date','posteddate','transactiondate'],description:['description','memo','details','originaldescription'],amount:['amount','signedamount'],credit:['credit','credits','deposit','deposits'],debit:['debit','debits','withdrawal','withdrawals'],direction:['direction','type'],account:['account','accountid','accountlabel'],reference:['sourceref','sourcereference','reference','pageorrow'],entity:['entity','funder','counterparty'],bankId:['txid','transactionid','bankid'],status:['status','postedpending']};const guess=k=>{const i=headers.findIndex(h=>guesses[k].includes(C.normalized(h)));return i<0?'':String(i)};openModal('Map source columns',`<p class="subtitle">${E(importState.name)} · ${importState.parsed.rows.length} source rows. Confirm the date and amount conventions.</p><div class="mapping-grid" style="margin-top:20px">${Object.entries(mapFields).map(([k,title])=>`<label>${title}<select data-map="${k}">${opt('','Not mapped',guess(k))}${headers.map((h,i)=>opt(i,h,guess(k))).join('')}</select></label>`).join('')}</div><div class="field-grid" style="margin-top:20px"><label>Date convention<select id="date-format"><option value="ISO">YYYY-MM-DD only</option><option value="MDY">MM/DD/YYYY</option><option value="DMY">DD/MM/YYYY</option></select></label><label>Signed-amount convention<select id="amount-mode"><option value="normal">Positive credit · negative debit</option><option value="reverse">Positive debit · negative credit</option></select></label></div>${info('Use masked account labels. Dates without a year remain unresolved. Separate credit and debit columns take precedence over signed amount.')}<details><summary>Original rows</summary><pre>${E(importState.text.slice(0,10000))}</pre></details>`,`${button('import','Start again')}${button('preview-import','Validate & preview','check','primary')}`)}
function previewImport(){const map=Object.fromEntries([...document.querySelectorAll('[data-map]')].map(e=>[e.dataset.map,e.value]));if(map.date===''||map.description===''||(map.amount===''&&map.credit===''&&map.debit===''))throw Error('Map a date, description, and amount or credit/debit column.');if(importState.kind==='pdf'&&map.reference==='')throw Error('For PDF text, map a source-reference column with the original page and row.');const result=C.mapRows(importState.parsed,map,{dateFormat:formValue('date-format'),amountMode:formValue('amount-mode'),account:importState.account,sourceId:importState.sourceId});importState.result=result;const duplicates=result.accepted.filter(t=>review().transactions.some(x=>(t.bankId&&x.bankId===t.bankId&&x.account===t.account)||t.date===x.date&&t.amount===x.amount&&t.description===x.description&&t.account===x.account));openModal('Review the import',`<div class="actions">${badge(result.accepted.length+' VALID ROWS','success')}${badge(result.rejected.length+' UNRESOLVED ROWS',result.rejected.length?'warning':'')}${duplicates.length?badge(duplicates.length+' POSSIBLE DUPLICATES','warning'):''}</div><p class="note">Check the values against the source. Repeated values are retained as separate records. Every category starts as UNVERIFIED.</p>${table(['Date','Description','Amount','Account','Source'],result.accepted.slice(0,30).map(t=>[E(t.date),E(t.description),E(C.money(t.amount)),E(t.account),E(t.sourceRef)]),'Import preview')}<p class="small">First ${Math.min(30,result.accepted.length)} of ${result.accepted.length} valid rows.</p>${result.rejected.length?`<details open><summary>Unresolved rows remain in the source gap log</summary>${table(['Row','Issue','Source values'],result.rejected.map(x=>[E(x.row),E(x.reason),E(x.values.join(' | '))]))}</details>`:''}${duplicates.length?info('Possible duplicates exist across sources. They remain separate until source review resolves them. Totals are provisional.'):''}<label class="check" style="margin-top:18px"><input id="confirm-import" type="checkbox">I checked the date, direction, amount, account, and source-reference mapping.</label>`,`${button('close-modal','Cancel')}${button('commit-import',`Add ${result.accepted.length} transactions`,'plus','primary')}`)}
async function commitSource(only=false){if(only)syncImport();else if(!$('#confirm-import').checked)throw Error('Confirm the source mapping before you add transactions.');if(!importState.raw.trim()&&!importState.text.trim())throw Error('Add source content first.');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(importState.raw)))).map(x=>x.toString(16).padStart(2,'0')).join('');if(review().sources.some(s=>s.hash===hash))throw Error('This exact source already exists in the review. Inspect it in the source library.');const result=only?{accepted:[],rejected:[]}:importState.result;const s={id:importState.sourceId,name:importState.name,kind:importState.kind,account:importState.account,raw:importState.raw,text:importState.text,isBinary:!!importState.isBinary,pages:importState.pages,hash,added:new Date().toISOString(),rejected:result.rejected,gaps:[importState.gaps,only?'Evidence only; transactions not extracted.':'',result.rejected.length?result.rejected.length+' unresolved rows excluded from transaction totals.':''].filter(Boolean).join(' ')};review().sources.push(s);review().transactions.push(...result.accepted);await persist();closeModal();render();toast('Source saved in this browser.');}
function inspectTx(id){const t=review().transactions.find(x=>x.id===id),s=review().sources.find(x=>x.id===t.sourceId),discards=!!review().engineReport;const item=C.engineLinks(review())?.get(t.engineSourceRef)?.item;openModal('Transaction evidence',`<dl class="key-value"><dt>Report transaction ID</dt><dd class="mono">${E(t.id)}</dd><dt>Source</dt><dd>${E(s.name)} · ${E(t.sourceRef)}</dd><dt>Date / amount</dt><dd>${E(t.date)} · <strong>${E(C.money(t.amount))}</strong></dd><dt>Original description</dt><dd>${E(t.description)}</dd><dt>Account</dt><dd>${E(t.account)}</dd>${item?`<dt>Engine category</dt><dd>${E(item.tag)}</dd><dt>Classified by</dt><dd>${provenanceBadge(engineProvenance(review().engineReport).classification(item))}</dd><dt>Engine source reference</dt><dd>${E(item.source_ref)}</dd>`:''}<dt>Bank transaction ID</dt><dd>${E(t.bankId||'UNAVAILABLE')}</dd></dl><hr style="border:0;border-top:1px solid var(--line);margin:22px 0">${discards?`<div class="callout" id="tx-discard-warning">${icon('info')}<span>${E(discardWarning)}</span></div>`:''}<div class="field-grid"><label>Entity / funder label<input id="tx-entity" value="${E(t.entity)}"></label><label>Desk category<select id="tx-tag">${(t.amount>0?C.CREDIT_TAGS:C.DEBIT_TAGS).map(tag=>opt(tag,tag,t.tag)).join('')}</select></label><label>Position ID (required for MCA)<input id="tx-position" value="${E(t.positionId)}" placeholder="Separate IDs for separate positions"></label><label>Posting status<select id="tx-status">${opt('posted','Posted',t.status)}${opt('pending','Pending',t.status)}</select></label><label class="full">Classification evidence / source note<textarea id="tx-note" rows="3" placeholder="State the source evidence for the category or relationship.">${E(t.evidenceNote)}</textarea></label><label class="check full"><input type="checkbox" id="tx-cleared"${t.cleared?' checked':''}>Source evidence confirms that this transaction cleared.</label></div><details><summary>Original imported row</summary><pre>${E(JSON.stringify(t.raw,null,2))}</pre></details>`,`${button('source-from-tx','View original source','source')}${discards?`${button('close-modal','Cancel')}<button class="primary btn-icon" data-action="save-tx" aria-describedby="tx-discard-warning">${icon('check')}Save and discard report</button>`:button('save-tx','Save review','check','primary')}`);$('#modal').dataset.tx=id}
async function saveTx(){const t=review().transactions.find(x=>x.id===$('#modal').dataset.tx);const tag=formValue('tx-tag'),note=formValue('tx-note').trim(),positionId=formValue('tx-position').trim(),status=formValue('tx-status'),cleared=$('#tx-cleared').checked;if(tag!=='UNVERIFIED'&&!note)throw Error('Add source evidence for the classification.');if(tag==='MCA'&&!positionId)throw Error('Assign a distinct position ID. A funder name alone is not a position.');if(status==='pending'&&cleared)throw Error('A pending transaction cannot be marked cleared.');const discarded=!!review().engineReport;Object.assign(t,{entity:formValue('tx-entity').trim(),tag,evidenceNote:note,positionId,status,cleared});await persist();closeModal();render();toast(discarded?'Saved. '+discardedMessage:'Classification saved. Dependent views recompute from the ledger.');}
function inspectSource(id,row=null){const s=review().sources.find(x=>x.id===id),text=s.text||s.raw,limit=150000;
  // With a row, mark its exact evidence line, or say why no line is marked. Never mark a nearby guess.
  const hit=row?C.locateSourceLine(text,row,limit):null;
  const marked=hit?.lines?`<p class="small" role="status">Marked row: ${E(row.sourceRef)} · ${E(row.date)} · ${E(C.money(row.amount))} · ${E(row.description)}</p>`:'';
  const notice=row&&!hit.lines?citeNotice(hit.reason==='preview'?'The cited row is past the 150,000-character preview, so no row is marked. Download the original to see it.':`${row.sourceRef} could not be found exactly in this source text, so no row is marked.`):'';
  // The marked line is a block, so the newlines on either side of it are dropped; the preview limit is unchanged.
  const head=hit?.lines?hit.lines.slice(0,hit.line).join('\n'):'',tail=hit?.lines?text.slice(0,limit).slice(head.length+(hit.line?1:0)+hit.lines[hit.line].length+1):'';
  const body=hit?.lines?`${E(head)}<span class="source-line-cited" id="cited-line" aria-current="true">${E(hit.lines[hit.line])}</span>${E(tail)}`:E(text.slice(0,limit));
  openModal('Source evidence',`<h3>${E(s.name)}</h3><p class="small">${E(s.kind)} · ${E(s.account)} · added ${E(s.added.slice(0,10))}</p>${s.gaps?info(s.gaps):''}${marked}${notice}<details open><summary>Original source text</summary><pre>${body}</pre></details>${text.length>limit?'<p>Preview limited to 150,000 characters. Download the source for all content.</p>':''}<details><summary>Unresolved source rows (${s.rejected?.length||0})</summary><pre>${E(JSON.stringify(s.rejected||[],null,2))}</pre></details>`,`${button('download-source','Download original','download')}${button('close-modal','Done','','primary')}`);$('#modal').dataset.source=id;
  $('#cited-line')?.scrollIntoView({block:'center'})}
function periodForm(index=null){const p=index!==null?review().periods[index]:{account:accounts()[0]||'',start:'',end:'',beginning:null,ending:null,complete:false,reference:''};openModal('Reconcile a statement period',`<div class="field-grid"><label>Account<select id="period-account">${accounts().map(a=>opt(a,a,p.account)).join('')}</select></label><label>Source file / page / balance reference<input id="period-reference" value="${E(p.reference)}" required></label><label>Period start<input id="period-start" required type="date" value="${E(p.start)}"></label><label>Period end<input id="period-end" required type="date" value="${E(p.end)}"></label><label>Beginning balance<input id="period-begin" inputmode="decimal" value="${p.beginning===null?'':p.beginning/100}"></label><label>Ending balance<input id="period-endbalance" inputmode="decimal" value="${p.ending===null?'':p.ending/100}"></label><label class="check full"><input id="period-complete" type="checkbox"${p.complete?' checked':''}>I verified all posted transactions and continuous coverage for these dates, including days with no activity.</label></div><p class="note">The check includes all posted ledger rows for this account and period. Resolve duplicates and source gaps before you verify completeness.</p>`,`${button('close-modal','Cancel')}${button('save-period','Run reconciliation','check','primary')}`);$('#modal').dataset.period=index===null?'':String(index)}
async function savePeriod(){const p={id:C.uid(),account:formValue('period-account'),start:formValue('period-start'),end:formValue('period-end'),beginning:C.cents(formValue('period-begin')),ending:C.cents(formValue('period-endbalance')),complete:$('#period-complete').checked,reference:formValue('period-reference').trim()};if(!p.account||!p.start||!p.end||p.start>p.end||!p.reference)throw Error('Set the account, valid dates, and balance source reference.');if(p.complete&&(p.beginning===null||p.ending===null))throw Error('Complete coverage requires both balance checkpoints.');const index=$('#modal').dataset.period;if(index==='')review().periods.push(p);else review().periods[Number(index)]=p;await persist();closeModal();render();toast('Reconciliation check: '+C.reconcile(review(),p).result)}
function chainForm(index=null){const c=index!==null?review().chains[index]:{id:C.uid(),counterparty:'',originalId:'',returnId:'',retryIds:[],feeIds:[],class:'UNKNOWN',tier:'UNKNOWN',reason:'',linkEvidence:'',windowCovered:false},tx=review().transactions;const select=(id,label,value,items,multi=false)=>`<label>${label}<select id="${id}"${multi?' multiple size="4"':''}>${multi?'':opt('','Unidentified',value)}${items.map(t=>`<option value="${E(t.id)}"${(multi?value.includes(t.id):value===t.id)?' selected':''}>${E(t.date+' · '+C.money(t.amount)+' · '+t.account+' · '+t.description.slice(0,60))}</option>`).join('')}</select></label>`;openModal('Link a payment chain',`<div class="field-grid"><label>Counterparty<input id="chain-entity" value="${E(c.counterparty)}"></label><label>Reported return reason / R-code<input id="chain-reason" value="${E(c.reason)}" placeholder="UNKNOWN"></label>${select('chain-original','Original attempt (debit)',c.originalId,tx.filter(t=>t.amount<0))}${select('chain-return','Actual return / recredit (credit)',c.returnId,tx.filter(t=>t.amount>0))}${select('chain-retries','Linked retries · multiple selection',c.retryIds,tx.filter(t=>t.amount<0),true)}${select('chain-fees','Separate fee transactions',c.feeIds,tx.filter(t=>t.amount<0),true)}<label>Return class<select id="chain-class">${['UNKNOWN','Class A','Class B'].map(x=>opt(x,x,c.class)).join('')}</select></label><label>Tier<select id="chain-tier">${['UNKNOWN','T1','T2','T3'].map(x=>opt(x,x,c.tier)).join('')}</select></label><label class="full">Evidence for the same obligation, counterparty, and linked events<textarea id="chain-note" rows="3">${E(c.linkEvidence)}</textarea></label><label class="check full"><input type="checkbox" id="chain-window"${c.windowCovered?' checked':''}>The account has complete coverage for the two business days after the return date.</label></div>${info('An NSF fee alone is not a return. For fee-only evidence, leave the original and return unidentified. Cure remains UNKNOWN.')}`,`${button('close-modal','Cancel')}${button('save-chain','Save chain','chain','primary')}`);$('#modal').dataset.chain=index===null?'':String(index);$('#modal').dataset.chainId=c.id}
async function saveChain(){const values=id=>[...$('#'+id).selectedOptions].map(o=>o.value);const c={id:$('#modal').dataset.chainId,counterparty:formValue('chain-entity').trim(),originalId:formValue('chain-original'),returnId:formValue('chain-return'),retryIds:values('chain-retries'),feeIds:values('chain-fees'),class:formValue('chain-class'),tier:formValue('chain-tier'),reason:formValue('chain-reason').trim(),linkEvidence:formValue('chain-note').trim(),windowCovered:$('#chain-window').checked};if(!c.originalId&&!c.returnId&&!c.feeIds.length)throw Error('Link at least one source transaction.');const ids=[c.originalId,c.returnId,...c.retryIds,...c.feeIds].filter(Boolean);if(new Set(ids).size!==ids.length)throw Error('A transaction cannot fill more than one role in a chain.');if((c.class!=='UNKNOWN'||c.tier!=='UNKNOWN')&&(!c.linkEvidence||!c.originalId||!c.returnId))throw Error('A return classification requires an actual attempt, return, and source evidence.');const original=review().transactions.find(t=>t.id===c.originalId),ret=review().transactions.find(t=>t.id===c.returnId);if(original&&ret&&(ret.date<original.date||ret.account!==original.account))throw Error('The return must follow the attempt in the same account.');const index=$('#modal').dataset.chain;if(review().chains.some((other,i)=>String(i)!==index&&c.returnId&&other.returnId===c.returnId))throw Error('This return already belongs to another chain.');if(index==='')review().chains.push(c);else review().chains[Number(index)]=c;await persist();closeModal();render();toast('Payment chain saved with explicit evidence status.');}
function exportRows(){const rows=view==='funding'?fundingRows():view==='seven'?sevenWindow().rows:view==='strips'?strippedRows():view==='changes'?(()=>{const a=C.searchRows(review(),filters).filter(t=>t.amount<0&&t.status==='posted'),last=a.map(t=>t.date).sort().at(-1);return a.filter(t=>t.date===last)})():view==='ledger'?ledgerRows():C.searchRows(review(),filters);const errors=C.validateLedger(review());if(errors.length)throw Error('Export blocked: '+errors.join('; '));const links=C.engineLinks(review());const header=['date','amount','direction','description','account','source_file','source_reference','transaction_id','category','posting_status','cleared','entity','evidence_note','engine_category','engine_tag_source','engine_source_reference'];const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
  const textCell=v=>quote(/^[=+@\-\t\r]/.test(String(v??''))?"'"+v:v);
  const amountCell=cents=>{
    const digits=String(Math.abs(cents)).padStart(3,'0');
    return quote((cents<0?'-':'')+digits.slice(0,-2)+'.'+digits.slice(-2));
  };
  const body=rows.map(t=>{const item=links?.get(t.engineSourceRef)?.item;return [t.date,t.amount,t.amount>0?'credit':'debit',t.description,t.account,review().sources.find(s=>s.id===t.sourceId).name,t.sourceRef,t.id,t.tag,t.status,t.cleared,t.entity,t.evidenceNote,item?.tag,item?.tag_source,item?.source_ref]});download(safeName()+'_transactions.csv',[header.map(textCell),...body.map(row=>row.map((value,column)=>column===1?amountCell(value):textCell(value)))].map(row=>row.join(',')).join('\r\n'),'text/csv;charset=utf-8');toast('Transaction export passed field and category checks.');}
function checkBackup(r){if(!r||typeof r!=='object'||typeof r.name!=='string'||typeof r.id!=='string')throw Error('Invalid review backup.');for(const k of ['sources','transactions','periods','chains','savedViews'])if(!Array.isArray(r[k]))throw Error('Backup is missing '+k);for(const s of r.sources)for(const k of ['id','name','kind','raw','text','account','added','gaps'])if(typeof s[k]!=='string')throw Error('Invalid source field: '+k);for(const t of r.transactions){for(const k of ['id','sourceId','sourceRef','date','description','entity','account','bankId','status','tag','evidenceNote','positionId'])if(typeof t[k]!=='string')throw Error('Invalid transaction field: '+k);if(!Array.isArray(t.raw)||typeof t.sourceRow!=='number')throw Error('Invalid source row.');}const errors=C.validateLedger(r);if(errors.length)throw Error(errors.join('; '));for(const p of r.periods)if(!C.dateISO(p.start)||!C.dateISO(p.end)||p.start>p.end||typeof p.account!=='string'||typeof p.reference!=='string'||typeof p.complete!=='boolean'||![p.beginning,p.ending].every(x=>x===null||Number.isSafeInteger(x)))throw Error('Invalid reconciliation period.');for(const c of r.chains)if(!Array.isArray(c.retryIds)||!Array.isArray(c.feeIds)||typeof c.linkEvidence!=='string'||typeof c.id!=='string')throw Error('Invalid payment chain.');for(const v of r.savedViews)if(typeof v.name!=='string'||!v.filters||!nav.some(n=>n[0]===v.view))throw Error('Invalid saved view.');if(r.engineReport)checkEngineReport(r.engineReport);const reportErrors=validateReport(r.reportSnapshot||buildReport(r));if(reportErrors.length)throw Error('Backup report schema: '+reportErrors.join('; '));return r;}
function uploadDialog(kind){openModal(kind==='backup'?'Restore a review backup':'Validate a V2.7 report',`<p class="subtitle">${kind==='backup'?'Restore a backup into a separate review. Existing reviews remain intact.':'Validate the canonical JSON file against required sections, fields, types, and evidence references. An external report does not replace the ledger.'}</p><label style="margin-top:20px">Choose JSON file<input id="json-file" type="file" accept=".json"></label><div id="json-result"></div>`,button('close-modal','Done','','primary'));$('#modal').dataset.jsonKind=kind;}
async function readJSON(file){if(file.size>40*1024*1024)throw Error('JSON file exceeds 40 MB.');const revision=++modalRevision,kind=$('#modal').dataset.jsonKind,text=await file.text();if(revision!==modalRevision||!$('#modal').open)return;const j=JSON.parse(text);if(kind==='backup'){if(j.format!=='surge-review-backup-v1')throw Error('Not a Surge review backup.');const r=checkBackup(j.review);r.id=C.uid();r.name+=' · restored';state.reviews.push(r);state.selected=r.id;await persist(true);closeModal();clearFilters();render();toast('Backup restored as a separate review.');}else{const errors=validateReport(j);pendingCanonical=errors.length?null:{report:j,name:file.name};$('#json-result').innerHTML=errors.length?`<pre class="error-message">${E(errors.join('\n'))}</pre>`:info('PASS — required checks passed. Review: '+j.report_meta.merchant_name+'. Evidence truth still requires independent review.','info')+button('use-canonical','Use this report snapshot','check','primary')}}
function textDialog(kind){const config={new:['New underwriting review','Merchant / review name',''],rename:['Rename review','Merchant / review name',review().name],save:['Save this view','View name',nav.find(n=>n[0]===view)[1]]}[kind];openModal(config[0],`<label>${config[1]}<input id="text-value" required maxlength="120" value="${E(config[2])}"></label>`,`${button('close-modal','Cancel')}${button('confirm-text','Save','','primary')}`);$('#modal').dataset.kind=kind;}
async function confirmText(){const name=formValue('text-value').trim();if(!name)throw Error('Enter a name.');const kind=$('#modal').dataset.kind;if(kind==='new'){const r=C.newReview(name);state.reviews.push(r);state.selected=r.id;await writeWorkspace();clearFilters();view='ledger';limit=100}else if(kind==='rename')review().name=name;else review().savedViews.push({name,view,filters:{...filters}});if(kind!=='new')await persist(true);closeModal();render();toast('Saved.');}
async function demo(){const existing=state.reviews.find(r=>r.demo);if(existing){state.selected=existing.id;await writeWorkspace(true);render();return;}const r=C.newReview('Sample review · synthetic');r.demo=true;const sourceId=C.uid();const lines=[['2026-09-02','Northstar Capital funding wire',42000,'Northstar Capital','STRIP_FUNDING',false],['2026-09-03','Card settlement deposit',4800,'Card processor','REV_PROCESSOR',true],['2026-09-04','Operating account transfer',6000,'Internal transfer','STRIP_TRANSFER',true],['2026-09-08','NORTHSTAR CAP ACH PAYMENT',-650,'Northstar Capital','MCA',true],['2026-09-09','NORTHSTAR CAP ACH PAYMENT',-650,'Northstar Capital','MCA',true],['2026-09-10','NORTHSTAR CAP ACH PAYMENT',-650,'Northstar Capital','MCA',true],['2026-09-11','Card settlement deposit',7100,'Card processor','REV_PROCESSOR',true],['2026-09-14','NORTHSTAR CAP ACH PAYMENT',-520,'Northstar Capital','MCA',true],['2026-09-15','NORTHSTAR CAP ACH PAYMENT',-520,'Northstar Capital','MCA',true],['2026-09-16','NORTHSTAR CAP ACH PAYMENT',-520,'Northstar Capital','MCA',true],['2026-09-17','NORTHSTAR CAP ACH PAYMENT',-520,'Northstar Capital','MCA',false],['2026-09-17','ACH RETURN R01 NORTHSTAR CAP',520,'Northstar Capital','STRIP_RECREDIT',true],['2026-09-17','NSF returned item fee',-35,'Bank','FEE_NSF_OD',true],['2026-09-18','NORTHSTAR CAP RETRY',-520,'Northstar Capital','MCA',true],['2026-09-21','PAYROLL COMPANY ACH',-3400,'Payroll','PAYROLL',true],['2026-09-23','ACH CREDIT ORIGINATOR UNKNOWN',12500,'','UNVERIFIED',false]];const raw='date,description,amount,account\n'+lines.map(l=>`${l[0]},${l[1]},${l[2]},Operating ••4821`).join('\n');r.sources=[{id:sourceId,name:'SYNTHETIC_sample_ledger.csv',kind:'csv',account:'Operating ••4821',raw,text:raw,pages:null,gaps:'Synthetic teaching data. No real merchant or complete statement coverage.',rejected:[],added:new Date().toISOString()}];r.transactions=lines.map((l,i)=>({id:C.uid(),sourceId,sourceRef:'row '+(i+2),sourceRow:i+2,date:l[0],description:l[1],amount:C.cents(String(l[2])),entity:l[3],account:'Operating ••4821',bankId:'',status:'posted',cleared:l[5],tag:l[4],positionId:l[4]==='MCA'?'SAMPLE-P1':'',evidenceNote:l[4]==='UNVERIFIED'?'':'Synthetic example classification; not actual bank evidence.',raw:l}));r.primaryAccount='Operating ••4821';r.chains=[{id:C.uid(),counterparty:'Northstar Capital · synthetic',originalId:r.transactions[10].id,returnId:r.transactions[11].id,retryIds:[r.transactions[13].id],feeIds:[r.transactions[12].id],class:'Class A',tier:'T2',reason:'R01',linkEvidence:'Synthetic linked attempt, recredit, and cleared retry for demonstration only.',windowCovered:true}];state.reviews.push(r);state.selected=r.id;await persist();drill=null;filters={q:'Northstar',account:'',direction:'',start:'',end:''};render();toast('Separate synthetic sample opened.');}
const actions={'close-toast':closeToast,
'import':importStart,'close-modal':closeModal,'parse-source':mapImport,'preview-import':previewImport,'commit-import':()=>commitSource(false),'retain-source':()=>commitSource(true),'save-tx':saveTx,'source-from-tx':()=>{const t=review().transactions.find(x=>x.id===$('#modal').dataset.tx);inspectSource(t.sourceId,t.exparsedFile?t:null)},'add-period':()=>periodForm(),'save-period':savePeriod,'add-chain':()=>chainForm(),'save-chain':saveChain,'new-review':()=>textDialog('new'),'rename-review':()=>textDialog('rename'),'save-view':()=>textDialog('save'),'confirm-text':confirmText,'demo':demo,
'reset-filters':()=>{clearFilters();limit=100;refreshContent({preserveSearch:false})},'clear-drill':()=>{drill=null;refreshContent();$('#search')?.focus();},'show-more':()=>{limit+=100;refreshContent()},'export-csv':exportRows,'backup':()=>{checkBackup(review());download(safeName()+'_backup.json',JSON.stringify({format:'surge-review-backup-v1',review:review()},null,2));toast('Backup exported. It contains the full local source evidence.');},'restore':()=>uploadDialog('backup'),'report-json':()=>uploadDialog('report'),
'download-report':async()=>{await checkReportExport();if(review().engineReport)return download(safeName()+'_underwriting.html',engineHTML(review().engineReport,{reviewName:review().name,exportedAt:new Date().toISOString(),citations:C.engineCitations(review()),sourceNames:new Map(review().sources.map(s=>[s.id,s.name]))}),'text/html;charset=utf-8');const r=currentReport(),errors=C.validateLedger(review());if(errors.length)throw Error('Export blocked: '+errors.join('; '));download(safeName()+'_V2_7_Report.html',reportHTML(r),'text/html;charset=utf-8');toast('Ten-table HTML report exported after required validation.');},'download-report-json':async()=>{await checkReportExport();if(review().engineReport)return download(safeName()+'_underwriting.json',JSON.stringify(checkEngineReport(review().engineReport),null,2));const r=currentReport(),errors=[...validateReport(r),...C.validateLedger(review())];if(errors.length||r.quality.validation_checks.some(c=>c.result==='FAIL'))throw Error('Export blocked. Check the validation results. '+errors.join('; '));download(safeName()+'_V2_7_Report.json',JSON.stringify(r,null,2));toast('Canonical report JSON exported after validation.');},'validate-report':()=>{const errors=[...C.validateLedger(review()),...validateReport(currentReport())];toast(errors.length?'FAIL — '+errors.join('; '):'PASS — schema and category checks. Financial evidence review remains incomplete.',errors.length?'error':'info');refreshContent();},
'use-canonical':async()=>{if(!pendingCanonical)throw Error('Validate a report first.');const errors=validateReport(pendingCanonical.report);if(errors.length)throw Error(errors.join('; '));delete review().engineReport;delete review().needsUnderwriting;review().reportSnapshot=pendingCanonical.report;review().reportSnapshotSource=pendingCanonical.name;await persist(true);pendingCanonical=null;closeModal();view='report';render();toast('Report snapshot saved. New ledger changes will invalidate it.');},
'export-menu':()=>openModal('Export review',`<p class="subtitle">Export the current report or review records.</p><div class="view-list" style="margin-top:20px">${[['download-report','HTML report','Ten tables, embedded data, and source references. Opens offline.'],['download-report-json','Report JSON','Report data and evidence for this review.'],['export-csv','Transaction CSV','Matching rows with fixed columns and source references.'],['backup','Review backup','Sources, transactions, labels, chains, and saved views.']].map(([a,t,d])=>`<button class="view-card" data-action="${a}">${icon('download')}<strong>${t}</strong><span>${d}</span></button>`).join('')}</div>`,button('close-modal','Done','','primary')),
'download-source':()=>{const s=review().sources.find(x=>x.id===$('#modal').dataset.source);download(s.name,s.isBinary?new Blob([base64Bytes(s.raw)],{type:'application/pdf'}):s.raw,s.kind==='csv'?'text/csv':'text/plain');},
'delete-review':()=>openModal('Delete this local review',`<p>This removes ${E(review().name)} and its source data from this browser. Export a backup first if you need it.</p>`,`${button('close-modal','Keep review')}${button('confirm-delete-review','Delete review','','danger')}`),
'confirm-delete-review':async()=>{state.reviews=state.reviews.filter(r=>r.id!==state.selected);if(!state.reviews.length)state.reviews.push(C.newReview('Untitled review'));state.selected=state.reviews[0].id;await writeWorkspace();closeModal();clearFilters();render();toast('Local review deleted.');}
};
function restoreViewFromURL(){
  const requested=location.hash.slice(1);
  const next=nav.some(([id])=>id===requested)?requested:'ledger';
  if(view!==next){view=next;limit=100;if(review())render({focusHeading:true});}
}
restoreViewFromURL();
window.addEventListener('popstate',restoreViewFromURL);
let pastedDraft='';
$('#modal').addEventListener('cancel',()=>{
  const input=$('#source-text');
  if(input)pastedDraft=input.value;
});
$('#modal').addEventListener('close',()=>{const m=$('#modal');if(m.open)return;modalRevision++;m.replaceChildren();m.returnValue='';importState=null;pendingCanonical=null;for(const key of Object.keys(m.dataset))delete m.dataset[key]});
// Report jumps scroll to a table and focus it. They leave the URL alone: the hash names the open view.
function jumpTo(id){const t=document.getElementById(id);if(!t)return;if(!t.hasAttribute('tabindex'))t.setAttribute('tabindex','-1');t.scrollIntoView({block:'start'});t.focus({preventScroll:true});}
document.addEventListener('click',e=>{const a=e.target.closest('a[data-jump]');if(a){e.preventDefault();jumpTo(a.dataset.jump);}});
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;try{if(b.dataset.view){view=b.dataset.view;history.pushState(null,'','#'+view);limit=100;render({focusHeading:true});return;}if(b.dataset.drill!==undefined){openDrill(b.dataset.drill);return;}if(b.dataset.cite){openCitation(b.dataset.cite);return;}if(b.dataset.tx){inspectTx(b.dataset.tx);return;}if(b.dataset.source){inspectSource(b.dataset.source);return;}if(b.dataset.period!==undefined){periodForm(Number(b.dataset.period));return;}if(b.dataset.chain!==undefined){chainForm(Number(b.dataset.chain));return;}if(b.dataset.saved!==undefined){const v=review().savedViews[Number(b.dataset.saved)];drill=null;filters={...v.filters};view=v.view;limit=100;render({focusHeading:true});return;}if(actions[b.dataset.action])await actions[b.dataset.action]();}catch(error){if($('#modal').open)modalError(error.message);else toast(error.message,'error')}});
document.addEventListener('compositionend',e=>{if(e.target.id==='search'){filters.q=e.target.value;refreshContent({resultsOnly:true})}});
document.addEventListener('input',e=>{if(e.target.id==='search'){filters.q=e.target.value;limit=100;if(!e.isComposing)refreshContent({resultsOnly:true})}});
document.addEventListener('change',async e=>{try{if(e.target.dataset.filter){filters[e.target.dataset.filter]=e.target.value;limit=100;refreshContent();}if(e.target.id==='review-switch'){state.selected=e.target.value;await writeWorkspace(true);limit=100;clearFilters();render();}if(e.target.id==='primary-account'){review().primaryAccount=e.target.value;await persist();refreshContent();}if(e.target.id==='source-file'&&e.target.files[0])await readFile(e.target.files[0]);if(e.target.id==='json-file'&&e.target.files[0])await readJSON(e.target.files[0]);}catch(error){if($('#modal').open)modalError(error.message);else toast(error.message,'error')}});
// ---- Workbench: statements sent from exparsed ----
// exparsed (same origin) writes a package to the 'surge-workbench-handoff' database and posts
// {type:'handoff'} on the 'surge-workbench' channel. The desk previews it; nothing is added
// until the analyst confirms. All rows start UNVERIFIED, as with any other import.
let inbox=[],inboxState=null,inboxBusy=false,inboxRenderOnClose=false;
const plural=(n,one,many=one+'s')=>`${n} ${n===1?one:many}`;
async function inboxList(){
  const db=await openOutbox();
  try{return await new Promise((resolve,reject)=>{
    const ids=[];
    const request=db.transaction('outbox').objectStore('outbox').index('sentAt').openKeyCursor();
    request.onsuccess=()=>{const cursor=request.result;if(cursor){ids.push(cursor.primaryKey);cursor.continue();}else resolve(ids);};
    request.onerror=()=>reject(request.error);
  });}finally{db.close();}
}
async function inboxRead(id){
  const db=await openOutbox();
  try{return await new Promise((resolve,reject)=>{
    const r=db.transaction('outbox').objectStore('outbox').get(id);
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });}finally{db.close();}
}
async function inboxDelete(id){const d=await openOutbox();return new Promise((resolve,reject)=>{const tx=d.transaction('outbox','readwrite');tx.objectStore('outbox').delete(id);d.close();tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error)})}
async function checkInbox(open=false){
  try{
    const saved=new Set(state.reviews.flatMap(r=>r.importedPackages||[]));
    inbox=(await inboxList()).filter(id=>!saved.has(id));
  }catch{inbox=[]}
  if(open&&inbox.length&&!$('#modal').open)await showInbox();else if(!$('#modal').open)render();else inboxRenderOnClose=true;
}
async function showInbox(){
  const pkg=inbox.length?await inboxRead(inbox[0]):null;if(!pkg){toast('Nothing waiting from exparsed.');return;}
  const originals=await Promise.all((pkg.originals||[]).map(async o=>({name:o.name,type:o.type,size:o.size,bytes:o.blob?new Uint8Array(await o.blob.arrayBuffer()):null})));
  if(pkg.engineReport){
    checkEngineReport(pkg.engineReport);
    if(JSON.stringify({...pkg.ledger,exportedAt:pkg.engineReport.ledger.exportedAt})!==JSON.stringify(pkg.engineReport.ledger))
      throw Error('The report ledger differs from the statements in this package.');
  }
  const entries=convertHandoff({...pkg,originals});
  await Promise.all(entries.map(finishSource));
  const r=review();
  const separateReport=!!pkg.engineReport && (r.sources.length>0 || r.transactions.length>0 || !!r.reportSnapshot || !!r.engineReport);
  for(const e of entries){
    if(separateReport)continue;
    e.exists=r.sources.some(s=>s.hash===e.source.hash);
    e.duplicates=e.accepted.filter(t=>r.transactions.some(x=>t.date===x.date&&t.amount===x.amount&&t.description===x.description&&t.account===x.account)).length;
  }
  inboxState={pkg,entries};
  render();
  const add=entries.filter(e=>!e.exists),rows=add.reduce((n,e)=>n+e.accepted.length,0),rowsAll=entries.reduce((n,e)=>n+e.accepted.length,0),unres=add.reduce((n,e)=>n+e.rejected.length,0);
  const unverifiedAcct=C.maskAccount('UNVERIFIED');
  const fileRows=entries.flatMap((e,ei)=>e.files.map((f,fi)=>[`<span class="wrap-cell">${E(e.name)}${e.files.length>1?`<br><span class="small">${E(f.name)}</span>`:''}</span>`,f.account===unverifiedAcct&&!e.exists&&!pkg.engineReport?`<input data-inbox-acct="${ei}:${fi}" name="inbox-account-${ei}-${fi}" autocomplete="off" spellcheck="false" aria-label="Account label for ${E(f.name)}" placeholder="e.g. Operating ••1234…" maxlength="80" style="min-width:12em">`:E(f.account),E(f.period?f.period.start+' – '+f.period.end:'—'),(f.status==='verified'?badge('VERIFIED','success'):badge(String(f.status).toUpperCase(),'warning'))+`<br><span class="small">${f.accepted} valid${f.rejected?` · ${f.rejected} unresolved`:''}</span>`,e.exists?badge('ALREADY IN REVIEW','warning'):e.duplicates?badge(e.duplicates+' POSSIBLE DUPLICATES','warning'):(f.gaps.length?badge(f.gaps.length+' SOURCE GAP'+(f.gaps.length>1?'S':''),'warning'):badge('READY'))]));
  const gaps=entries.filter(e=>e.source.gaps).map(e=>`<li><strong>${E(e.name)}</strong>: ${E(e.source.gaps)}</li>`).join('');
  const preview=add.flatMap(e=>e.accepted).slice(0,30).map(t=>[E(t.date),E(t.description),E(C.money(t.amount)),E(t.account),E(t.sourceRef)]);
  const startNew=separateReport || (r.transactions.length>0&&!entries.every(e=>e.exists));
  const suggested=(entries[0]?.name||'exparsed import').replace(/\.[a-z0-9]+$/i,'')+(entries.length>1?` +${entries.length-1}`:'');
  openModal('Statements from exparsed',`${info(pkg.engineReport?'Includes the completed ten-table exparsed report. '+(separateReport?'This batch opens as a separate review.':''):'Ledger only. To include the calculated report, run Underwrite in exparsed and send again.')}<p class="subtitle">Sent ${E(new Date(pkg.sentAt).toLocaleString())} · ${plural(entries.length,'file')} · ${plural(rows,'valid row')}${unres?` · ${unres} unresolved`:''}</p><div class="actions">${badge(rows+' VALID ROWS','success')}${unres?badge(unres+' UNRESOLVED ROWS','warning'):''}${(inbox.length>1)?badge((inbox.length-1)+' MORE WAITING'):''}</div>${table(['File','Account','Period','exparsed rows','Import'],fileRows,'Files from exparsed')}${gaps?`<details${entries.some(e=>e.files.some(f=>f.status!=='verified'))?' open':''}><summary>Source gaps carried into the review</summary><ul class="small">${gaps}</ul></details>`:''}${preview.length?`<details><summary>First ${preview.length} transactions</summary>${table(['Date','Description','Amount','Account','Source'],preview,'Import preview')}</details>`:''}${info('Rows keep exparsed’s dates, signed amounts, accounts and page references. Every category starts as UNVERIFIED. Statement periods are added as reconciliation checks that still need your coverage attestation. Unverified files are imported with their gaps marked.')}${entries.some(e=>e.exists)?info('Files marked ALREADY IN REVIEW are skipped unless you start a new review.'):''}<div class="field-grid" style="margin-top:16px"><label class="check full"><input id="inbox-new" type="checkbox"${startNew?' checked':''}${separateReport?' disabled':''}>Start a new review for these statements</label><label class="full">New review name<input id="inbox-name" name="inbox-review-name" autocomplete="off" value="${E(suggested)}" maxlength="120"></label></div><label class="check" style="margin-top:18px"><input id="confirm-inbox" type="checkbox">I checked the files, accounts, periods and statuses above.</label>`,`${button('exparsed-discard','Discard…')}${button('close-modal','Keep for later')}${button('exparsed-commit',`Add ${plural(startNew?rowsAll:rows,'transaction')}`,'plus','primary')}`);
  // The count follows the target: a new review takes every file, the current one skips files it already has.
  $('#inbox-new').addEventListener('change',e=>{const b=$('#modal [data-action="exparsed-commit"]');if(b)b.lastChild.textContent=`Add ${plural(e.target.checked?rowsAll:rows,'transaction')}`;});
}
async function commitInbox(){
  if(inboxBusy)return;
  const btn=$('#modal [data-action="exparsed-commit"]'),label=btn?.innerHTML;
  inboxBusy=true;if(btn){btn.disabled=true;btn.setAttribute('aria-busy','true');btn.textContent='Adding…';}
  try{await commitInboxNow();}
  finally{inboxBusy=false;if(btn?.isConnected){btn.disabled=false;btn.removeAttribute('aria-busy');btn.innerHTML=label;}}
}
async function commitInboxNow(){
  if(!inboxState)throw Error('Nothing waiting from exparsed.');
  if(!$('#confirm-inbox').checked)throw Error('Confirm the files before you add transactions.');
  const add=$('#inbox-new').checked?inboxState.entries:inboxState.entries.filter(e=>!e.exists);
  if(!add.length&&!$('#inbox-new').checked)throw Error('These files already exist in this review. Tick “Start a new review” to import them again, or discard the package.');
  if($('#inbox-new').checked){const name=formValue('inbox-name').trim();if(!name)throw Error('Name the new review.');const nr=C.newReview(name);state.reviews.push(nr);state.selected=nr.id;}
  for(const input of document.querySelectorAll('[data-inbox-acct]')){const v=input.value.trim();if(!v)continue;const [ei,fi]=input.dataset.inboxAcct.split(':').map(Number);const e=inboxState.entries[ei];relabel(e,e.files[fi].name,C.maskAccount(v));}
  const r=review();
  for(const e of add){
    r.sources.push(e.source);r.transactions.push(...e.accepted);
    for(const p of e.periods)if(!r.periods.some(x=>x.account===p.account&&x.start===p.start&&x.end===p.end))r.periods.push(p);
  }
  const engineReport=inboxState.pkg.engineReport;
  if(engineReport){r.engineReport=engineReport;delete r.needsUnderwriting;}
  (r.importedPackages??=[]).push(inboxState.pkg.id);
  await persist(!!engineReport);
  // A failed outbox cleanup must not allow the same preview to commit twice.
  const packageId=inboxState.pkg.id;
  inboxState=null; closeModal();
  let cleanup='';
  try{await inboxDelete(packageId);}catch{cleanup=' Inbox cleanup failed. The saved package is excluded from future imports.';}
  const n=add.reduce((s,e)=>s+e.accepted.length,0);
  view=engineReport?'report':'ledger';limit=100;clearFilters();
  await checkInbox(false);render({focusHeading:true});
  toast(`${n} transactions from exparsed added to ${r.name}.${cleanup}`,cleanup?'error':'info');
}
function discardInbox(){if(!inboxState)return closeModal();const n=inboxState.entries.length;openModal('Discard these statements?',`<p>The ${plural(n,'file')} sent from exparsed will be removed from the waiting list. Nothing is added to the review.</p>${info('This cannot be undone here. To get them back, press Send to Desk in exparsed again while the files are still loaded.')}`,`${button('close-modal','Keep for later')}${button('exparsed-back','Back to preview')}${button('exparsed-discard-confirm','Discard statements','','danger')}`);}
async function discardInboxNow(){if(!inboxState)return closeModal();await inboxDelete(inboxState.pkg.id);inboxState=null;closeModal();await checkInbox(false);toast('Statements from exparsed discarded.');}
Object.assign(actions,{'exparsed-inbox':()=>checkInbox(true).then(()=>{if(!$('#modal').open&&inbox.length)return showInbox()}),'exparsed-commit':commitInbox,'exparsed-discard':discardInbox,'exparsed-discard-confirm':discardInboxNow,'exparsed-back':async()=>{try{inbox=await inboxList()}catch{inbox=[]}await showInbox();}});
$('#modal').addEventListener('close',()=>{if(inboxRenderOnClose){inboxRenderOnClose=false;render();}});
if('BroadcastChannel' in window){const ch=new BroadcastChannel('surge-workbench');ch.onmessage=e=>{if(e.data&&e.data.type==='handoff')checkInbox(true).catch(error=>toast(error.message,'error'));};}
init().catch(error=>{$('#app').innerHTML=`<main><h1>Local storage is unavailable</h1><p>${E(error.message)}</p><p>Enable browser storage, then reload this Site.</p></main>`});
