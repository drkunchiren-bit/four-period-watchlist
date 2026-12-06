// Chart navigation changes only the displayed window. Evidence uses the shared cutoff.
const chartFocus = new Map();

function reviewIdentity(p,r,e) {
    const fields=[sourceName(),p,r.bars[e.i].t,e.label,e.v,
        r.bars[e.zone.i].t,e.zone.lo,e.zone.hi,r.bars[e.seen].t];
    if (e.stroke) fields.push('stroke');
    return JSON.stringify(fields);
}

function reviewed(p,r,e) {
    const identity=reviewIdentity(p,r,e);
    return item().marks.some(mark=>{
        if (mark.p!==p || mark.t!==r.bars[e.i].t) return false;
        if (mark.reviewId) return mark.reviewId===identity && (!offset || mark.reviewedThrough<=r.tail.t);
        return !e.stroke && !offset && typeof mark.note==='string' &&
            mark.note.startsWith('人工核验 · '+sourceName()+' ·') &&
            mark.note.includes(e.label+'候选') && mark.note.includes(bandText(e.zone)) &&
            mark.note.includes('证据截至 '+r.bars[e.seen].t);
    });
}

function chartAnnotations(p,r) {
    const entries=r.zones.map((z,index)=>({
        id:'z'+index, type:'zone', start:z.i, finish:z.end, low:z.lo, high:z.hi,
        label:(r.manual?'人工分解':'候选')+'中枢 '+(index+1),
        color:'var(--mark-zone)',
        detail:pointText(r.bars,z.i)+' 至 '+pointText(r.bars,z.end)+' · '+bandText(z)+
            ' · 形成证据截至 '+pointText(r.bars,z.seen)+(z.departed?' · 已出现离开及首次回试':'')
    }));
    const manual=item().plan['zone'+p];
    if (Array.isArray(manual) && manual.length===2) {
        entries.push({id:'manual',type:'zone',start:0,finish:r.bars.length-1,low:manual[0],high:manual[1],
            label:'手动中枢',color:'var(--mark-manual)',detail:'手动价格范围 · ZG '+fmt(manual[1])+' · ZD '+fmt(manual[0])+' · 未指定起止时间'});
    }
    const segmentKeys=new Set(r.events.map(e=>e.i+':'+e.label));
    function addSignal(e,id) {
        const verified=reviewed(p,r,e);
        const status=e.broken ? (verified?'已核验 · 已越界':'已越界') : (verified?'已核验':'候选');
        entries.push({id,type:'signal',start:e.i,finish:e.i,event:e,
            label:(e.stroke?'笔级':'')+e.label+' · '+status,
            color:e.broken?'var(--mark-invalid)':e.side>0?'var(--mark-buy)':'var(--mark-sell)',
            detail:(verified?'已人工核验 · ':'')+signalText(r,e)});
    }
    r.events.forEach((e,index)=>addSignal(e,'s'+index));
    // Keep the historical panel readable. Retain the most recent point of
    // each observed type, plus the latest six stroke signals overall.
    const strokes=r.strokeEvents.filter(e=>!segmentKeys.has(e.i+':'+e.label));
    const latestByType=new Map(strokes.map(e=>[e.label,e]));
    const visibleStart=Math.max(0,r.bars.length-count);
    const shown=new Set([...strokes.slice(-6),...latestByType.values(),
        ...strokes.filter(e=>e.i>=visibleStart || chartFocus.get(p)==='b'+e.i+'-'+e.kind)]);
    for (const e of shown) addSignal({...e,stroke:true},'b'+e.i+'-'+e.kind);
    return entries;
}

function chartWindow(p,r,entries) {
    const selected=entries.find(entry=>entry.id===chartFocus.get(p));
    const length=r.bars.length;
    let base=Math.max(0,length-count),end=length;
    if (selected && selected.id!=='manual') {
        const width=Math.min(length,Math.max(count,selected.finish-selected.start+9));
        base=Math.max(0,Math.min(length-width,Math.floor((selected.start+selected.finish-width)/2)));
        end=base+width;
    }
    const visible=entries.filter(entry=>entry.start<end && entry.finish>=base);
    return {selected,base,end,visible};
}

