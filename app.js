// Configure-se através do ecrã inicial. A chave anon/public é própria para uso no browser.
// Nunca coloques aqui a chave "service_role".
let supabaseClient=null, user=null, rowsIncome=[], rowsExpense=[], settings={mode:"auto",percentages:[30,25,25,20]};
const $=id=>document.getElementById(id);
const money=n=>(Number(n)||0).toLocaleString("pt-PT",{style:"currency",currency:"EUR"});
const monthNow=()=>new Date().toISOString().slice(0,7);
let editing=null;
function toast(msg){$("toast").textContent=msg;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2400)}
function show(id){$(id).classList.remove("hidden")} function hide(id){$(id).classList.add("hidden")}
function status(msg){$("sync-status").textContent=msg}
function config(){return {url:$("supabase-url").value.trim(),key:$("supabase-key").value.trim()}}
async function connect(){
 const c=config(); if(!c.url||!c.key){$("setup-error").textContent="Preenche o URL e a chave pública do teu projeto.";return}
 try{localStorage.setItem("md_url",c.url);localStorage.setItem("md_key",c.key);supabaseClient=window.supabase.createClient(c.url,c.key);const {data,error}=await supabaseClient.auth.getSession();if(error)throw error;hide("setup-screen");if(data.session){user=data.session.user;await enterApp()}else show("auth-screen");}
 catch(e){$("setup-error").textContent="Não foi possível ligar. Confirma o URL e a chave pública. "+e.message}
}
function toggleAuth(){const signup=$("auth-title").dataset.signup!=="1";$("auth-title").dataset.signup=signup?"1":"0";$("auth-title").textContent=signup?"Criar conta":"Entrar na tua conta";$("auth-btn").textContent=signup?"Criar conta":"Entrar";$("auth-toggle").textContent=signup?"Já tenho conta":"Criar uma conta nova"}
async function authAction(){
 const email=$("email").value.trim(),password=$("password").value,signup=$("auth-title").dataset.signup==="1";$("auth-error").textContent="";
 try{let result=signup?await supabaseClient.auth.signUp({email,password}):await supabaseClient.auth.signInWithPassword({email,password});if(result.error)throw result.error;if(signup&&!result.data.session){$("auth-error").textContent="Conta criada. Confirma o email e depois inicia sessão.";return}user=result.data.user;await enterApp()}
 catch(e){$("auth-error").textContent=e.message}
}
async function enterApp(){hide("auth-screen");show("app-screen");show("logout-btn");$("month").value=monthNow();status("A sincronizar…");await loadMonth()}
async function loadMonth(){
 if(!user)return;const m=$("month").value||monthNow();
 const [a,b,c]=await Promise.all([
  supabaseClient.from("md_incomes").select("*").eq("user_id",user.id).eq("month",m).order("created_at"),
  supabaseClient.from("md_expenses").select("*").eq("user_id",user.id).eq("month",m).order("created_at"),
  supabaseClient.from("md_settings").select("*").eq("user_id",user.id).maybeSingle()
 ]);
 for(const r of [a,b,c])if(r.error){toast("Erro ao carregar: "+r.error.message);status("Erro de sincronização");return}
 rowsIncome=a.data||[];rowsExpense=b.data||[];if(c.data)settings={mode:c.data.mode,percentages:c.data.percentages||[30,25,25,20]};render();status("Sincronizado");
}
function totals(){const income=rowsIncome.reduce((s,x)=>s+Number(x.amount),0),expenses=rowsExpense.reduce((s,x)=>s+Number(x.amount),0),paid=rowsExpense.filter(x=>x.paid).reduce((s,x)=>s+Number(x.amount),0);return {income,expenses,paid,remaining:income-expenses}}
function render(){
 const t=totals();$("total-income").textContent=money(t.income);$("total-expenses").textContent=money(t.expenses);$("expense-detail").textContent=money(t.paid)+" pagas · "+money(t.expenses-t.paid)+" por pagar";$("available").textContent=money(t.remaining);$("income-sum").textContent=money(t.income);$("expense-sum").textContent=money(t.expenses);
 $("income-list").innerHTML=rowsIncome.map(x=>`<div class="entry"><input aria-label="Descrição do rendimento" data-kind="income" data-id="${x.id}" data-field="name" value="${esc(x.name)}"><input class="amount" aria-label="Valor" type="number" min="0" step=".01" data-kind="income" data-id="${x.id}" data-field="amount" value="${x.amount}"><button data-delete="income" data-id="${x.id}" aria-label="Apagar">×</button></div>`).join("")||'<p class="muted">Ainda não adicionaste rendimentos.</p>';
 $("expense-list").innerHTML=rowsExpense.map(x=>`<div class="entry"><input aria-label="Descrição da despesa" data-kind="expense" data-id="${x.id}" data-field="name" value="${esc(x.name)}"><input class="amount" aria-label="Valor" type="number" min="0" step=".01" data-kind="expense" data-id="${x.id}" data-field="amount" value="${x.amount}"><button data-delete="expense" data-id="${x.id}" aria-label="Apagar">×</button><label class="paid-toggle"><input type="checkbox" data-paid="${x.id}" ${x.paid?"checked":""}> ${x.paid?"Paga":"Por pagar"} ${x.due_date?"· Vence "+new Date(x.due_date+"T12:00:00").toLocaleDateString("pt-PT"):""}</label></div>`).join("")||'<p class="muted">Ainda não adicionaste despesas.</p>';
 renderAllocation();
}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function renderAllocation(){
 const t=totals(),p=settings.mode==="auto"?[30,25,25,20]:settings.percentages,names=["Poupança","Investimentos","Fundo de emergência","Dinheiro livre"],sum=p.reduce((a,b)=>a+Number(b||0),0);
 $("auto-mode").classList.toggle("selected",settings.mode==="auto");$("manual-mode").classList.toggle("selected",settings.mode==="manual");
 $("allocation-list").innerHTML=names.map((n,i)=>`<div class="allocation-row"><label>${n} <strong>${money(Math.max(0,t.remaining)*p[i]/100)}</strong></label>${settings.mode==="manual"?`<input type="number" min="0" max="100" step="1" data-pct="${i}" value="${p[i]}">`:`<strong style="text-align:right">${p[i]}%</strong>`}<div class="sub"><i style="width:${Math.max(0,Math.min(100,p[i]))}%"></i></div></div>`).join("");
 $("allocation-total").textContent=sum+"%";$("allocation-total").style.color=sum===100?"#b8f36b":"#ff9b9b";$("unallocated").textContent=money(Math.max(0,t.remaining)*(100-sum)/100);
 $("allocation-warning").textContent=t.remaining<0?"As despesas excedem os rendimentos. Não há saldo para distribuir.":sum===100?"O saldo disponível está totalmente distribuído.":sum<100?"Ainda existe uma parte do saldo por atribuir.":"A distribuição ultrapassa o saldo disponível.";
}
async function addEntry(type,name,amount,due){
 const table=type==="income"?"md_incomes":"md_expenses",payload={user_id:user.id,month:$("month").value,name,amount:Number(amount)};
 if(type==="expense"){payload.paid=false;payload.due_date=due||null}
 const {error}=await supabaseClient.from(table).insert(payload);if(error)toast(error.message);else await loadMonth();
}
async function updateEntry(type,id,field,value){
 const table=type==="income"?"md_incomes":"md_expenses";const patch={ [field]:field==="amount"?Number(value):value };
 const {error}=await supabaseClient.from(table).update(patch).eq("id",id).eq("user_id",user.id);if(error)toast(error.message);else await loadMonth();
}
async function deleteEntry(type,id){const table=type==="income"?"md_incomes":"md_expenses";const {error}=await supabaseClient.from(table).delete().eq("id",id).eq("user_id",user.id);if(error)toast(error.message);else await loadMonth()}
async function saveSettings(){const p=settings.mode==="auto"?[30,25,25,20]:settings.percentages;const {error}=await supabaseClient.from("md_settings").upsert({user_id:user.id,mode:settings.mode,percentages:p,updated_at:new Date().toISOString()});if(error)toast(error.message);else toast("Distribuição guardada e sincronizada")}
$("connect-btn").onclick=connect;$("auth-btn").onclick=authAction;$("auth-toggle").onclick=toggleAuth;
$("add-income").onclick=()=>openDialog("income");$("add-expense").onclick=()=>openDialog("expense");
function openDialog(type){editing=type;$("entry-type").value=type;$("dialog-title").textContent=type==="income"?"Adicionar rendimento":"Adicionar despesa";$("entry-name").value=type==="income"?"Ordenado":"";$("entry-amount").value="";$("entry-due").value="";$("due-wrap").classList.toggle("hidden",type!=="expense");$("entry-dialog").showModal()}
$("entry-form").addEventListener("submit",async e=>{if(e.submitter?.value==="cancel")return;e.preventDefault();await addEntry(editing,$("entry-name").value,$("entry-amount").value,$("entry-due").value);$("entry-dialog").close()});
$("month").onchange=loadMonth;$("auto-mode").onclick=()=>{settings.mode="auto";renderAllocation()};$("manual-mode").onclick=()=>{settings.mode="manual";renderAllocation()};$("save-settings").onclick=saveSettings;
$("logout-btn").onclick=async()=>{await supabaseClient.auth.signOut();user=null;hide("app-screen");hide("logout-btn");show("auth-screen");status("Sessão terminada")};
document.addEventListener("change",async e=>{
 const el=e.target;
 if(el.dataset.kind){await updateEntry(el.dataset.kind,el.dataset.id,el.dataset.field,el.value);return}
 if(el.dataset.paid){const {error}=await supabaseClient.from("md_expenses").update({paid:el.checked}).eq("id",el.dataset.paid).eq("user_id",user.id);if(error)toast(error.message);else await loadMonth();return}
 if(el.dataset.pct!==undefined){const i=Number(el.dataset.pct),v=Math.max(0,Math.min(100,Number(el.value)||0));settings.percentages=settings.percentages.map((x,j)=>i===j?v:x);renderAllocation()}
});
document.addEventListener("click",e=>{const b=e.target.closest("[data-delete]");if(b)deleteEntry(b.dataset.delete,b.dataset.id)});
(function init(){const u=localStorage.getItem("md_url"),k=localStorage.getItem("md_key");if(u&&k){$("supabase-url").value=u;$("supabase-key").value=k;connect()}})();
