// The four chart intervals are observation windows. Structural levels need separate evidence.
const readings = [];
let anchorBars = [];
const sourceName = () => usingFutu() ? '富途前复权' : '手动导入';
const endpointKey = p => 'moves-' + (usingFutu()?'futu':'local') + '-' + p;
const endpoints = p => item().plan[endpointKey(p)] || [];
const bandText = z => 'ZD ' + fmt(z.lo) + ' · ZG ' + fmt(z.hi);
const position = (v,z) => v>z.hi?'上方':v<z.lo?'下方':v===z.hi||v===z.lo?'边界':'内部';
const pointText = (bars,i) => bars[i]?.t || '待核';

function prepareSeries() {
    const raw = usingFutu()
        ? [[],[],[],(quotes[code]?.rows || []).map(([t,o,h,l,c,v])=>({t,o,h,l,c,v}))]
        : item().bars.slice();
    anchorBars = [...raw].reverse().find(a=>a.length) || [];
    offset = Math.min(offset,Math.max(0,anchorBars.length-1));
    const cutoff = anchorBars[anchorBars.length-1-offset]?.t || '';
    series = raw.map((rows,p) => {
        if (!offset) return rows;
        return rows.filter(b => {
            if (p===0 && rows!==anchorBars) {
                const date=new Date(b.t.slice(0,10));
                date.setUTCDate(date.getUTCDate()+5-(date.getUTCDay()||7));
                return date.toISOString().slice(0,10)+' 15:00'<=cutoff;
            }
            return (p<2 && rows!==anchorBars ? b.t+' 15:00' : b.t)<=cutoff;
        });
    });
    if (!gold()) {
        for (let p=2;p>=0;p--) {
            if (!raw[p].length) series[p]=agg(series[p+1],p);
        }
    }
    for (let p=0;p<4;p++) {
        const bars=series[p],tail=bars.at(-1);
        const lower=series.slice(p+1).find(a=>a.length)?.at(-1)?.t || '';
        let forming=false;
        if (tail && !raw[p].length) {
            const time=lower.slice(11);
            if (p===2) forming=!['10:30','11:30','14:00','15:00'].includes(time);
            if (p===1) forming=!!time && time<'15:00';
            if (p===0) forming=new Date(tail.t).getUTCDay()!==5;
        }
        readings[p]={forming};
    }
    if (!raw[0].length && readings[1].forming) readings[0].forming=true;
    for (let p=0;p<4;p++) {
        const bars=series[p],forming=readings[p].forming;
        const closed=Math.max(0,bars.length-Number(forming));
        const evidence=endpoints(p).filter(e=>!offset || e.observed<=bars[closed-1]?.t);
        const result=Chan.analyze(bars,evidence,closed,$('penRule').value);
        readings[p]={...result,forming,tail:bars[closed-1],bars};
    }
    $('range').textContent=(offset?'回看至 ':'行情截至 ')+cutoff+' · 每图 '+count+' 根';
}

function swingFacts(r) {
    const highs=r.stable.filter(p=>p.s>0).slice(-2);
    const lows=r.stable.filter(p=>p.s<0).slice(-2);
    if (highs.length<2 || lows.length<2) return '可比较的高低点不足';
    const high=highs[1].v-highs[0].v,low=lows[1].v-lows[0].v;
    const direction=high>0&&low>0?'高低点抬升':high<0&&low<0?'高低点下移':
        high<0&&low>0?'高低点收敛':high>0&&low<0?'高低点外扩':'高点或低点持平';
    return '稳定笔'+direction+'（高 '+highs.map(p=>fmt(p.v)).join(' → ')+'，低 '+lows.map(p=>fmt(p.v)).join(' → ')+'）';
}

function describe(r) {
    if (!r.tail) return '缺少已收盘数据';
    if (r.invalid) return '人工端点与当前数据不符，请复核日期、价格及复权';
    const zone=r.zones.at(-1),prior=r.zones.at(-2),point=r.pts.at(-1);
    if (!zone) return swingFacts(r)+' · 中枢证据不足';
    let trend='单区间，盘整待核';
    if (prior) trend=zone.low>prior.high?'区间上移，上涨待核':
        zone.high<prior.low?'区间下移，下跌待核':'波动范围重叠，复核扩张';
    return (zone.departed?'历史区间已离开，':'')+trend+' · 收盘位于'+(r.manual?'人工分解区间':'候选区间')+position(r.tail.c,zone);
}