function annotationMenu(p,r,entries,view,box) {
    const nav=document.createElement('nav');
    nav.className='annotationMenu';
    const select=document.createElement('select');
    select.setAttribute('aria-label',period[p]+'定位中枢和买卖点');
    const zones=entries.filter(x=>x.type==='zone').length;
    select.add(new Option('全部历史 · '+zones+' 个中枢标记 / '+(entries.length-zones)+' 个买卖点',''));
    for (const entry of [...entries].sort((a,b)=>b.finish-a.finish)) {
        const date=entry.id==='manual'?'':r.bars[entry.start].t+'　';
        const price=entry.event?fmt(entry.event.v):fmt(entry.low)+'–'+fmt(entry.high);
        select.add(new Option(date+entry.label+'　'+price,entry.id));
    }
    select.value=view.selected?.id||'';
    select.onchange=()=>{chartFocus.set(p,select.value);draw(p);};
    nav.append(select);
    const latest=document.createElement('button');
    latest.textContent='回到最新';
    latest.hidden=!view.selected;
    latest.onclick=()=>{chartFocus.delete(p);draw(p);};
    nav.append(latest);
    const info=document.createElement('div');
    info.className='annotationInfo';
    info.setAttribute('aria-live','polite');
    function explain(entry) {
        info.textContent=entry.label+'　'+entry.detail;
        if (entry.event) {
            const button=document.createElement('button');
            button.textContent='人工核验';
            button.onclick=()=>reviewEvent(p,r,entry.event);
            info.append(' ',button);
        }
    }
    if (view.selected) explain(view.selected);
    else if (!entries.length) info.textContent='已收盘走势暂未形成符合条件的中枢或买卖点。';
    else {
        const hidden=entries.length-view.visible.length;
        info.textContent=hidden?'点击历史标注查看对应 K 线和判定依据。':'点击图中标注查看日期、依据和失效条件。';
        const recentSignal=entries.filter(entry=>entry.event).sort((a,b)=>b.finish-a.finish)[0];
        const jumpTarget=recentSignal || (!view.visible.length && [...entries].sort((a,b)=>b.finish-a.finish)[0]);
        if (jumpTarget) {
            const jump=document.createElement('button');
            jump.textContent=recentSignal?'最近买卖点 · '+recentSignal.label:'定位最近中枢';
            jump.onclick=()=>{chartFocus.set(p,jumpTarget.id);draw(p);};
            nav.append(jump);
        }
    }
    const svg=box.querySelector('svg');
    svg.before(nav);
    svg.after(info);
    const outside=entries.filter(entry=>!view.visible.includes(entry));
    if (outside.length && view.selected) {
        const links=document.createElement('div');
        links.className='outsideMarks';
        const caption=document.createElement('small');
        caption.textContent='图外标记';
        links.append(caption);
        for (const entry of outside.sort((a,b)=>b.finish-a.finish)) {
            const jump=document.createElement('button');
            jump.style.color=entry.color;
            jump.textContent=entry.label+'　'+r.bars[entry.start].t;
            jump.title=entry.detail;
            jump.onclick=()=>{chartFocus.set(p,entry.id);draw(p);};
            links.append(jump);
        }
        info.after(links);
    }
    for (const node of svg.querySelectorAll('[data-annotation],[data-pointer]')) {
        const entry=entries.find(x=>x.id===(node.dataset.annotation||node.dataset.pointer));
        const activate=event=>{event.stopPropagation();explain(entry);};
        node.addEventListener('click',activate);
        node.addEventListener('keydown',event=>{
            if (event.key==='Enter'||event.key===' ') {event.preventDefault();activate(event);}
        });
    }
}

