
// ============================================
// MEU DINHEIRO - APP.JS
// Versão corrigida para Supabase em português
// ============================================

let supabaseClient = null;
let user = null;
let rowsIncome = [];
let rowsExpense = [];
let settings = {
  mode: "auto",
  percentages: [30, 25, 25, 20]
};

const $ = id => document.getElementById(id);

const money = n =>
  (Number(n) || 0).toLocaleString("pt-PT", {
    style: "currency",
    currency: "EUR"
  });

const monthNow = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
};

let editing = null;

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 3000);
}

function show(id) {
  $(id).classList.remove("hidden");
}

function hide(id) {
  $(id).classList.add("hidden");
}

function status(msg) {
  $("sync-status").textContent = msg;
}

function config() {
  return {
    url: $("supabase-url").value.trim(),
    key: $("supabase-key").value.trim()
  };
}

// ============================================
// LIGAÇÃO AO SUPABASE
// ============================================

async function connect() {
  const c = config();

  if (!c.url || !c.key) {
    $("setup-error").textContent =
      "Preenche o URL e a chave pública do teu projeto.";
    return;
  }

  try {
    localStorage.setItem("md_url", c.url);
    localStorage.setItem("md_key", c.key);

    supabaseClient = window.supabase.createClient(c.url, c.key);

    const { data, error } =
      await supabaseClient.auth.getSession();

    if (error) throw error;

    hide("setup-screen");

    if (data.session) {
      user = data.session.user;
      await enterApp();
    } else {
      show("auth-screen");
    }

  } catch (e) {
    $("setup-error").textContent =
      "Erro de ligação: " + e.message;
  }
}

// ============================================
// AUTENTICAÇÃO
// ============================================

function toggleAuth() {
  const signup =
    $("auth-title").dataset.signup !== "1";

  $("auth-title").dataset.signup =
    signup ? "1" : "0";

  $("auth-title").textContent =
    signup ? "Criar conta" : "Entrar na tua conta";

  $("auth-btn").textContent =
    signup ? "Criar conta" : "Entrar";

  $("auth-toggle").textContent =
    signup ? "Já tenho conta" : "Criar uma conta nova";
}

async function authAction() {
  const email = $("email").value.trim();
  const password = $("password").value;

  const signup =
    $("auth-title").dataset.signup === "1";

  $("auth-error").textContent = "";

  try {
    const result = signup
      ? await supabaseClient.auth.signUp({
          email,
          password
        })
      : await supabaseClient.auth.signInWithPassword({
          email,
          password
        });

    if (result.error) throw result.error;

    if (signup && !result.data.session) {
      $("auth-error").textContent =
        "Conta criada. Confirma o email e depois inicia sessão.";
      return;
    }

    user = result.data.user;
    await enterApp();

  } catch (e) {
    $("auth-error").textContent = e.message;
  }
}

// ============================================
// ENTRAR NA APLICAÇÃO
// ============================================

async function enterApp() {
  hide("auth-screen");
  show("app-screen");
  show("logout-btn");

  $("month").value = monthNow();

  status("A sincronizar...");

  await loadMonth();
}

// ============================================
// CARREGAR DADOS
// ============================================

async function loadMonth() {
  if (!user) return;

  const m = $("month").value || monthNow();

  try {
    const [a, b, c] = await Promise.all([

      supabaseClient
        .from("md_receitas")
        .select("*")
        .eq("utilizador_id", user.id)
        .eq("mes", m)
        .order("criado_em"),

      supabaseClient
        .from("md_despesas")
        .select("*")
        .eq("utilizador_id", user.id)
        .eq("mes", m)
        .order("criado_em"),

      supabaseClient
        .from("md_definicoes")
        .select("*")
        .eq("utilizador_id", user.id)
        .maybeSingle()

    ]);

    for (const r of [a, b, c]) {
      if (r.error) throw r.error;
    }

    rowsIncome = a.data || [];
    rowsExpense = b.data || [];

    if (c.data) {
      settings = {
        mode: c.data.modo || "auto",
        percentages: c.data.percentagens || [30,25,25,20]
      };
    }

    render();
    status("Sincronizado");

  } catch (e) {
    console.error(e);
    toast("Erro ao sincronizar: " + e.message);
    status("Erro de sincronização");
  }
}

// ============================================
// TOTAIS
// ============================================

function totals() {

  const income = rowsIncome.reduce(
    (s,x) => s + Number(x.valor || 0), 0
  );

  const expenses = rowsExpense.reduce(
    (s,x) => s + Number(x.valor || 0), 0
  );

  const paid = rowsExpense
    .filter(x => x.paga)
    .reduce((s,x) => s + Number(x.valor || 0), 0);

  return {
    income,
    expenses,
    paid,
    remaining: income - expenses
  };
}

// ============================================
// RENDERIZAÇÃO
// ============================================