function recentRange(r) {
    const settled=r.pts.slice(0,-1);
    const high=settled.filter(x=>x.s>0).at(-1);
    const low=settled.filter(x=>x.s<0).at(-1);
    if (!high || !low || high.v<=low.v) return null;
    return {hi:high.v,lo:low.v};
}

function nextCheck(r) {
    const z=r.zones.at(-1);
    if (!z) {
        const range=recentRange(r);
        if (!range || !r.tail) return '补足至少三个连续、已完成的同级子走势，并核对共同重叠。';
        return '收盘 '+fmt(r.tail.c)+' 在最近笔高低范围'+position(r.tail.c,range)+
            '。上破 '+fmt(range.hi)+' 后观察回试，下破 '+fmt(range.lo)+' 后复核反抽。两价仅作笔端点参照。';
    }
    if (z.departed) return '该区间已有首次回试记录。核对后续新中枢、回到原区间或扩张，后续回调须另行分解。';
    if (r.tail.c>z.hi) return '核实向上离开及首次回试。回试低点跌破 '+fmt(z.hi)+'，则该次回试不满足三买条件。';
    if (r.tail.c<z.lo) return '核实向下离开及首次反抽。反抽高点升破 '+fmt(z.lo)+'，则该次反抽不满足三卖条件。';
    return '观察是否离开 '+fmt(z.lo)+'–'+fmt(z.hi)+'。区间内继续核对延伸或扩张。';
}

function signalText(r,e) {
    return (e.superseded?'历史':'末端')+(e.stroke?'笔级':'')+e.label+'候选 · 极值 '+pointText(r.bars,e.i)+' / '+fmt(e.v)+
        ' · 证据截至 '+pointText(r.bars,e.seen)+' · '+bandText(e.zone)+'。'+e.reason+
        '。'+(e.broken?'后续于 '+e.broken+' 越过结构参考位 ':'后续复核'+(e.side>0?'跌破 ':'升破 '))+fmt(e.boundary);
}

// Locate the actual extrema inside each parent candle, then replay only through
// the second extremum. Matching prices/times alone cannot certify a structural level.
function insideLeg(p,points=readings[p].path.slice(-2)) {
    const upper=readings[p],lower=readings[p+1];
    if (!lower || points.length<2 || !lower.tail) return '';
    if (gold() && p===2) return '夜盘时段需人工对齐小时与分钟端点。';
    const name=period[p+1].split(' · ')[0];
    function bucket(t){
        const d=t.slice(0,10);
        if(p===1) return d;
        if(p===2){
            const m=+t.slice(11,13)*60+Number(t.slice(14,16));
            return d+'-'+(m<=630?0:m<=690?1:m<=840?2:3);
        }
        const date=new Date(d);
        date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
        return date.toISOString().slice(0,10);
    }
    const matched=points.map(q=>{
        const key=bucket(upper.bars[q.i].t),field=q.s>0?'h':'l';
        const group=lower.bars.filter(b=>bucket(b.t)===key);
        const extreme=group.reduce((best,b)=>!best || q.s*(b[field]-best[field])>=0?b:best,null);
        return extreme && extreme[field]===q.v ? lower.bars.indexOf(extreme) : -1;
    });
    const [a,b]=matched,label=points.map(q=>fmt(q.v)).join(' → ')+' · '+name;
    if(a<0 || b<=a || b>=lower.closed) return label+'极值未对齐或尚未收线，待核。';
    const prefix=lower.bars.slice(0,b+1);
    const replay=Chan.analyze(prefix,[],prefix.length,upper.mode);
    const turns=replay.stable.filter(q=>q.i>=a);
    const legs=replay.ends.filter(q=>q.i>=a);
    return label+'极值对应 '+lower.bars[a].t+' 至 '+lower.bars[b].t+
        '。截至后一个极值重算，区间内有 '+turns.length+' 个稳定笔端点、'+legs.length+
        ' 个自动线段端点。仍须核查数据缺口、子走势级别及完成性。';
}