// Assign non-overlapping rows outside the candles, including coincident second/third points.
function annotationDrawing(view,X,Y) {
    const lanes={top:[],bottom:[]};
    let bands='',labels='';
    const sorted=[...view.visible].sort((a,b)=>a.start-b.start);
    for (const entry of sorted) {
        const zone=entry.type==='zone',buy=entry.event?.side>0,color=entry.color;
        const left=X(Math.max(view.base,entry.start)),right=X(Math.min(view.end-1,entry.finish));
        const anchor=zone?(left+right)/2:left;
        const target=Y(zone?entry.high:entry.event.v);
        const text=zone?entry.label+'   ZG '+fmt(entry.high)+'   ZD '+fmt(entry.low):
            entry.label+'   '+fmt(entry.event.v);
        const width=Math.min(510,20+[...text].reduce((n,c)=>n+(c.charCodeAt(0)>255?14:8),0));
        const x=Math.max(5,Math.min(530-width,anchor-width/2));
        const rows=buy?lanes.bottom:lanes.top;
        let row=rows.findIndex(end=>end+6<=x);
        if (row<0) row=rows.length;
        rows[row]=x+width;
        const y=buy?203+row*29:-19-row*29;
        const title='<title>'+esc(entry.detail)+'</title>';
        const attrs=' data-annotation="'+entry.id+'" tabindex="0" role="button" aria-label="'+esc(text)+'"';
        if (zone) {
            const bottom=Y(entry.low),start=Math.max(5,left-2),width=Math.max(4,right-left+4);
            bands+='<g class="zoneBand">'+
                '<rect x="'+start+'" y="'+target+'" width="'+width+'" height="'+Math.max(1,bottom-target)+'" fill="'+color+'" fill-opacity=".14" stroke="'+color+'" stroke-width="1.3"/>'+
                '<path d="M'+start+' '+target+'h'+width+' M'+start+' '+bottom+'h'+width+'" stroke="'+color+'" stroke-width="1.8"/></g>';
        }
        const tip=zone?target:target+(buy?3:-3);
        const stem=zone?tip:tip+(buy?10:-10);
        const arrow=zone?'<circle cx="'+anchor+'" cy="'+tip+'" r="3" fill="'+color+'"/>':
            '<path d="M'+anchor+' '+tip+' L'+(anchor-5)+' '+stem+' L'+(anchor+5)+' '+stem+'Z" fill="'+color+'"/>';
        labels+='<path d="M'+(x+width/2)+' '+(buy?y:y+23)+' L'+anchor+' '+stem+'" stroke="'+color+'" stroke-width="1.3" stroke-dasharray="4 3" fill="none" pointer-events="none"/>'+
            '<g data-pointer="'+entry.id+'" style="cursor:pointer">'+title+arrow+'</g>'+
            '<g class="chartLabel"'+attrs+'>'+title+'<rect x="'+x+'" y="'+y+'" width="'+width+'" height="23" rx="5" fill="var(--mark-paper)" stroke="'+color+'"/>'+
            '<text x="'+(x+width/2)+'" y="'+(y+16)+'" text-anchor="middle" font-size="13" font-weight="600" fill="'+color+'">'+esc(text)+'</text></g>';
    }
    return {bands,labels,top:lanes.top.length*29,bottom:lanes.bottom.length*29};
}

// Keep the latest candles at their normal scale. Historical marks use a second,
// explicitly dated price chart, so an old signal never appears on today's candle.
function visibleStrokeBand(r,base,end) {
    const points=r.pts.filter(point=>point.i<end);
    for (let j=points.length-1;j>=3;j--) {
        if (points[j].i<base) break;
        const four=points.slice(j-3,j+1);
        const high=Math.min(...four.filter(point=>point.s>0).map(point=>point.v));
        const low=Math.max(...four.filter(point=>point.s<0).map(point=>point.v));
        if (high>low) return {start:four[0].i,finish:four[3].i,high,low};
    }
    return null;
}

function strokeOverlay(r,view,X,Y) {
    const band=visibleStrokeBand(r,view.base,view.end);
    let background='',labels='';
    if (band && !view.visible.some(entry=>entry.type==='zone')) {
        const left=X(Math.max(view.base,band.start)),right=X(band.finish);
        const top=Y(band.high),height=Y(band.low)-top;
        background='<rect class="strokeBand" x="'+left+'" y="'+top+'" width="'+(right-left)+
            '" height="'+height+'" fill="var(--plot-stroke)" fill-opacity=".09" stroke="var(--plot-stroke)" stroke-width="1.6" stroke-dasharray="6 4"/>';
        labels+='<text x="9" y="14" fill="var(--mark-stroke)" font-size="14">三笔重叠参考　'+fmt(band.low)+' – '+fmt(band.high)+'</text>';
    }
    const occupied=[];
    for (const point of [...r.pts].reverse()) {
        if (point.i<view.base) break;
        if (point.i>=view.end || view.visible.some(e=>e.event && Math.abs(e.start-point.i)<2)) continue;
        const x=X(point.i),y=Y(point.v),top=point.s>0;
        const text=(top?'顶 ':'底 ')+fmt(point.v);
        const width=25+String(fmt(point.v)).length*8;
        const left=Math.max(5,Math.min(530-width,x-width/2));
        const labelY=top?Math.max(17,y-23):Math.min(181,y+5);
        if (occupied.some(b=>left<b.right+3 && left+width>b.left-3 && labelY<b.y+20 && labelY+20>b.y)) continue;
        occupied.push({left,right:left+width,y:labelY});
        labels+='<g class="pivotLabel" pointer-events="none"><circle cx="'+x+'" cy="'+y+'" r="3" fill="var(--mark-stroke)"/>'+
            '<rect x="'+left+'" y="'+labelY+'" width="'+width+'" height="18" rx="3" fill="var(--mark-paper)" fill-opacity=".93"/>'+
            '<text x="'+(left+width/2)+'" y="'+(labelY+13.5)+'" text-anchor="middle" fill="var(--mark-stroke)" font-size="13">'+text+'</text></g>';
        if (occupied.length===6) break;
    }
    return {background,labels};
}

