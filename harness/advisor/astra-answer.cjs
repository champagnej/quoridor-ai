const fs=require("fs"), path=require("path"), Module=require("module");
const base=path.resolve("src/js/bot.js"), compile=Module.prototype._compile;
Module.prototype._compile=function(code,file){
if (file===base) {
code=code.replace(/\r\n/g,"\n");
function sub(a,b){if(!code.includes(a))throw new Error(a);code=code.replace(a,()=>b);}
sub("    expandAny(pool, nodeId, s, np) {", blockResponse.toString().replace("function blockResponse(", "blockResponse(")+"\n    expandAny(pool, nodeId, s, np) {");
sub("            const cost = s.wallsLeft[t]","            const blockResponse = this.o.answer && (s.H0 > 81 || Math.min(...s.wallsLeft)>20) && s.wallsLeft[op] && s.turn - this.searchRootTurn <= (this.o.answerDepth ?? 3) ? this.blockResponse(s, candidates, t, here, there) : null;\n            const cost = s.wallsLeft[t]");
sub("                if (allCuts && distances", "                if (blockResponse && blockResponse[id] > 0) delta += this.o.answer * blockResponse[id];\n                if (allCuts && distances");
}
return compile.call(this,code,file);
};
function blockResponse(s,candidates,t,here,there){
    const op=t^1, d=this.fenceDists;
    let block=-1,best=0;
    for (const y of candidates) {
        if(!(s.cut[y] & (1<<t)) || !s.fenceDistances(y,d)) continue;
        const gain=d[t]-here-(d[op]-there);
        if(gain>best){best=gain;block=y;}
    }
    if(best < (this.o.answerMin ?? 4)) return null;
    const after=this.threatScratch ??= s.clone();
    after.copyFrom(s);after.play(s.H0+block);after.markPaths();
    const credit=this.threatCredits?.length===s.fences.length?this.threatCredits:(this.threatCredits=new Float32Array(s.fences.length));
    credit.fill(0);
    const keep=this.threatKept?.length===s.fences.length?this.threatKept:(this.threatKept=new Uint8Array(s.fences.length));
    keep.fill(0);
    for(const x of candidates) keep[x]=1;
    for(let x=0;x<s.fences.length;x++){
        if(s.fences[x] || x===block || !(after.cut[x] || after.fences[x] || s.cut[x])) continue;
        if(!s.fenceDistances(x,d)) continue;
        const initial=d[t]-d[op];
        let gain=0;
        if(!after.fences[x] && after.fenceDistances(x,d)) gain=Math.max(0,d[t]-d[op]-initial);
        if(gain>=best) continue;
        credit[x]=best-gain;
        if(!keep[x]) candidates.push(x);
    }
    return credit;
}