function jointReview() {
    const [week,day,hour,minute]=readings;
    const event=minute.events.at(-1);
    const current=event && !event.broken && event.i===minute.basis.at(-1)?.i;
    const zone=hour.zones.at(-1);
    const lines=readings.map((r,p)=>{
        const z=r.zones.at(-1);
        const end=r.basis.at(-1);
        return period[p]+'　'+describe(r)+(z?' · '+bandText(z):'')+
            (end?' · 分解至 '+pointText(r.bars,end.i):'');
    });
    let warning='15 分钟尚无末端买卖点候选。先核对 60 分钟位置。';
    if (current) {
        warning='15 分钟出现'+event.label+'候选，先核实内部走势。';
        if (zone && hour.tail) {
            const crossed=event.side<0 ? hour.tail.c<zone.lo : hour.tail.c>zone.hi;
            warning+=crossed?'60 分钟收盘已越过相应边界，复核回抽及原延续条件。':'60 分钟尚待同向越界及回抽证据。';
        }
    }
    const recent=minute.pts.at(-1),hourRange=recentRange(hour);
    if (recent && hourRange && minute.tail) {
        const price=minute.tail.c;
        if (price<hourRange.lo || price>hourRange.hi) {
            const below=price<hourRange.lo;
            warning+=' 15 分钟收盘已'+(below?'低于':'高于')+'小时笔参照位 '+
                fmt(below?hourRange.lo:hourRange.hi)+'，核对小时收盘、反向回抽及日线位置。';
        }
    }
    if (day.tail && hour.tail && day.zones.length) {
        const daily=day.zones.at(-1);
        warning+=' 60 分钟收盘位于日线最近区间'+position(hour.tail.c,daily)+'。';
    }
    if (week.tail && hour.tail && minute.tail && minute.pts.length) {
        const pivot=minute.pts.at(-1);
        warning+=' 15 分钟最近候选'+(pivot.s>0?'高':'低')+'点 '+fmt(pivot.v)+'（'+pointText(minute.bars,pivot.i)+'），末笔可变。';
    }
    if (week.zones.length<2) warning+=' 周线缺少两个可比较的区间，方向待核。';
    if (!usingFutu()) warning+=' 手动数据需核对各图截止时间、复权及已收盘状态。';
    const result=$('joint');
    result.replaceChildren();
    const heading=document.createElement('h3');
    heading.textContent='缠论联读 · '+sourceName();
    result.append(heading);
    for (const text of [...lines,warning,'日线复查　'+nextCheck(day),'60 分钟复查　'+nextCheck(hour)]) {
        const row=document.createElement('div');
        row.textContent=text;
        result.append(row);
    }
    const saveRecord=document.createElement('button');
    saveRecord.textContent='保存本次联读到复盘';
    saveRecord.disabled=!minute.tail;
    saveRecord.onclick=()=>{
        const detail=readings.map((r,p)=>period[p]+' '+(r.tail?.t||'缺数据')+' '+(r.manual?'人工分解':'自动候选'));
        item().marks.push({p:3,t:minute.tail.t,at:new Date().toLocaleString(),
            note:[sourceName(),...detail,...lines,warning,nextCheck(day),nextCheck(hour),event?signalText(minute,event):''].join('。')});
        save();marks();saveRecord.textContent='已保存到复盘';saveRecord.disabled=true;
    };
    result.append(saveRecord);
}