function historicalChart(p,r,entries,view,box) {
    if (view.selected) return;
    const outside=entries.filter(entry=>!view.visible.includes(entry));
    if (!outside.length) return;
    const first=Math.min(...outside.map(e=>e.start));
    const last=Math.max(...outside.map(e=>e.finish));
    const margin=Math.max(5,Math.ceil((last-first)*0.04));
    const base=Math.max(0,first-margin),end=Math.min(r.bars.length,last+margin+1);
    const visible=entries.filter(e=>e.id!=='manual' && e.start<end && e.finish>=base);
    const bars=r.bars.slice(base,end);
    const zones=visible.filter(e=>e.type==='zone');
    const high=Math.max(...bars.map(b=>b.h),...zones.map(z=>z.high));
    const low=Math.min(...bars.map(b=>b.l),...zones.map(z=>z.low));
    const X=i=>10+(i-base+.5)*520/bars.length;
    const Y=v=>28+149*(high-v)/(high-low||1);
    const annotations=annotationDrawing({base,end,visible},X,Y);
    let plot=annotations.bands;
    for (let i=0;i<=3;i++) {
        const v=low+(high-low)*i/3;
        plot+='<path d="M5 '+Y(v)+'H530" stroke="var(--plot-grid)"/><text x="536" y="'+(Y(v)+4)+'" fill="var(--muted)" font-size="13">'+fmt(v)+'</text>';
    }
    // Bucket long histories by screen column while keeping the actual annotation anchor.
    const columns=Math.min(260,bars.length);
    for (let col=0;col<columns;col++) {
        const a=Math.floor(col*bars.length/columns),b=Math.floor((col+1)*bars.length/columns);
        const group=bars.slice(a,b),open=group[0].o,close=group.at(-1).c;
        const x=X(base+(a+b-1)/2),color=close>=open?'var(--plot-up)':'var(--plot-down)';
        const top=Y(Math.max(...group.map(bar=>bar.h))),bottom=Y(Math.min(...group.map(bar=>bar.l)));
        plot+='<path d="M'+x+' '+top+'V'+bottom+'" stroke="'+color+'"/>'+
            '<path d="M'+x+' '+Y(open)+'V'+(Y(close)+(open===close ? 0.5 : 0))+'" stroke="'+color+'" stroke-width="'+Math.max(1,335/columns)+'"/>';
    }
    const panel=document.createElement('div');
    panel.className='historyChart';
    const dateY=218+annotations.bottom;
    panel.innerHTML='<div class="historyHeading"><strong>历史中枢与买卖点</strong><small>点击标注放大对应时段</small></div>'+
        '<svg aria-label="历史结构标注" viewBox="0 '+(-annotations.top)+' 610 '+(dateY+12+annotations.top)+'">'+
        plot+annotations.labels+'<g fill="var(--secondary)" font-size="13"><text x="6" y="'+dateY+'">'+esc(bars[0].t)+
        '</text><text x="528" text-anchor="end" y="'+dateY+'">'+esc(bars.at(-1).t)+'</text></g></svg>';
    function focus(event) {
        const node=event.target.closest('[data-annotation],[data-pointer]');
        if (!node) return;
        chartFocus.set(p,node.dataset.annotation||node.dataset.pointer);
        draw(p);
        box.scrollIntoView({block:'start'});
    }
    panel.onclick=focus;
    panel.onkeydown=event=>{
        if (event.key==='Enter'||event.key===' ') {event.preventDefault();focus(event);}
    };
    box.querySelector('svg').after(panel);
}