function render() {

  const t = totals();

  $("total-income").textContent = money(t.income);
  $("total-expenses").textContent = money(t.expenses);

  $("expense-detail").textContent =
    money(t.paid) + " pagas · " +
    money(t.expenses-t.paid) + " por pagar";

  $("available").textContent = money(t.remaining);

  $("income-sum").textContent = money(t.income);
  $("expense-sum").textContent = money(t.expenses);

  $("income-list").innerHTML =
    rowsIncome.map(x => `
      <div class="entry">

        <input
          aria-label="Descrição do rendimento"
          data-kind="income"
          data-id="${x.id}"
          data-field="nome"
          value="${esc(x.nome)}">

        <span>${esc(x.titular || "Outros")}</span>

        <input
          class="amount"
          type="number"
          min="0"
          step=".01"
          data-kind="income"
          data-id="${x.id}"
          data-field="valor"
          value="${x.valor}">

        <button
          data-delete="income"
          data-id="${x.id}">×</button>

      </div>
    `).join("") ||
    '<p class="muted">Ainda não adicionaste rendimentos.</p>';

  $("expense-list").innerHTML =
    rowsExpense.map(x => `
      <div class="entry">

        <input
          aria-label="Descrição da despesa"
          data-kind="expense"
          data-id="${x.id}"
          data-field="nome"
          value="${esc(x.nome)}">

        <input
          class="amount"
          type="number"
          min="0"
          step=".01"
          data-kind="expense"
          data-id="${x.id}"
          data-field="valor"
          value="${x.valor}">

        <button
          data-delete="expense"
          data-id="${x.id}">×</button>

        <label class="paid-toggle">
          <input
            type="checkbox"
            data-paid="${x.id}"
            ${x.paga ? "checked" : ""}>
          ${x.paga ? "Paga" : "Por pagar"}

          ${x.data_vencimento
            ? "· Vence " +
              new Date(x.data_vencimento+"T12:00:00")
                .toLocaleDateString("pt-PT")
            : ""}
        </label>

      </div>
    `).join("") ||
    '<p class="muted">Ainda não adicionaste despesas.</p>';

  renderAllocation();
}

// ============================================
// SEGURANÇA DE TEXTO
// ============================================

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#39;"
  }[c]));
}

// ============================================
// DISTRIBUIÇÃO DO DINHEIRO
// ============================================

function renderAllocation() {

  const t = totals();

  const p = settings.mode === "auto"
    ? [30,25,25,20]
    : settings.percentages;

  const names = [
    "Poupança",
    "Investimentos",
    "Fundo de emergência",
    "Dinheiro livre"
  ];

  const sum = p.reduce(
    (a,b) => a + Number(b || 0), 0
  );

  $("auto-mode").classList.toggle(
    "selected", settings.mode === "auto"
  );

  $("manual-mode").classList.toggle(
    "selected", settings.mode === "manual"
  );

  $("allocation-list").innerHTML =
    names.map((n,i) => `
      <div class="allocation-row">

        <label>
          ${n}
          <strong>
            ${money(Math.max(0,t.remaining)*p[i]/100)}
          </strong>
        </label>

        ${
          settings.mode === "manual"
          ? `<input type="number"
               min="0" max="100"
               data-pct="${i}"
               value="${p[i]}">`
          : `<strong>${p[i]}%</strong>`
        }

        <div class="sub">
          <i style="width:${Math.max(0,Math.min(100,p[i]))}%"></i>
        </div>

      </div>
    `).join("");

  $("allocation-total").textContent = sum + "%";

  $("allocation-total").style.color =
    sum === 100 ? "#b8f36b" : "#ff9b9b";

  $("unallocated").textContent =
    money(Math.max(0,t.remaining)*(100-sum)/100);

  $("allocation-warning").textContent =
    t.remaining < 0
      ? "As despesas excedem os rendimentos."
      : sum === 100
        ? "O saldo disponível está totalmente distribuído."
        : sum < 100
          ? "Ainda existe uma parte do saldo por atribuir."
          : "A distribuição ultrapassa o saldo disponível.";
}

// ============================================
// ADICIONAR RENDIMENTOS E DESPESAS
// ============================================

async function addEntry(type,name,amount,due,titular) {

  const table = type === "income"
    ? "md_receitas"
    : "md_despesas";

  const payload = {
    utilizador_id: user.id,
    mes: $("month").value,
    nome: name,
    valor: Number(amount)
  };

  if (type === "income") {
    payload.titular = titular || "Outros";
  } else {
    payload.paga = false;
    payload.data_vencimento = due || null;
  }

  const {error} = await supabaseClient
    .from(table)
    .insert(payload);

  if (error) {
    toast(error.message);
  } else {
    toast("Registo adicionado.");
    await loadMonth();
  }
}

// ============================================
// EDITAR REGISTOS
// ============================================

async function updateEntry(type,id,field,value) {

  const table = type === "income"
    ? "md_receitas"
    : "md_despesas";

  const patch = {
    [field]: field === "valor"
      ? Number(value)
      : value
  };

  const {error} = await supabaseClient
    .from(table)
    .update(patch)
    .eq("id",id)
    .eq("utilizador_id",user.id);

  if (error) {
    toast(error.message);
  } else {
    await loadMonth();
  }
}