function evidencePanel(p,box) {
    const r=readings[p],z=r.zones.at(-1),panel=document.createElement('div');
    panel.className='evidence';
    function add(text,container=panel,tag='div') {
        const node=document.createElement(tag);
        node.textContent=text;
        container.append(node);
        return node;
    }
    add(describe(r),panel,'strong');
    const moving=r.path.at(-1);
    if(moving) add((r.mode==='strict'?'严格旧笔':'后期新笔')+' · 未完成走势暂'+(moving.s>0?'高 ':'低 ')+fmt(moving.v)+' · '+pointText(r.bars,moving.i)+'，仅供跟踪。');
    if(r.strokeBands.length){
        const history=document.createElement('details');
        add('历史三笔重叠 · '+r.strokeBands.length+' 个滑动窗口，逐项核对级别',history,'summary');
        for(const b of [...r.strokeBands].reverse()) add(pointText(r.bars,b.start)+' 至 '+pointText(r.bars,b.finish)+' · '+fmt(b.lo)+'–'+fmt(b.hi)+' · 最近收盘在区间'+position(r.tail.c,b)+' · 证据截至 '+pointText(r.bars,b.seen),history);
        panel.append(history);
    }
    if (z) add('近期候选笔　'+swingFacts(r));
    if(r.priorRuns.length) add('历史划笔有 '+r.priorRuns.length+' 处分界，保留早期笔与重叠记录。自动线段及信号只计算最近连续部分。');
    if (r.resets && !r.manual) add('较早分段存在断点，仅采用最近连续分解。');
    const lastPoint=r.basis.at(-1);
    if (lastPoint) add('分解至 '+pointText(r.bars,lastPoint.i)+'，之后的走势仍待核实。');
    if (r.manual) add('当前按人工端点分解。请核对各子走势的级别和完成性。');
    if (r.forming) add('最后一根可能仍在形成，结构计算截至 '+(r.tail?.t||'上一完整周期待补')+'。');
    add(z?bandText(z)+' · '+pointText(r.bars,z.i)+' 至 '+pointText(r.bars,z.end)+' · '+(r.manual?'人工子走势重叠':'自动线段重叠候选'):'等待有效重叠区');
    add(nextCheck(r));
    const recent=r.events.at(-1);
    add(recent?'最近线段记录　'+signalText(r,recent):'暂无线段级买卖点候选。');
    const stroke=r.strokeEvents.at(-1);
    if (stroke) add('最近笔级记录　'+signalText(r,{...stroke,stroke:true}));
    const details=document.createElement('details');
    add('查看分解、力度与历史候选',details,'summary');
    add(r.closed+' 根参与计算 → 包含处理后 '+r.merged+' 根 → '+r.count+' 个分型 → '+
        Math.max(0,r.pts.length-1)+' 笔候选 → '+Math.max(0,r.ends.length-1)+' 段候选',details);
    add(r.pending+'。'+(r.ambiguous?'样本左端包含方向不明，已从后续方向开始。':''),details);
    const nested=insideLeg(p);
    if (nested) add(nested,panel);
    if(readings[p+1] && r.stable.length>1){
        add('最近稳定笔的下级极值对照',details,'strong');
        for(let j=r.stable.length-1;j>=Math.max(1,r.stable.length-5);j--)
            add(insideLeg(p,r.stable.slice(j-1,j+1)),details);
    }
    const end=r.ends.at(-1);
    if (end) add('自动分段最后端点 '+pointText(r.bars,end.i)+'，'+(end.gap?'有缺口，已检查反向分型':'无缺口')+'。此后分段待核。',details);
    if (z) {
        add('前三段端点　'+r.basis.slice(z.start,z.start+4).map(x=>pointText(r.bars,x.i)+' / '+fmt(x.v)).join(' → '),details);
        add('重叠形成证据截至 '+pointText(r.bars,z.seen)+'。后续触及区间 '+z.extensions+' 段。',details);
    }
    if (!r.comparisons.length) add('缺少可比较的进入段和离开段。',details);
    for (const compare of [...r.comparisons].reverse()) {
        add(compare.text+' · '+compare.reason+'。进入 '+pointText(r.bars,compare.from)+' 至 '+pointText(r.bars,compare.arrival)+
            '，离开 '+pointText(r.bars,compare.exit)+' 至 '+pointText(r.bars,compare.to),details);
    }
    for (const e of [...r.events].reverse()) {
        add(signalText(r,e),details);
        const record=add('核验并记录'+e.label,details,'button');
        record.onclick=()=>reviewEvent(p,r,e);
    }
    panel.append(details);
    const editor=document.createElement('details');
    add('人工核验次级别走势',editor,'summary');
    add('按时间依次标出同一级别、连续且已完成的子走势起止端点。加入首点后，本图改用人工分解。撤回全部端点可恢复自动候选。',editor);
    const mode=document.createElement('select');
    mode.id='mode'+p;
    for (const [value,label] of [['note','点击图表记笔记'],['high','选取已核实高点'],['low','选取已核实低点']]) {
        mode.add(new Option(label,value));
    }
    editor.append(mode);
    const saved=endpoints(p);
    for (const point of saved) add(point.t+' '+(point.s>0?'高':'低')+' '+point.v+' · 核实至 '+point.observed,editor);
    if (saved.length) {
        const undo=add('撤回最后一个端点',editor,'button');
        undo.onclick=()=>{saved.pop();save();charts();$('mode'+p).parentElement.open=true;};
    }
    panel.append(editor);
    box.append(panel);
}

