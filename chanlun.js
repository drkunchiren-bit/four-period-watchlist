// Chanlun 62/65/67/71/81. Preserve both the extremum and the later evidence bar.
const Chan = (() => {
  const last = a => a[a.length - 1];
  const overlapsByContainment = (a,b) =>
    (a.h >= b.h && a.l <= b.l) || (b.h >= a.h && b.l <= a.l);

  function standardize(input, initialDirection = 0) {
    const bars = [];
    let direction = initialDirection;
    for (const raw of input) {
      const previous = last(bars);
      if (!previous || !overlapsByContainment(previous, raw)) {
        if (previous) direction = raw.h > previous.h ? 1 : -1;
        bars.push({...raw});
        continue;
      }
      // At the left edge direction is unknowable. Restart at the latest nested bar.
      if (!direction) {
        bars[bars.length-1] = {...raw, ambiguous:true};
        continue;
      }
      for (const field of ['h','l']) {
        if (direction * (raw[field] - previous[field]) >= 0) {
          previous[field] = raw[field];
          previous[field+'Index'] = raw[field+'Index'];
        }
      }
      previous.seen = Math.max(previous.seen,raw.seen);
    }
    return bars;
  }

  function fractal(a,b,c) {
    if (b.h > Math.max(a.h,c.h) && b.l > Math.max(a.l,c.l)) return 1;
    if (b.l < Math.min(a.l,c.l) && b.h < Math.min(a.h,c.h)) return -1;
    return 0;
  }

  function strokes(bars,mode='strict') {
    if (!['new','strict'].includes(mode)) throw Error('未知划笔规则');
    const points = [];
    function valid(a,b){
      if(b.j-a.j<(mode==='strict'?4:3) || b.i-a.i<4 || b.s*(b.v-a.v)<=0) return false;
      const high=Math.max(a.v,b.v),low=Math.min(a.v,b.v);
      return !bars.slice(a.j,b.j+1).some(k=>k.h>high || k.l<low);
    }
    const candidates=[],priorRuns=[];
    let count = 0;
    for (let j=1;j<bars.length-1;j++) {
      const b=bars[j], side=fractal(bars[j-1],b,bars[j+1]);
      if (!side) continue;
      count++;
      const field=side>0?'h':'l';
      const point={i:b[field+'Index'],v:b[field],s:side,j,seen:bars[j+1].seen};
      candidates.push(point);
      const previous=last(points);
      if (!previous) points.push(point);
      else if (previous.s===side) {
        if (side*(point.v-previous.v)<=0) continue;
        const origin=points.at(-2);
        if(origin){
          // Extending a movable endpoint may expose an intervening breach of its origin.
          // Re-anchor only on a valid, more extreme fractal, with evidence available now.
          const breach=bars.slice(origin.j,j+1).some(k=>side>0?k.l<origin.v:k.h>origin.v);
          if(breach){
            const better=candidates.filter(q=>q.j>origin.j && q.s===origin.s)
              .sort((a,b)=>origin.s*(b.v-a.v))[0];
            if(!better || origin.s*(better.v-origin.v)<=0) continue;
            // Never bridge an invalid leg. Archive the earlier run and restart locally.
            if(points.length>2 && !valid(points.at(-3),better)){
              priorRuns.push(points.slice(0,-2));
              points.length=0;
            } else points.length-=2;
            const anchor={...better,seen:point.seen};
            points.push(anchor);
            if(valid(anchor,point)) points.push(point);
            continue;
          }
        }
        points[points.length-1]=point;
      } else if (valid(previous,point)) {
        points.push(point);
      }
    }
    return {points,count,priorRuns};
  }

  function interval(a,b) {
    return {lo:Math.min(a.v,b.v),hi:Math.max(a.v,b.v)};
  }
  function common(points,start) {
    const legs=[0,1,2].map(n=>interval(points[start+n],points[start+n+1]));
    return {lo:Math.max(...legs.map(x=>x.lo)),hi:Math.min(...legs.map(x=>x.hi))};
  }

  // Opposite strokes form a feature sequence. Never merge across a proposed turn.
  function features(points,start) {
    const direction=-points[start].s, elements=[];
    for (let k=start+1;k+1<points.length;k+=2) {
      const a=points[k],b=points[k+1];
      elements.push({h:Math.max(a.v,b.v),l:Math.min(a.v,b.v),
        hIndex:a.v>b.v?k:k+1,lIndex:a.v<b.v?k:k+1,seen:b.seen});
    }
    const sequence=standardize(elements,direction), turns=[];
    for (let k=1;k+1<sequence.length;k++) {
      const a=sequence[k-1],b=sequence[k],c=sequence[k+1];
      if (fractal(a,b,c)!==direction) continue;
      const index=direction>0?b.hIndex:b.lIndex;
      const gap=direction>0?a.h<b.l:a.l>b.h;
      turns.push({index,gap,seen:c.seen});
    }
    return turns;
  }

  function segmentRun(points) {
    const ends=[];
    let start=0, pending='';
    while (start+3<points.length) {
      const band=common(points,start);
      if (band.lo>=band.hi) {
        if (ends.length) {pending='起始三笔缺少有效重叠，复核分界';break;}
        start++;
        continue;
      }
      let found;
      const direction=-points[start].s;
      for (const turn of features(points,start)) {
        const k=turn.index, end=points[k];
        if (k-start<3 || direction*(end.v-points[start].v)<=0) continue;
        if (points.slice(start,k).some(p=>direction*(p.v-end.v)>0)) continue;
        if (points.slice(start+1,k).some(p=>direction*(p.v-points[start].v)<0)) break;
        let seen=turn.seen;
        if (turn.gap) {
          const reverse=features(points,k).find(t=>t.index>=k+3);
          if (!reverse) {pending='特征序列有缺口，待反向序列分型';break;}
          seen=Math.max(seen,reverse.seen);
          if (points.slice(k+1,reverse.index+1).some(p=>direction*(p.v-end.v)>0)) continue;
        }
        found={...end,index:k,seen:Math.max(seen,last(ends)?.seen||0),gap:turn.gap};
        break;
      }
      if (!found) break;
      if (!ends.length) ends.push({...points[start],index:start});
      ends.push(found);
      start=found.index;
    }
    return {ends,pending:pending||'末段等待特征序列完成'};
  }

  // An origin breached before a valid turn leaves a gap in the decomposition.
  // Restart at the opposite extreme, without linking the two runs across the gap.
  function segments(points) {
    let remaining=points, resets=0;
    while (remaining.length>=4) {
      const run=segmentRun(remaining);
      const origin=last(run.ends);
      const start=origin?.index ?? 0;
      const first=remaining[start];
      let extreme=start, breach=-1;
      for (let i=start+1;i<remaining.length;i++) {
        const value=remaining[i].v;
        if (first.s*(value-first.v)>0) {breach=i;break;}
        if (first.s*(value-remaining[extreme].v)<0) extreme=i;
      }
      if (breach<0 || extreme===start || remaining.length-extreme<4) return {...run,resets};
      remaining=remaining.slice(extreme);
      resets++;
    }
    return {ends:[],pending:'可用笔不足，等待分段',resets};
  }

  function momentum(bars) {
    let fast=bars[0]?.c, slow=fast, dea=0;
    return bars.map(({c})=>{
      fast+=(c-fast)*2/13;
      slow+=(c-slow)*2/27;
      const dif=fast-slow;
      dea+=(dif-dea)/5;
      return [dif,dea,2*(dif-dea)];
    });
  }

  function strength(mac,from,to,side) {
    let area=0,peak=-Infinity;
    for (let i=from.i+1;i<=to.i;i++) {
      area+=Math.max(0,side*mac[i][2]);
      peak=Math.max(peak,side*mac[i][0]);
    }
    return {area,peak};
  }

  // 18/20/33/53. Freeze the original three-leg overlap during extension.
  function structures(points,mac,bars) {
    const zones=[],events=[],comparisons=[];
    function event(kind,index,zone,boundary,reason,seen) {
      const point=points[index];
      const side=-point.s;
      const broken=bars.slice(point.i+1).find(b=>side>0?b.l<boundary:b.h>boundary);
      events.push({kind,index,zone,side,boundary,reason,seen:Math.max(point.seen,seen||0),
        i:point.i,v:point.v,broken:broken?.t,label:['','一','二','三'][kind]+(side>0?'买':'卖')});
    }
    let start=0;
    while (start+3<points.length) {
      const band=common(points,start);
      if (band.lo>=band.hi) {start++;continue;}
      const initial=points.slice(start,start+4);
      const zone={...band,start,i:points[start].i,end:points[start+3].i,
        seen:Math.max(...initial.map(p=>p.seen)),low:Math.min(...initial.map(p=>p.v)),
        high:Math.max(...initial.map(p=>p.v)),extensions:0};
      const prior=last(zones);
      zones.push(zone);
      let next=points.length;
      for (let j=start+4;j<points.length;j++) {
        const a=points[j-1],b=points[j],dir=b.s;
        const outside=dir>0?b.v>zone.hi:b.v<zone.lo;
        const fromInside=dir>0?a.v<=zone.hi:a.v>=zone.lo;
        if (outside && fromInside) {
          const boundary=dir>0?zone.hi:zone.lo;
          const retrace=points[j+1];
          const holds=retrace && dir*(retrace.v-boundary)>=0;
          zone.leave={dir,j,boundary,holds:!!holds,retested:!!retrace};
          if (start>0 && points[start].s===dir) {
            const entering=points[start-1],arrival=points[start];
            const newExtreme=dir>0?b.v>zone.high:b.v<zone.low;
            const trend=prior && prior.leave?.dir===dir &&
              (dir>0?zone.low>prior.high:zone.high<prior.low);
            const before=strength(mac,entering,arrival,dir),after=strength(mac,a,b,dir);
            const weak=before.area>0 && after.area<before.area && after.peak<before.peak;
            const reason='同向柱面积 '+before.area.toFixed(3)+' → '+after.area.toFixed(3)+
              '，DIF 极值 '+(dir*before.peak).toFixed(3)+' → '+(dir*after.peak).toFixed(3);
            comparisons.push({from:entering.i,arrival:arrival.i,exit:a.i,to:b.i,reason,
              text:!newExtreme?'未创新极值':!weak?'力度衰减证据不足':trend?'趋势背驰待核':'盘整背驰待核'});
            if (trend && weak && newExtreme) {
              event(1,j,zone,b.v,reason+'。复核趋势末端及两段级别');
              const second=points[j+2];
              if (second) {
                const weakSecond=dir*(second.v-b.v)>0;
                event(2,j+2,zone,second.v,'须先核实一类点及首次反向走势、回抽完成。'+
                  (weakSecond?'已越过一类极值，按弱势分支复核新平台':'回抽守住一类极值'),b.seen);
              }
            }
          }
          if (holds) {
            event(3,j+1,zone,boundary,'离开后首次回试'+(retrace.v===boundary?'触边，复核边界与级别':'守住边界')+'，核实离开和回试均已完成',b.seen);
            zone.end=retrace.i;
            zone.departed=true;
            next=j;
            break;
          }
        }
        if (Math.min(a.v,b.v)<=zone.hi && Math.max(a.v,b.v)>=zone.lo) {
          zone.end=b.i;
          zone.extensions++;
          if (!outside || (zone.leave && zone.leave.j<j)) {
            zone.low=Math.min(zone.low,a.v,b.v);
            zone.high=Math.max(zone.high,a.v,b.v);
          }
        }
      }
      start=next;
    }
    events.sort((a,b)=>a.seen-b.seen||a.i-b.i);
    return {zones,events,comparisons};
  }

  // Display only. Keep the last fractal movable and never feed live extrema into signals.
  function displayPath(points,bars) {
    if (!points.length) return [];
    const path=points.slice(0,-1), pivot={...last(points),moving:true};
    let reverse;
    for(let i=pivot.i+1;i<bars.length;i++){
      const same=pivot.s>0?bars[i].h:bars[i].l;
      const other=pivot.s>0?bars[i].l:bars[i].h;
      if(pivot.s*(same-pivot.v)>0){
        Object.assign(pivot,{i,v:same,live:true,seen:undefined,j:undefined});
        reverse=undefined;
      } else if(pivot.s*(other-pivot.v)<0 && (!reverse || pivot.s*(other-reverse.v)<0)){
        reverse={i,v:other,s:-pivot.s,moving:true,live:true};
      }
    }
    path.push(pivot);
    // Only show a counter-move after the most recent extreme, never infer intrabar order.
    if(reverse && !pivot.live) path.push(reverse);
    return path;
  }

  // Retain every rolling intersection, including overlapping histories. No promotion to zones.
  function strokeBands(stable){
    const bands=[];
    for(let j=0;j+3<stable.length;j++){
      const {lo,hi}=common(stable,j);
      if(hi>lo) bands.push({lo,hi,start:stable[j].i,finish:stable[j+3].i,
        seen:stable[j+3].seen});
    }
    return bands;
  }

  function stablePoints(run){
    return run.slice(0,-1).map((p,i)=>({...p,seen:Math.max(p.seen,run[i+1].seen)}));
  }

  function analyze(bars,manual=[],closed=bars.length,mode="strict") {
    const mac=momentum(bars),complete=bars.slice(0,closed);
    const merged=standardize(complete.map((b,i)=>({h:b.h,l:b.l,hIndex:i,lIndex:i,seen:i})));
    const {points:pts,count,priorRuns}=strokes(merged,mode);
    // Reserve the moving stroke endpoint. A following opposite pivot supplies evidence.
    const stable=stablePoints(pts);
    const {ends,pending,resets}=segments(stable);
    const indexes=new Map(complete.map((b,i)=>[b.t,i]));
    const supplied=manual.filter(m=>m.t<=last(complete)?.t);
    const selected=supplied.map(m=>({...m,i:indexes.get(m.t),seen:indexes.get(m.observed)}));
    const invalid=selected.some((m,j)=>m.i==null || m.seen==null || m.seen<m.i ||
      complete[m.i][m.s>0?'h':'l']!==m.v || (j && (m.i<=selected[j-1].i ||
      m.s===selected[j-1].s || m.s*(m.v-selected[j-1].v)<=0 || m.seen<selected[j-1].seen)));
    const basis=manual.length?(invalid?[]:selected):ends;
    const result=structures(basis,mac,complete);
    // A stroke is an approximation of a lower-level move. Keep its signals
    // separate from the segment/manual analysis and from trend conclusions.
    const strokeEvents = manual.length ? [] : structures(stable,mac,complete).events;
    for (const [events,points] of [[result.events,basis],[strokeEvents,stable]]) {
      for (const event of events) {
        event.boundaryTime=complete[event.seen]?.t;
        event.superseded=event.index<points.length-1;
      }
    }
    const history=priorRuns.flatMap(run=>strokeBands(stablePoints(run)));
    return {mode,priorRuns,stable,path:displayPath(pts,bars),strokeBands:history.concat(strokeBands(stable)),
      pts,mac,ends,pending,resets,basis,invalid,closed,count,merged:merged.length,
      manual:!!manual.length,ambiguous:merged.some(b=>b.ambiguous),strokeEvents,...result};
  }
  return {analyze,standardize,strokes,features,segments,structures,momentum};
})();