// ============================================
// APAGAR REGISTOS
// ============================================

async function deleteEntry(type,id) {

  const table = type === "income"
    ? "md_receitas"
    : "md_despesas";

  if (!confirm("Queres mesmo apagar este registo?")) return;

  const {error} = await supabaseClient
    .from(table)
    .delete()
    .eq("id",id)
    .eq("utilizador_id",user.id);

  if (error) {
    toast(error.message);
  } else {
    toast("Registo apagado.");
    await loadMonth();
  }
}

// ============================================
// GUARDAR DEFINIÇÕES
// ============================================

async function saveSettings() {

  const p = settings.mode === "auto"
    ? [30,25,25,20]
    : settings.percentages;

  const {error} = await supabaseClient
    .from("md_definicoes")
    .upsert({
      utilizador_id: user.id,
      modo: settings.mode,
      percentagens: p,
      atualizado_em: new Date().toISOString()
    }, {
      onConflict: "utilizador_id"
    });

  if (error) {
    toast(error.message);
  } else {
    toast("Distribuição guardada e sincronizada.");
  }
}

// ============================================
// DIÁLOGOS
// ============================================

function openDialog(type) {

  editing = type;

  $("entry-type").value = type;

  $("dialog-title").textContent =
    type === "income"
      ? "Adicionar rendimento"
      : "Adicionar despesa";

  $("entry-name").value =
    type === "income" ? "Ordenado" : "";

  $("entry-amount").value = "";
  $("entry-due").value = "";

  $("due-wrap").classList.toggle(
    "hidden", type !== "expense"
  );

  // Criar seletor de titular, caso ainda não exista.
  let owner = $("entry-owner");

  if (!owner) {
    owner = document.createElement("select");
    owner.id = "entry-owner";

    owner.innerHTML = `
      <option value="Paulo">Paulo</option>
      <option value="Companheira">Companheira</option>
      <option value="Outros">Outros</option>
    `;

    const label = document.createElement("label");
    label.textContent = "Titular do rendimento";
    label.id = "owner-label";

    $("entry-name").parentElement.insertBefore(
      label, $("entry-name")
    );

    $("entry-name").parentElement.insertBefore(
      owner, $("entry-name")
    );
  }

  owner.classList.toggle("hidden", type !== "income");
  $("owner-label").classList.toggle("hidden", type !== "income");

  owner.value = "Paulo";

  $("entry-dialog").showModal();
}

// ============================================
// EVENTOS
// ============================================

$("connect-btn").onclick = connect;
$("auth-btn").onclick = authAction;
$("auth-toggle").onclick = toggleAuth;

$("add-income").onclick =
  () => openDialog("income");

$("add-expense").onclick =
  () => openDialog("expense");

$("entry-form").addEventListener("submit", async e => {

  if (e.submitter?.value === "cancel") return;

  e.preventDefault();

  const titular = $("entry-owner")?.value || "Outros";

  await addEntry(
    editing,
    $("entry-name").value,
    $("entry-amount").value,
    $("entry-due").value,
    titular
  );

  $("entry-dialog").close();
});

$("month").onchange = loadMonth;

$("auto-mode").onclick = () => {
  settings.mode = "auto";
  renderAllocation();
};

$("manual-mode").onclick = () => {
  settings.mode = "manual";
  renderAllocation();
};

$("save-settings").onclick = saveSettings;

// ============================================
// TERMINAR SESSÃO
// ============================================

$("logout-btn").onclick = async () => {

  await supabaseClient.auth.signOut();

  user = null;

  hide("app-screen");
  hide("logout-btn");
  show("auth-screen");

  status("Sessão terminada");
};

// ============================================
// ALTERAÇÕES E PAGAMENTOS
// ============================================

document.addEventListener("change", async e => {

  const el = e.target;

  if (el.dataset.kind) {
    await updateEntry(
      el.dataset.kind,
      el.dataset.id,
      el.dataset.field,
      el.value
    );
    return;
  }

  if (el.dataset.paid) {

    const {error} = await supabaseClient
      .from("md_despesas")
      .update({paga: el.checked})
      .eq("id",el.dataset.paid)
      .eq("utilizador_id",user.id);

    if (error) {
      toast(error.message);
    } else {
      await loadMonth();
    }

    return;
  }

  if (el.dataset.pct !== undefined) {

    const i = Number(el.dataset.pct);

    const v = Math.max(
      0, Math.min(100, Number(el.value) || 0)
    );

    settings.percentages =
      settings.percentages.map(
        (x,j) => i === j ? v : x
      );

    renderAllocation();
  }
});

// ============================================
// APAGAR
// ============================================

document.addEventListener("click", e => {

  const b = e.target.closest("[data-delete]");

  if (b) {
    deleteEntry(b.dataset.delete,b.dataset.id);
  }
});

// ============================================
// INICIALIZAÇÃO
// ============================================

(function init() {

  const u = localStorage.getItem("md_url");
  const k = localStorage.getItem("md_key");

  if (u && k) {
    $("supabase-url").value = u;
    $("supabase-key").value = k;
    connect();
  }

})();
