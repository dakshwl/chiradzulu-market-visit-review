"use strict";
const el=id=>document.getElementById(id), status=text=>{el("status").textContent=text};
const prompts={
 business:["Is this the same business on both visits?",{same:"Same business",different:"Different businesses"}],
 stall:["Is this the same physical stall or selling spot?",{same:"Same spot",different:"Different spots"}],
 family:["Who ran the stalls on these visits?",{same_owner:"The same owner",family:"Different members of the same family",different:"Different, unrelated owners"}],
 choice:["Which earlier visit shows the same business as A?",{B:"Visit B",C:"Visit C",both:"Both B and C",neither:"Neither visit"}],
 cross:["How are these businesses connected?",{same_business:"The same business selling in both markets",same_owner_only:"One owner running two different businesses",different:"Different owners"}]
};
prompts.travel=prompts.cross;
let assignment,draft,key,code,shown=0,urls=[],ready=false;
const issues="I can’t tell";
const now=()=>new Date().toISOString();
function sessionId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-");
}
async function api(path, readBody, options={}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  let response;
  try {
    response = await fetch(window.REVIEW_API + path, {
      ...options, headers: {Authorization: "Bearer "+code, ...options.headers},
      cache: "no-store", signal: controller.signal
    });
    if (response.ok) return await readBody(response);
  } catch {
    throw Error("Could not connect. Check your signal and try again.");
  } finally {
    clearTimeout(timer);
  }
  if(response.status===409) throw Error("This assignment number already has a submission. Contact your supervisor.");
  throw Error(response.status===401 ? "Check the team code." : "Could not connect. Check your signal and try again.");
}
function save(){try {localStorage.setItem(key,JSON.stringify(draft));return true} catch {status("This phone could not save your progress. Free some storage and try again.");return false}}
function screen(id){for(const s of ["login","work","finish"]) el(s).hidden=s!==id}
const params = new URLSearchParams(location.search);
const pilot = params.get("preview")==="pilot";
const requestedSet = params.get("set");
const practice = requestedSet==="0" || requestedSet==="00";
const fieldNumber = /^(0?[1-9]|1[0-9]|20)$/;
async function reviewerDigest(name) {
  const normalized = name.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return Array.from(new Uint8Array(bytes), x=>x.toString(16).padStart(2,"0")).join("");
}
let slot, reviewerId;
const number = el("number");
if (pilot || practice) { number.disabled=true; number.closest("label").hidden=true; }
else if (fieldNumber.test(requestedSet)) number.value=Number(requestedSet);
const invitationHelp="Reopen the invitation link from your supervisor, or enter your team code.";
function readInvitation(){
  const invitation = new URLSearchParams(location.hash.slice(1)).get("team");
  const input=el("code");
  if(invitation){
    input.value=invitation;
    history.replaceState(null,"",location.pathname+location.search);
    try {sessionStorage.setItem("field-team-access",invitation)} catch {}
    code=invitation;
  } else if(!input.value){
    try {input.value=sessionStorage.getItem("field-team-access")||""} catch {}
  }
  input.closest("label").hidden=!!input.value;
  if(!el("login").hidden) status(input.value?"":invitationHelp);
}
readInvitation();
window.addEventListener("hashchange",readInvitation);
if(!window.REVIEW_API){
  el("login").hidden=true;
  status("Field review has not opened yet. Your supervisor will share the team invitation when it is ready.");
}
el("login").onsubmit=async e=>{
  e.preventDefault(); status("Opening review…");const name=el("name").value.trim();
  if(!name){status("Enter your name.");return}
  code=el("code").value.trim();
  try{
    if(!window.REVIEW_API) throw Error("The review link needs to be set up by your supervisor.");
    if (!pilot && !practice && !fieldNumber.test(number.value)) throw Error("Enter your assigned number from 1 to 20.");
    slot=pilot?null:practice?"00":String(Number(number.value)).padStart(2,"0");
    assignment=await api(slot?"/set-"+slot+".json":"/cases.json", r=>r.json());
    key="fieldreview:"+assignment.version+(slot?":"+slot:"")+":"+name.toLowerCase();
    if(slot==="00" && !localStorage.getItem(key)){
      const previous=Object.keys(localStorage).find(k=>{
        if(!/^fieldreview:practice-[0-9a-f]{12}:00:/.test(k) || !k.endsWith(":00:"+name.toLowerCase()))return false;
        try {const d=JSON.parse(localStorage.getItem(k));return d.submitting && !d.receipt && d.index===10} catch{return false}
      });
      if(previous){
        const old=JSON.parse(localStorage.getItem(previous));
        if(/^practice-[0-9a-f]{12}$/.test(old.version)){
          assignment=await api("/"+old.version+".json",r=>r.json());
          key=previous;
        }
      }
    }
    draft=JSON.parse(localStorage.getItem(key))||{version:assignment.version,reviewer:name,session:sessionId(),index:0,answers:{}};
    reviewerId=await reviewerDigest(draft.reviewer);
    if(!save()) return;
    if(draft.receipt){done();return}
    if(draft.index===assignment.cases.length){finish();return}
    show();
  }catch(e){
    if(e.message==="Check the team code."){
      el("code").closest("label").hidden=false;
      el("code").value="";
      try {sessionStorage.removeItem("field-team-access")} catch {}
    }
    status(e.message==="Check the team code." ? invitationHelp : e.message)
  }
};
async function show(){
  screen("work");status("");const generation=++shown;
  ready=false;el("next").disabled=true;
  for(const u of urls) URL.revokeObjectURL(u);urls=[];
  const c=assignment.cases[draft.index], a=draft.answers[c.id]||{};
  el("count").textContent=(slot?"Assignment "+Number(slot)+" · ":"")+"Case "+(draft.index+1)+" of "+assignment.cases.length;
  document.querySelector("progress").max=assignment.cases.length;
  document.querySelector("progress").value=draft.index;
  el("question").textContent=prompts[c.kind][0];
  el("hint").textContent=c.kind==="stall"?"Use the photos and visit details to compare the selling spots. Choose I can’t tell if the evidence is unclear.":"Compare the photos and visit details. Choose I can’t tell if you are unsure.";
  el("back").disabled=draft.index===0;
  const recall=el("recall");
  recall.replaceChildren();
  recall.hidden=!a.decision;
  for(const [pair,who] of Object.entries(c.recall_pairs||{})){
    if(who!==reviewerId)continue;
    const label=document.createElement("label"), select=document.createElement("select");
    label.textContent="Thinking back to visits A and "+pair[1]+", do you remember whether this was the same business? (Optional)";
    for(const [value,caption] of [["","Choose an answer"],["same","I remember the same business"],["different","I remember different businesses"],["unsure","I don’t remember well enough"]]){
      select.add(new Option(caption,value));
    }
    select.value=a.recall?.[pair]||"";
    select.onchange=()=>{a.recall||={};a.recall[pair]=select.value;save()};
    label.append(select);recall.append(label);
  }
  const basis=el("basis");
  basis.value=a.basis||"";el("basisBox").hidden=!a.decision;
  basis.onchange=()=>{a.basis=basis.value;a.answered=now();save()};
  const turnover=el("turnover");turnover.value=a.turnover||"";el("turnoverBox").hidden=c.kind!=="stall"||a.decision!=="same";
  turnover.onchange=()=>{a.turnover=turnover.value;save()};
  const reason=el("reason");reason.value=a.reason||"";el("reasonBox").hidden=a.decision!=="unsure";
  reason.onchange=()=>{a.reason=reason.value;save()};
  el("photos").replaceChildren();el("options").replaceChildren(Object.assign(document.createElement("legend"),{textContent:"Your answer"}));
  for (const [value,label] of Object.entries({...prompts[c.kind][1],unsure:issues})){
    const b=document.createElement("button");b.className="choice";b.textContent=label;b.disabled=true;b.setAttribute("aria-pressed",String(a.decision===value));
    b.onclick=()=>{
      if(!ready)return;
      if(a.decision!==value){a.basis="";basis.value=""}
      el("basisBox").hidden=false;recall.hidden=false;
      a.decision=value;a.answered=now();el("turnoverBox").hidden=c.kind!=="stall"||value!=="same";if(value!=="same"){a.turnover="";turnover.value=""}el("reasonBox").hidden=value!=="unsure";if(value!=="unsure"){a.reason="";reason.value=""}draft.answers[c.id]=a;
      if(!save())return;
      for(const x of el("options").querySelectorAll("button")) x.setAttribute("aria-pressed",String(x===b));
      el("next").disabled=false;status("Answer saved on this phone.");
    };el("options").append(b)
  }
  const photoStatus=el("photoStatus");
  photoStatus.hidden=false;
  photoStatus.textContent="Loading photos…";
  try{
    await Promise.all(c.visits.map(async(v,i)=>{
      const fig=document.createElement("figure"),button=document.createElement("button"),img=new Image(),cap=document.createElement("figcaption");
      const letter=String.fromCharCode(65+i);img.alt="Visit "+letter;cap.textContent=["Visit "+letter,v.market,v.date,v.closed?"Closed at visit":""].filter(Boolean).join(" · ");const details=document.createElement("dl");
      for(const [label,value] of [["Owner",v.owner],["Business name",v.business],["Activity",v.activity],["Category",v.category],["Premises",v.premises]]){
        const term=document.createElement("dt"), description=document.createElement("dd");
        term.textContent=label;description.textContent=value||"Not recorded";
        details.append(term,description);
      }
      cap.append(details);button.append(img);fig.append(button,cap);el("photos").append(fig);
      const blob=await api("/"+v.image, r=>r.blob());
      if(generation!==shown)return;
      const u=URL.createObjectURL(blob);urls.push(u);img.src=u;await img.decode();
      button.onclick=()=>{el("zoom").querySelector("img").src=u;el("zoom").showModal()};
    }));
    if(generation!==shown)return;
    ready=true;a.seen||=now();draft.answers[c.id]=a;save();
    for(const b of el("options").querySelectorAll("button"))b.disabled=false;
    el("next").disabled=!a.decision;photoStatus.hidden=true;
  }catch{
    if(generation!==shown)return;
    photoStatus.textContent="Photos could not load. Check your connection. ";
    const retry=document.createElement("button");
    retry.textContent="Load photos again";
    retry.onclick=show;
    photoStatus.append(retry);
    if(assignment.cases.every(item=>draft.answers[item.id]?.decision)){
      const returnButton=document.createElement("button");
      returnButton.textContent="Return to submission";
      returnButton.onclick=()=>move(assignment.cases.length-draft.index);
      photoStatus.append(" ",returnButton);
    }
  }
}
el("close").onclick=()=>el("zoom").close();
function move(by){draft.index+=by;if(!save()){draft.index-=by;return}window.scrollTo(0,0);if(draft.index===assignment.cases.length)finish();else show()}
el("back").onclick=()=>move(-1);
el("next").onclick=()=>{if(ready && draft.answers[assignment.cases[draft.index].id]?.decision)move(1)};
function finish(){
  ++shown;
  screen("finish");el("summary").textContent=draft.reviewer+(slot?" · Assignment "+Number(slot):"")+" · "+assignment.cases.length+" cases answered. Send your answers when you have a connection.";
  el("edit").disabled=!!draft.submitting;status("");
}
el("edit").onclick=()=>move(-1);
function done(){screen("");status("Submitted. Thank you, "+draft.reviewer+". Your receipt is "+draft.receipt+".")}
el("send").onclick=async()=>{
  draft.submitting=true;if(!save())return;
  el("send").disabled=true;el("edit").disabled=true;status("Sending answers…");
  try{
    const payload={...(slot?{slot}:{}),version:draft.version,session:draft.session,reviewer:draft.reviewer,answers:assignment.cases.map(c=>({id:c.id,...draft.answers[c.id]}))};
    const receipt=await api("/submit", r=>r.text(), {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    if(receipt!==draft.session) throw Error("Submission could not be confirmed.");
    draft.receipt=receipt;save();done();
  }catch(error){if(error.message.includes("already has a submission"))status(error.message);else if(error.message==="Check the team code.")status("Your answers are on this phone. Reopen your supervisor’s invitation and sign in again to submit.");else status("Submission was not confirmed. Your answers are on this phone. Tap Submit all answers again when connected.")}
  finally{el("send").disabled=false}
};