function selectEndpoint(p,bar) {
    const mode=$('mode'+p).value;
    if (mode==='note') return false;
    const r=readings[p],saved=endpoints(p),previous=saved.at(-1);
    const side=mode==='high'?1:-1,value=side>0?bar.h:bar.l;
    if (!r.tail || bar.t>r.tail.t || (previous && (bar.t<=previous.t || side===previous.s || side*(value-previous.v)<=0))) {
        alert('请选择已收盘且时间递增的交替高低点，并核对价格方向。');
        return true;
    }
    const observed=prompt('填入能核实该端点的本图 K 线日期或时间。默认使用当前截止时间。',r.tail.t);
    if (!observed) return true;
    if (observed<bar.t || observed>r.tail.t || (previous && observed<previous.observed) || !r.bars.some(b=>b.t===observed)) {
        alert('核实时间须对应本图已收盘 K 线，且不早于端点及上次核实时间。');
        return true;
    }
    saved.push({t:bar.t,v:value,s:side,observed});
    item().plan[endpointKey(p)]=saved;
    save();charts();
    $('mode'+p).parentElement.open=true;
    $('mode'+p).value=side>0?'low':'high';
    return true;
}

function reviewEvent(p,r,e) {
    const dialog=document.createElement('dialog');
    const specific=[
        '',
        '已核实两个同级趋势中枢、末端新极值及可比同向走势的背驰',
        '已核实对应一类点、之后的反向走势及第一次回抽结束，已检查弱势或二三类重合',
        '已核实离开和第一次回试属于相应次级别，边界及相等情形已复核'
    ][e.kind];
    dialog.innerHTML='<form method="dialog"><h3>人工核验 · '+esc(period[p])+' · '+(e.stroke?'笔级':'')+e.label+'</h3>'+
        '<p>'+esc(signalText(r,e))+'</p>'+
        ['已按原图复核分型、笔、特征序列分界及子走势完成性',specific,
         '已检查上级背景、下级内部结构和失效条件'].map(t=>'<p><label class="check"><input type="checkbox" required> '+t+'</label></p>').join('')+
        '<label>实际结构级别与证据<textarea required name="evidence" placeholder="写明所属中枢、分解依据和失效条件"></textarea></label>'+
        '<p><button value="cancel" formnovalidate>取消</button> <button value="save" class="primary">保存人工核验</button></p></form>';
    document.body.append(dialog);
    dialog.onclose=()=>{
        const evidence=dialog.querySelector('textarea').value.trim();
        if (dialog.returnValue==='save' && evidence) {
            item().marks.push({p,t:r.bars[e.i].t,at:new Date().toLocaleString(),
                reviewId:reviewIdentity(p,r,e),reviewedThrough:r.tail.t,
                note:'人工核验 · '+(r.mode==='strict'?'严格旧笔':'后期新笔')+' · '+sourceName()+' · 复核行情截至 '+r.tail.t+' · '+signalText(r,e)+' · '+evidence});
            save();marks();draw(p);
        }
        dialog.remove();
    };
    dialog.showModal();
}
