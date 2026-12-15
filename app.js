
// ============================================
// MEU DINHEIRO — APP.JS
// Supabase + autenticação + recuperação de password
// Compatível com as tabelas portuguesas existentes
// ============================================

let supabaseClient = null;
let user = null;
let householdId = null;
let rowsIncome = [];
let rowsExpense = [];
let historyIncome = [];
let historyExpense = [];
let knownIncomeHolders = [];
let savingsGoals = [];
let investmentSearchResults = [];
let investmentQuoteCache = new Map();
let chartIncome = [];
let chartExpense = [];
let settings = {
  mode: "auto",
  percentages: [30, 25, 25, 20],
  emergencyFundCurrent: 0,
  emergencyFundMonths: 6
};
let editing = null;
let authSubscription = null;
let passwordRecoveryMode = false;
let expenseCategories = ["Habitação", "Alimentação", "Transportes", "Saúde", "Educação", "Telecomunicações", "Seguros", "Impostos", "Lazer", "Outros"];

// Nomes das tabelas e colunas existentes no Supabase
const DB = {
  incomes: "md_receitas",
  expenses: "md_despesas",
  settings: "md_definicoes",
  user: "utilizador_id",
  month: "mes",
  name: "nome",
  amount: "valor",
  created: "criado_em",
  holder: "titular",
  paid: "paga",
  due: "data_vencimento",
  mode: "modo",
  percentages: "percentagens",
  updated: "atualizado_em"
};

const $ = id => document.getElementById(id);

const money = n => (Number(n) || 0).toLocaleString("pt-PT", {
  style: "currency",
  currency: "EUR"
});

const monthNow = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2800);
}

function show(id) {
  const el = $(id);
  if (el) el.classList.remove("hidden");
}

function hide(id) {
  const el = $(id);
  if (el) el.classList.add("hidden");
}

function status(msg) {
  $("sync-status").textContent = msg;
}

function config() {
  return {
    url: $("supabase-url").value.trim().replace(/\/+$/, ""),
    key: $("supabase-key").value.trim()
  };
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

// ============================================
// LIGAÇÃO AO SUPABASE
// ============================================

async function connect() {
  const c = config();

  $("setup-error").textContent = "";

  if (!c.url || !c.key) {
    $("setup-error").textContent =
      "Preenche o URL e a chave pública do teu projeto.";
    return;
  }

  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(c.url)) {
    $("setup-error").textContent =
      "O URL deve ter o formato https://teu-projeto.supabase.co";
    return;
  }

  if (!window.supabase) {
    $("setup-error").textContent =
      "A biblioteca Supabase não foi carregada. Atualiza a página e tenta novamente.";
    return;
  }

  try {
    localStorage.setItem("md_url", c.url);
    localStorage.setItem("md_key", c.key);

    if (authSubscription) {
      authSubscription.unsubscribe();
      authSubscription = null;
    }

    supabaseClient = window.supabase.createClient(c.url, c.key);

    const { data, error } = await supabaseClient.auth.getSession();

    if (error) throw error;

    const listener = supabaseClient.auth.onAuthStateChange(
      async (event, session) => {
        if (event === "PASSWORD_RECOVERY") {
          passwordRecoveryMode = true;
          showResetScreen();
          return;
        }

        if (event === "SIGNED_OUT") {
          user = null;
          hide("app-screen");
          hide("logout-btn");
          if (!passwordRecoveryMode) show("auth-screen");
        }

        if (event === "SIGNED_IN" && session && !passwordRecoveryMode) {
          user = session.user;
        }
      }
    );

    authSubscription = listener.data.subscription;

    hide("setup-screen");

    if (data.session) {
      user = data.session.user;
      await enterApp();
    } else {
      show("auth-screen");
    }

  } catch (e) {
    $("setup-error").textContent =
      "Não foi possível ligar: " + e.message;
  }
}

// ============================================
// AUTENTICAÇÃO
// ============================================

function toggleAuth() {
  const signup = $("auth-title").dataset.signup !== "1";

  $("auth-title").dataset.signup = signup ? "1" : "0";
  $("auth-title").textContent =
    signup ? "Criar conta" : "Entrar na tua conta";

  $("auth-btn").textContent =
    signup ? "Criar conta" : "Entrar";

  $("auth-toggle").textContent =
    signup ? "Já tenho conta" : "Criar uma conta nova";

  $("password").autocomplete =
    signup ? "new-password" : "current-password";

  if ($("forgot-password")) {
    $("forgot-password").classList.toggle("hidden", signup);
  }
}

async function authAction() {
  const email = $("email").value.trim();
  const password = $("password").value;
  const signup = $("auth-title").dataset.signup === "1";

  $("auth-error").textContent = "";

  if (!email || password.length < 6) {
    $("auth-error").textContent =
      "Introduz um email válido e uma palavra-passe com pelo menos 6 caracteres.";
    return;
  }

  try {
    const result = signup
      ? await supabaseClient.auth.signUp({ email, password })
      : await supabaseClient.auth.signInWithPassword({ email, password });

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
// RECUPERAÇÃO DA PALAVRA-PASSE
// ============================================

function showRecoveryScreen() {
  $("recovery-message").textContent = "";
  $("recovery-email").value = $("email").value.trim();

  hide("auth-screen");
  hide("reset-screen");
  show("recovery-screen");
}

function backToLogin() {
  hide("recovery-screen");
  hide("reset-screen");
  show("auth-screen");
}

async function sendRecoveryEmail() {
  const email = $("recovery-email").value.trim();
  const message = $("recovery-message");

  message.textContent = "";

  if (!email) {
    message.textContent = "Introduz o teu endereço de email.";
    return;
  }

  try {
    const url = localStorage.getItem("md_url");

    const { error } =
      await supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: url
          ? window.location.origin + window.location.pathname
          : window.location.href
      });

    if (error) throw error;

    message.textContent =
      "Pedido enviado! Verifica a tua caixa de email e também o spam.";

  } catch (e) {
    message.textContent =
      "Não foi possível enviar o email: " + e.message;
  }
}

function showResetScreen() {
  hide("setup-screen");
  hide("auth-screen");
  hide("recovery-screen");
  hide("app-screen");
  show("reset-screen");

  $("reset-message").textContent = "";
}

async function saveNewPassword() {
  const password = $("new-password").value;
  const confirmation = $("confirm-password").value;
  const message = $("reset-message");

  message.textContent = "";

  if (password.length < 6) {
    message.textContent =
      "A nova palavra-passe deve ter pelo menos 6 caracteres.";
    return;
  }

  if (password !== confirmation) {
    message.textContent =
      "As palavras-passe não coincidem.";
    return;
  }

  try {
    const { error } = await supabaseClient.auth.updateUser({
      password: password
    });

    if (error) throw error;

    passwordRecoveryMode = false;

    message.textContent =
      "Palavra-passe alterada com sucesso. Já podes entrar na aplicação.";

    $("new-password").value = "";
    $("confirm-password").value = "";

    setTimeout(async () => {
      hide("reset-screen");

      const { data } = await supabaseClient.auth.getSession();

      if (data.session) {
        user = data.session.user;
        await enterApp();
      } else {
        show("auth-screen");
      }
    }, 1800);

  } catch (e) {
    message.textContent =
      "Não foi possível alterar a palavra-passe: " + e.message;
  }
}

// ============================================
// AGREGADO FAMILIAR
// ============================================

async function ensureHousehold() {
  // Primeiro tenta encontrar o agregado a que o utilizador já pertence.
  const { data: existingId, error: lookupError } =
    await supabaseClient.rpc("md_meu_agregado");

  if (lookupError) throw lookupError;

  if (existingId) {
    householdId = existingId;
    return;
  }

  // Se ainda não pertencer a nenhum agregado, cria o primeiro
  // e associa os registos antigos do utilizador através da função SQL.
  const { data: createdId, error: createError } =
    await supabaseClient.rpc("md_criar_agregado", {
      p_nome: "A minha família"
    });

  if (createError) throw createError;
  if (!createdId) {
    throw new Error("Não foi possível identificar ou criar o agregado familiar.");
  }

  householdId = createdId;
}

// ============================================
// ENTRAR NA APLICAÇÃO
// ============================================

async function enterApp() {
  hide("auth-screen");
  hide("recovery-screen");
  hide("reset-screen");

  show("app-screen");
  show("logout-btn");

  $("month").value = monthNow();

  status("A preparar o agregado familiar…");

  try {
    await ensureHousehold();
    await loadMonth();
    await refreshInvestments();
  } catch (e) {
    hide("app-screen");
    toast("Não foi possível preparar o agregado familiar: " + e.message);
    status("Erro de acesso familiar");
  }
}

// ============================================
// NORMALIZAÇÃO DOS DADOS
// ============================================

function normalizeIncome(row) {
  return {
    ...row,
    user_id: row[DB.user],
    month: row[DB.month],
    name: row[DB.name],
    amount: row[DB.amount],
    holder: row[DB.holder] || "Meu",
    created_at: row[DB.created]
  };
}

function normalizeExpense(row) {
  return {
    ...row,
    user_id: row[DB.user],
    month: row[DB.month],
    name: row[DB.name],
    amount: row[DB.amount],
    paid: row[DB.paid],
    due_date: row[DB.due],
    essential: row.essencial,
    category: row.categoria || "Outros",
    responsible: row.responsavel || "",
    created_at: row[DB.created]
  };
}

// ============================================
// CARREGAR DADOS DO MÊS
// ============================================

async function loadMonth() {
  if (!user || !supabaseClient) return;

  const m = $("month").value || monthNow();
  const [selectedYear, selectedMonth] = m.split("-").map(Number);
  const selectedDate = new Date(selectedYear, selectedMonth - 1, 1);
  const firstHistoryDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 2, 1);
  const historyStart = `${firstHistoryDate.getFullYear()}-${String(firstHistoryDate.getMonth() + 1).padStart(2, "0")}`;
  const chartFirstDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 11, 1);
  const chartStart = String(chartFirstDate.getFullYear()) + "-" + String(chartFirstDate.getMonth() + 1).padStart(2, "0");

  status("A sincronizar…");

  try {
    const [
      incomeResult,
      expenseResult,
      historyIncomeResult,
      historyExpenseResult,
      settingsResult,
      holdersResult,
      chartIncomeResult,
      chartExpenseResult
    ] = await Promise.all([
      supabaseClient
        .from(DB.incomes)
        .select("*")
        .eq("agregado_id", householdId)
        .eq(DB.month, m)
        .order(DB.created),

      supabaseClient
        .from(DB.expenses)
        .select("*")
        .eq("agregado_id", householdId)
        .eq(DB.month, m)
        .order(DB.created),

      supabaseClient
        .from(DB.incomes)
        .select("*")
        .eq("agregado_id", householdId)
        .gte(DB.month, historyStart)
        .lte(DB.month, m),

      supabaseClient
        .from(DB.expenses)
        .select("*")
        .eq("agregado_id", householdId)
        .gte(DB.month, historyStart)
        .lte(DB.month, m),

      supabaseClient
        .from(DB.settings)
        .select("*")
        .eq(DB.user, user.id)
        .maybeSingle(),

      supabaseClient
        .from(DB.incomes)
        .select(DB.holder)
        .eq("agregado_id", householdId),

      supabaseClient.from(DB.incomes).select(DB.month + "," + DB.amount).eq("agregado_id", householdId).gte(DB.month, chartStart).lte(DB.month, m),
      supabaseClient.from(DB.expenses).select(DB.month + "," + DB.amount).eq("agregado_id", householdId).gte(DB.month, chartStart).lte(DB.month, m)
    ]);

    for (const result of [
      incomeResult,
      expenseResult,
      historyIncomeResult,
      historyExpenseResult,
      settingsResult,
      holdersResult,
      chartIncomeResult,
      chartExpenseResult
    ]) {
      if (result.error) throw result.error;
    }

    const goalsResult = await supabaseClient
      .from("md_objetivos_poupanca")
      .select("*")
      .eq("agregado_id", householdId)
      .order("criado_em", { ascending: false });

    if (goalsResult.error) throw goalsResult.error;
    savingsGoals = goalsResult.data || [];

    rowsIncome = (incomeResult.data || []).map(normalizeIncome);
    rowsExpense = (expenseResult.data || []).map(normalizeExpense);
    historyIncome = (historyIncomeResult.data || []).map(normalizeIncome);
    historyExpense = (historyExpenseResult.data || []).map(normalizeExpense);
    knownIncomeHolders = [...new Set((holdersResult.data || []).map(x => String(x[DB.holder] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
    chartIncome = chartIncomeResult.data || [];
    chartExpense = chartExpenseResult.data || [];

    if (settingsResult.data) {
      settings = {
        mode: settingsResult.data[DB.mode] || "auto",
        percentages: Array.isArray(
          settingsResult.data[DB.percentages]
        )
          ? settingsResult.data[DB.percentages].map(Number)
          : [30, 25, 25, 20],
        emergencyFundCurrent: Number(settingsResult.data.fundo_emergencia || 0),
        emergencyFundMonths: Number(settingsResult.data.meses_fundo_emergencia || 6)
      };
      if (Array.isArray(settingsResult.data.categorias_despesas) && settingsResult.data.categorias_despesas.length) {
        expenseCategories = settingsResult.data.categorias_despesas.map(x => String(x).trim()).filter(Boolean).slice(0, 30);
      }
    }

    render();
    status("Sincronizado");

  } catch (e) {
    toast("Erro ao carregar: " + e.message);
    status("Erro de sincronização");
  }
}

// ============================================
// TOTAIS
// ============================================

function totals() {
  const income = rowsIncome.reduce(
    (s, x) => s + Number(x.amount || 0), 0
  );

  const expenses = rowsExpense.reduce(
    (s, x) => s + Number(x.amount || 0), 0
  );

  const essentialExpenses = rowsExpense
    .filter(x => x.essential === true)
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  const paid = rowsExpense
    .filter(x => x.paid)
    .reduce((s, x) => s + Number(x.amount || 0), 0);

  return {
    income,
    expenses,
    paid,
    essentialExpenses,
    remaining: income - expenses
  };
}

// ============================================
// APRESENTAÇÃO DOS DADOS
// ============================================

function render() {
  const t = totals();

  $("total-income").textContent = money(t.income);
  $("total-expenses").textContent = money(t.expenses);

  $("expense-detail").textContent =
    money(t.paid) + " pagas · " +
    money(t.expenses - t.paid) + " por pagar";

  $("available").textContent = money(t.remaining);
  $("income-sum-detail").textContent = money(t.income);
  $("income-count").textContent = rowsIncome.length === 1
    ? "1 registo"
    : `${rowsIncome.length} registos`;
  $("expense-sum").textContent = money(t.expenses);

  $("income-list").innerHTML = rowsIncome.map(x => {
    const date = x.created_at ? new Date(x.created_at).toLocaleDateString("pt-PT") : x.month || "";
    return `
      <details class="income-item">
        <summary class="income-item-summary">
          <span class="income-item-name">${esc(x.name || "Rendimento sem descrição")} — <span class="income-holder-inline">Titular: ${esc(x.holder || "Sem responsável")}</span></span>
          <strong>${money(Number(x.amount || 0))}</strong>
          <small>${esc(date)}</small>
          <span class="expense-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div class="income-item-details">
          <div class="income-holder">Responsável: ${esc(x.holder || "Sem responsável")}</div>
          <label>Descrição<input aria-label="Descrição do rendimento" data-kind="income" data-id="${x.id}" data-field="name" value="${esc(x.name)}"></label>
          <label>Valor (€)<input class="amount" aria-label="Valor" type="number" min="0" step="0.01" data-kind="income" data-id="${x.id}" data-field="amount" value="${Number(x.amount)}"></label>
          <button type="button" class="delete-income" data-delete="income" data-id="${x.id}" aria-label="Apagar rendimento">Apagar rendimento</button>
        </div>
      </details>`;
  }).join("") ||
    '<p class="muted">Ainda não adicionaste rendimentos.</p>';

  renderIncomeHolderOptions();
  renderExpenseFilters();
  const visibleExpenses = rowsExpense.filter(x => {
    const categoryMatch = !$("expense-filter-category").value || x.category === $("expense-filter-category").value;
    const statusMatch = !$("expense-filter-status").value || ($("expense-filter-status").value === "paid" ? x.paid : !x.paid);
    return categoryMatch && statusMatch;
  });
  $("expense-list").innerHTML = visibleExpenses.map(x => {
    const date = x.due_date || (x.created_at ? String(x.created_at).slice(0, 10) : "");
    const dateLabel = date ? new Date(date + "T12:00:00").toLocaleDateString("pt-PT") : "Sem data";
    return `
      <details class="expense-item">
        <summary class="expense-item-summary">
          <span class="expense-item-name">${esc(x.name || "Despesa sem descrição")}</span>
          <strong>${money(Number(x.amount || 0))}</strong>
          <small>${dateLabel}</small>
          <span class="expense-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div class="expense-item-details">
          <label>Descrição<input aria-label="Descrição da despesa" data-kind="expense" data-id="${x.id}" data-field="name" value="${esc(x.name)}"></label>
          <label>Valor (€)<input class="amount" aria-label="Valor" type="number" min="0" step="0.01" data-kind="expense" data-id="${x.id}" data-field="amount" value="${Number(x.amount)}"></label>
          <label>Categoria<select aria-label="Categoria" data-kind="expense" data-id="${x.id}" data-field="category">${[...new Set([...expenseCategories, ...rowsExpense.map(e => String(e.category || "").trim()).filter(Boolean)])].map(c => `<option value="${esc(c)}" ${x.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
          <label>Responsável<input aria-label="Quem realizou ou pagou" placeholder="Responsável" data-kind="expense" data-id="${x.id}" data-field="responsible" value="${esc(x.responsible)}"></label>
          <label>Data de vencimento<input aria-label="Data de vencimento" type="date" data-kind="expense" data-id="${x.id}" data-field="due" value="${esc(x.due_date || "")}"></label>
          <label>Classificação<select aria-label="Classificação da despesa" data-kind="expense" data-id="${x.id}" data-field="essential"><option value="" ${x.essential == null ? "selected" : ""}>Por classificar</option><option value="true" ${x.essential === true ? "selected" : ""}>Essencial</option><option value="false" ${x.essential === false ? "selected" : ""}>Não essencial</option></select></label>
          <label class="paid-toggle"><input type="checkbox" data-paid="${x.id}" ${x.paid ? "checked" : ""}>${x.paid ? "Paga" : "Por pagar"}</label>
          <button type="button" class="delete-expense" data-delete="expense" data-id="${x.id}" aria-label="Apagar despesa">Apagar despesa</button>
        </div>
      </details>`;
  }).join("") || (rowsExpense.length ? '<p class="muted">Não existem despesas com estes filtros.</p>' : '<p class="muted">Ainda não adicionaste despesas.</p>');
  renderExpenseCategoryTotals();

  renderSavingsGoals();

  renderMonthlyChart();
  renderExpenseCategoryChart();
  renderEmergencyFund(t);
  renderInvestmentRecommendation();
  renderAllocation();
}


function renderExpenseCategoryTotals() {
  const container = $("expense-category-totals");
  if (!container) return;

  const sums = new Map();
  rowsExpense.forEach(expense => {
    const category = String(expense.category || "Sem categoria").trim() || "Sem categoria";
    sums.set(category, (sums.get(category) || 0) + Number(expense.amount || 0));
  });

  const categories = [...expenseCategories, ...[...sums.keys()].filter(c => !expenseCategories.includes(c))];
  const populated = categories.filter(category => (sums.get(category) || 0) > 0);
  container.innerHTML = populated.length
    ? populated.map(category => `
        <div class="category-total-row">
          <span>${esc(category)}</span>
          <strong>${money(sums.get(category) || 0)}</strong>
        </div>
      `).join("")
    : '<p class="muted compact">Ainda não existem despesas por categoria neste mês.</p>';
}

function renderExpenseFilters() {
  const el = $("expense-filter-category");
  if (!el) return;
  const selected = el.value;
  const categories = [...new Set([...expenseCategories, ...rowsExpense.map(x => String(x.category || "").trim()).filter(Boolean)])];
  el.innerHTML = '<option value="">Todas as categorias</option>' + categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  el.value = categories.includes(selected) ? selected : "";
}

function renderEmergencyFund(t = totals()) {
  const target = t.essentialExpenses * Number(settings.emergencyFundMonths || 6);
  const current = Math.max(0, Number(settings.emergencyFundCurrent || 0));
  const progress = target > 0 ? Math.min(100, current / target * 100) : 0;
  $("essential-monthly").textContent = money(t.essentialExpenses);
  $("emergency-target").textContent = money(target);
  $("emergency-current").value = current.toFixed(2);
  $("emergency-months").value = String(settings.emergencyFundMonths || 6);
  $("emergency-progress").textContent = target > 0
    ? `${progress.toFixed(0)}% concluído · faltam ${money(Math.max(0, target - current))}`
    : "Classifica as despesas essenciais para calcular a meta.";
  $("emergency-summary-progress").textContent = target > 0
    ? `${money(current)} guardados · ${progress.toFixed(0)}% concluído`
    : "Classifica as despesas essenciais para calcular a meta.";
  $("emergency-progress-bar").style.width = `${progress}%`;
}

// ============================================
// RECOMENDAÇÃO PRUDENTE DE INVESTIMENTO
// Usa os últimos 3 meses até ao mês selecionado.
// Não grava investimentos nem executa aplicações financeiras.
// ============================================

function renderInvestmentRecommendation() {
  const selected = $("month").value || monthNow();
  const [year, month] = selected.split("-").map(Number);
  const months = [];
  for (let offset = 2; offset >= 0; offset--) {
    const d = new Date(year, month - 1 - offset, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }

  const monthsWithData = months.filter(m =>
    historyIncome.some(x => x.month === m) || historyExpense.some(x => x.month === m)
  );
  const divisor = monthsWithData.length;
  // Considera apenas os três meses do período selecionado.
  const periodIncome = historyIncome.filter(x => months.includes(x.month));
  const periodExpense = historyExpense.filter(x => months.includes(x.month));
  const incomeSum = periodIncome.reduce((sum, x) => sum + Number(x.amount || 0), 0);
  const expenseSum = periodExpense.reduce((sum, x) => sum + Number(x.amount || 0), 0);
  // Para segurança, despesas por classificar também contam como essenciais.
  const essentialSum = periodExpense
    .filter(x => x.essential !== false)
    .reduce((sum, x) => sum + Number(x.amount || 0), 0);

  const averageIncome = divisor ? incomeSum / divisor : 0;
  const averageExpenses = divisor ? expenseSum / divisor : 0;
  const averageEssential = divisor ? essentialSum / divisor : 0;
  const averageSurplus = averageIncome - averageExpenses;
  const target = averageEssential * Number(settings.emergencyFundMonths || 6);
  const currentFund = Math.max(0, Number(settings.emergencyFundCurrent || 0));
  const fundGap = Math.max(0, target - currentFund);

  let recommendation = 0;
  let reserve = Math.max(0, averageSurplus) * 0.20;
  let monthlyEmergency = 0;
  let message = "";
  let detail = "";

  if (divisor < 2) {
    message = "Ainda não há histórico suficiente.";
    detail = "Regista pelo menos dois meses completos de rendimentos e despesas para obter uma recomendação prudente.";
  } else if (averageSurplus <= 0) {
    message = "Recomendação atual: 0 € por mês.";
    detail = "A média das despesas é igual ou superior à média dos rendimentos. Primeiro é importante recuperar margem no orçamento.";
  } else if (fundGap > 0) {
    message = "Recomendação atual: 0 € por mês para investimentos.";
    monthlyEmergency = Math.min(averageSurplus * 0.50, fundGap / 12);
    const monthsToTarget = monthlyEmergency > 0 ? Math.ceil(fundGap / monthlyEmergency) : 0;
    detail = `O fundo é calculado com base na média de despesas essenciais dos últimos ${divisor} meses (${money(averageEssential)} por mês), multiplicada por ${Number(settings.emergencyFundMonths || 6)} meses. Meta: ${money(target)}. Já guardado: ${money(currentFund)}. Faltam ${money(fundGap)}. Como orientação prudente, poderás reservar até ${money(monthlyEmergency)} por mês; mantendo esse ritmo, atingirias a meta em cerca de ${monthsToTarget} meses. Enquanto a meta não estiver completa, a recomendação para investimentos mantém-se em 0 €. Esta é uma estimativa, não uma obrigação.`;
  } else {
    recommendation = Math.max(0, (averageSurplus - reserve) * 0.50);
    message = `Investimento mensal recomendado: ${money(recommendation)}.`;
    detail = `Meta do fundo: ${money(target)} (${Number(settings.emergencyFundMonths || 6)} meses de despesas essenciais médias). Já guardado: ${money(currentFund)}. Meta atingida: não falta valor para completar o fundo. Cálculo conservador do investimento: saldo médio mensal de ${money(averageSurplus)}, reserva de segurança de ${money(reserve)} e metade do valor restante como limite. Não é uma ordem para investir.`;
  }

  $("investment-recommended").textContent = money(recommendation);
  $("investment-summary").textContent = message;
  $("investment-detail").textContent = detail;
  $("investment-fund-target").textContent = money(target);
  $("investment-fund-current").textContent = money(currentFund);
  $("investment-fund-gap").textContent = money(fundGap);
  $("investment-monthly-emergency").textContent = money(monthlyEmergency);
  $("investment-fund-time").textContent = fundGap <= 0
    ? "Meta atingida"
    : monthlyEmergency > 0
      ? `Cerca de ${Math.ceil(fundGap / monthlyEmergency)} meses`
      : "A calcular após haver saldo disponível";
  $("investment-average-income").textContent = money(averageIncome);
  $("investment-average-expenses").textContent = money(averageExpenses);
  $("investment-average-surplus").textContent = money(averageSurplus);
  $("investment-history").textContent = divisor === 1 ? "1 mês com registos" : `${divisor} meses com registos`;
}


function renderExpenseCategoryChart() {
  const host = $("expense-category-chart");
  if (!host) return;

  const sums = new Map();
  rowsExpense.forEach(expense => {
    const category = String(expense.category || "Sem categoria").trim() || "Sem categoria";
    sums.set(category, (sums.get(category) || 0) + Number(expense.amount || 0));
  });

  const items = [...sums.entries()]
    .filter(([, amount]) => amount > 0)
    .sort((a, b) => b[1] - a[1]);
  const total = items.reduce((sum, item) => sum + item[1], 0);

  if (!items.length || total <= 0) {
    host.innerHTML = '<p class="muted compact">Ainda não existem despesas registadas neste mês.</p>';
    return;
  }

  host.innerHTML = '<div class="category-chart-total"><span>Total de despesas</span><strong>' + money(total) + '</strong></div>' +
    '<div class="category-chart-list">' + items.map(([category, amount]) => {
      const percent = amount / total * 100;
      return '<div class="category-chart-item"><div class="category-chart-heading"><span>' + esc(category) + '</span><strong>' + money(amount) + ' <small>' + percent.toFixed(1).replace(".", ",") + '%</small></strong></div><div class="category-chart-track"><i style="width:' + percent.toFixed(2) + '%"></i></div></div>';
    }).join("") + '</div><p class="chart-note">Valores relativos às despesas do mês selecionado.</p>';
}

function renderMonthlyChart() {
  const host = $("monthly-chart");
  if (!host) return;
  const selected = $("month").value || monthNow();
  const p = selected.split("-").map(Number);
  const months = [];
  for (let offset = 11; offset >= 0; offset--) {
    const d = new Date(p[0], p[1] - 1 - offset, 1);
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    const label = d.toLocaleDateString("pt-PT", {month:"short"}).replace(".", "");
    const income = chartIncome.filter(x => x[DB.month] === key).reduce((s,x) => s + Number(x[DB.amount] || 0), 0);
    const expense = chartExpense.filter(x => x[DB.month] === key).reduce((s,x) => s + Number(x[DB.amount] || 0), 0);
    months.push({label,income,expense,balance:income-expense});
  }
  if (!months.some(x => x.income || x.expense)) { host.innerHTML = '<p class="muted compact">Ainda não existem registos para apresentar o gráfico.</p>'; return; }
  const max = Math.max(1, ...months.flatMap(x => [x.income,x.expense]));
  const bars = months.map(x => {
    const balanceLabel = (x.balance > 0 ? "+" : x.balance < 0 ? "−" : "") + money(Math.abs(x.balance));
    const balanceClass = x.balance > 0 ? "positive" : x.balance < 0 ? "negative" : "neutral";
    return '<div class="month-bars" title="'+esc(x.label)+': rendimentos '+money(x.income)+', despesas '+money(x.expense)+', saldo '+balanceLabel+'"><div class="bar-pair"><i class="chart-bar income-bar" style="height:'+ (x.income ? Math.max(3,x.income/max*100) : 0) +'%"></i><i class="chart-bar expense-bar" style="height:'+ (x.expense ? Math.max(3,x.expense/max*100) : 0) +'%"></i></div><small>'+esc(x.label)+'</small><span class="monthly-balance '+balanceClass+'">'+balanceLabel+'</span></div>';
  }).join("");
  host.innerHTML = '<div class="chart-legend"><span><i class="income-legend"></i>Rendimentos</span><span><i class="expense-legend"></i>Despesas</span></div><div class="monthly-bars">'+bars+'</div><p class="chart-note">Saldo mensal = rendimentos − despesas. Últimos 12 meses até '+esc(selected)+'. Os valores do saldo aparecem por baixo de cada mês.</p>';
}

// ============================================
// OBJETIVOS DE POUPANÇA
// ============================================

function renderSavingsGoalsChart() {
  const host = $("savings-goals-chart");
  if (!host) return;

  const items = savingsGoals
    .map(goal => ({
      name: String(goal.nome || "Objetivo sem nome"),
      current: Math.max(0, Number(goal.valor_atual || 0)),
      target: Math.max(0, Number(goal.valor_objetivo || 0))
    }))
    .filter(goal => goal.current > 0)
    .sort((a, b) => b.current - a.current);

  const total = items.reduce((sum, goal) => sum + goal.current, 0);
  if (!items.length || total <= 0) {
    host.innerHTML = '<p class="muted compact">Ainda não existem valores poupados nos objetivos.</p>';
    return;
  }

  host.innerHTML = '<div class="savings-chart-total"><span>Total nos objetivos</span><strong>' + money(total) + '</strong></div>' +
    '<div class="savings-chart-list">' + items.map(goal => {
      const share = goal.current / total * 100;
      const progress = goal.target > 0 ? Math.min(100, goal.current / goal.target * 100) : 0;
      return '<div class="savings-chart-item"><div class="savings-chart-heading"><span>' + esc(goal.name) + '</span><strong>' + money(goal.current) + ' <small>' + share.toFixed(1).replace(".", ",") + '% do total</small></strong></div><div class="savings-chart-track"><i style="width:' + share.toFixed(2) + '%"></i></div><small class="savings-chart-progress">Meta: ' + money(goal.target) + ' · ' + progress.toFixed(0) + '% concluído</small></div>';
    }).join("") + '</div><p class="chart-note">Mostra os valores atuais dos objetivos. O histórico de evolução será acompanhado à medida que forem guardadas atualizações.</p>';
}

function renderSavingsGoals() {
  const list = $("savings-goals-list");
  if (!list) return;
  const totalSaved = savingsGoals.reduce((sum, goal) => sum + Number(goal.valor_atual || 0), 0);
  $("goals-total-progress").textContent = money(totalSaved);

  if (!savingsGoals.length) {
    list.innerHTML = '<p class="muted compact">Ainda não criaste objetivos de poupança.</p>';
    return;
  }

  list.innerHTML = savingsGoals.map(goal => {
    const target = Number(goal.valor_objetivo || 0);
    const current = Number(goal.valor_atual || 0);
    const progress = target > 0 ? Math.min(100, current / target * 100) : 0;
    const date = goal.data_limite
      ? new Date(goal.data_limite + "T12:00:00").toLocaleDateString("pt-PT")
      : "Sem data definida";
    return `
      <article class="savings-goal ${goal.concluido ? "completed" : ""}">
        <div class="goal-heading">
          <div><strong>${esc(goal.nome)}</strong><small>${date}</small></div>
          <span>${progress.toFixed(0)}%</span>
        </div>
        <div class="goal-progress-track"><i style="width:${progress}%"></i></div>
        <div class="goal-values"><span>${money(current)} poupados</span><strong>Meta: ${money(target)}</strong></div>
        <div class="goal-actions">
          <label>Valor já poupado (€)<input type="number" min="0" step="0.01" data-goal-amount="${goal.id}" value="${current.toFixed(2)}"></label>
          <button type="button" class="goal-complete" data-goal-complete="${goal.id}">${goal.concluido ? "Reabrir objetivo" : "Concluir objetivo"}</button>
          <button type="button" class="goal-delete" data-goal-delete="${goal.id}">Apagar</button>
        </div>
      </article>`;
  }).join("");
}

async function refreshSavingsGoals() {
  const { data, error } = await supabaseClient
    .from("md_objetivos_poupanca")
    .select("*")
    .eq("agregado_id", householdId)
    .order("criado_em", { ascending: false });
  if (error) throw error;
  savingsGoals = data || [];
  renderSavingsGoals();
}

$("goal-form").addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("goal-name").value.trim();
  const target = Number($("goal-target").value);
  const current = Number($("goal-current").value || 0);
  if (!name || !Number.isFinite(target) || target <= 0 || !Number.isFinite(current) || current < 0) {
    toast("Confirma o nome e os valores do objetivo.");
    return;
  }
  const { error } = await supabaseClient.from("md_objetivos_poupanca").insert({
    nome: name,
    valor_objetivo: target,
    valor_atual: current,
    data_limite: $("goal-date").value || null,
    concluido: current >= target
  });
  if (error) {
    toast("Não foi possível criar o objetivo: " + error.message);
    return;
  }
  $("goal-form").reset();
  $("goal-current").value = "0";
  await refreshSavingsGoals();
  toast("Objetivo de poupança criado.");
});

document.addEventListener("change", async event => {
  const input = event.target.closest("[data-goal-amount]");
  if (!input) return;
  const value = Number(input.value);
  if (!Number.isFinite(value) || value < 0) {
    toast("Introduz um valor igual ou superior a zero.");
    await refreshSavingsGoals();
    return;
  }
  const goal = savingsGoals.find(item => item.id === input.dataset.goalAmount);
  const { error } = await supabaseClient.from("md_objetivos_poupanca")
    .update({ valor_atual: value, concluido: goal ? value >= Number(goal.valor_objetivo) : false, atualizado_em: new Date().toISOString() })
    .eq("id", input.dataset.goalAmount);
  if (error) toast("Não foi possível atualizar: " + error.message);
  else await refreshSavingsGoals();
});

document.addEventListener("click", async event => {
  const complete = event.target.closest("[data-goal-complete]");
  const remove = event.target.closest("[data-goal-delete]");
  if (complete) {
    const goal = savingsGoals.find(item => item.id === complete.dataset.goalComplete);
    if (!goal) return;
    const { error } = await supabaseClient.from("md_objetivos_poupanca")
      .update({ concluido: !goal.concluido, atualizado_em: new Date().toISOString() })
      .eq("id", goal.id);
    if (error) toast("Não foi possível atualizar: " + error.message);
    else await refreshSavingsGoals();
  }
  if (remove) {
    if (!confirm("Queres mesmo apagar este objetivo?")) return;
    const { error } = await supabaseClient.from("md_objetivos_poupanca")
      .delete().eq("id", remove.dataset.goalDelete);
    if (error) toast("Não foi possível apagar: " + error.message);
    else {
      await refreshSavingsGoals();
      toast("Objetivo apagado.");
    }
  }
});

// ============================================
// DISTRIBUIÇÃO DO DINHEIRO
// ============================================

function renderAllocation() {
  const t = totals();

  const p = settings.mode === "auto"
    ? [30, 25, 25, 20]
    : settings.percentages;

  const names = [
    "Poupança",
    "Investimentos",
    "Fundo de emergência",
    "Dinheiro livre"
  ];

  const sum = p.reduce(
    (a, b) => a + Number(b || 0), 0
  );

  $("auto-mode").classList.toggle(
    "selected",
    settings.mode === "auto"
  );

  $("manual-mode").classList.toggle(
    "selected",
    settings.mode === "manual"
  );

  $("allocation-list").innerHTML = names.map((name, i) => `
    <div class="allocation-row">
      <label>
        ${name}
        <strong>
          ${money(Math.max(0, t.remaining) * p[i] / 100)}
        </strong>
      </label>

      ${settings.mode === "manual"
        ? `<input
             type="number"
             min="0"
             max="100"
             step="1"
             data-pct="${i}"
             value="${p[i]}">`
        : `<strong style="text-align:right">${p[i]}%</strong>`}

      <div class="sub">
        <i style="width:${Math.max(0, Math.min(100, p[i]))}%"></i>
      </div>
    </div>
  `).join("");

  $("allocation-total").textContent = sum + "%";

  $("allocation-total").style.color =
    sum === 100 ? "#b8f36b" : "#ff9b9b";

  $("unallocated").textContent =
    money(Math.max(0, t.remaining) * (100 - sum) / 100);

  $("allocation-warning").textContent =
    t.remaining < 0
      ? "As despesas excedem os rendimentos. Não há saldo para distribuir."
      : sum === 100
        ? "O saldo disponível está totalmente distribuído."
        : sum < 100
          ? "Ainda existe uma parte do saldo por atribuir."
          : "A distribuição ultrapassa o saldo disponível.";
}

// ============================================
// TITULAR DO RENDIMENTO
// ============================================

function ensureHolderField() {
  if ($("entry-holder")) return;

  const nameInput = $("entry-name");
  const wrap = document.createElement("label");
  wrap.id = "holder-wrap";
  wrap.innerHTML = `
    Nome da pessoa
    <input id="entry-holder" name="titular" type="text"
      list="income-holder-options" placeholder="Ex.: Paulo"
      autocomplete="off" required>
    <datalist id="income-holder-options"></datalist>
    <small class="muted">Os nomes utilizados ficam guardados e aparecem como sugestões nos próximos registos.</small>
  `;

  nameInput.parentElement.insertAdjacentElement("afterend", wrap);
}

function renderIncomeHolderOptions() {
  const list = $("income-holder-options");
  if (!list) return;
  const names = [...new Set([
    ...knownIncomeHolders,
    ...rowsIncome.map(x => String(x.holder || "").trim())
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt"));
  list.innerHTML = names.map(name => `<option value="${esc(name)}"></option>`).join("");
}

// ============================================
// ADICIONAR RECEITAS E DESPESAS
// ============================================

async function addEntry(type, name, amount, due, essential, category, responsible) {
  if (!user) return;

  const numericAmount = Number(amount);

  if (
    !name.trim() ||
    !Number.isFinite(numericAmount) ||
    numericAmount < 0
  ) {
    toast("Confirma a descrição e o valor.");
    return;
  }

  const payload = {
    [DB.user]: user.id,
    agregado_id: householdId,
    [DB.month]: $("month").value || monthNow(),
    [DB.name]: name.trim(),
    [DB.amount]: numericAmount
  };

  if (type === "income") {
    const holder = $("entry-holder")?.value.trim();
    if (!holder) {
      toast("Indica o nome da pessoa a quem pertence o rendimento.");
      return;
    }
    payload[DB.holder] = holder;
  } else {
    payload[DB.paid] = false;
    payload[DB.due] = due || null;
    payload.essencial = essential === "true" ? true : essential === "false" ? false : null;
    payload.categoria = category || "Outros";
    payload.responsavel = (responsible || "").trim() || null;
  }

  const table = type === "income"
    ? DB.incomes
    : DB.expenses;

  const { error } = await supabaseClient
    .from(table)
    .insert(payload);

  if (error) {
    toast("Não foi possível guardar: " + error.message);
  } else {
    await loadMonth();
  }
}

// ============================================
// ATUALIZAR REGISTOS
// ============================================

async function updateEntry(type, id, field, value) {
  const table = type === "income"
    ? DB.incomes
    : DB.expenses;

  const column = field === "name"
    ? DB.name
    : field === "essential" ? "essencial"
      : field === "category" ? "categoria"
      : field === "responsible" ? "responsavel"
      : field === "due" ? DB.due
      : DB.amount;

  const patch = {
    [column]: field === "amount"
      ? Number(value)
      : field === "essential" ? (value === "" ? null : value === "true")
      : field === "responsible" ? (value.trim() || null)
      : field === "due" ? (value || null)
      : value
  };

  const { error } = await supabaseClient
    .from(table)
    .update(patch)
    .eq("id", id);

  if (error) {
    toast("Não foi possível atualizar: " + error.message);
  } else {
    await loadMonth();
  }
}

// ============================================
// APAGAR REGISTOS
// ============================================

async function deleteEntry(type, id) {
  const table = type === "income"
    ? DB.incomes
    : DB.expenses;

  const { error } = await supabaseClient
    .from(table)
    .delete()
    .eq("id", id);

  if (error) {
    toast("Não foi possível apagar: " + error.message);
  } else {
    await loadMonth();
  }
}

// ============================================
// GUARDAR DEFINIÇÕES
// ============================================

async function saveSettings() {
  const p = settings.mode === "auto"
    ? [30, 25, 25, 20]
    : settings.percentages;

  const payload = {
    [DB.user]: user.id,
    agregado_id: householdId,
    [DB.mode]: settings.mode,
    [DB.percentages]: p,
    fundo_emergencia: Math.max(0, Number(settings.emergencyFundCurrent || 0)),
    meses_fundo_emergencia: Number(settings.emergencyFundMonths || 6),
    categorias_despesas: expenseCategories,
    [DB.updated]: new Date().toISOString()
  };

  const { error } = await supabaseClient
    .from(DB.settings)
    .upsert(payload, {
      onConflict: DB.user
    });

  if (error) {
    toast("Não foi possível guardar: " + error.message);
  } else {
    toast("Distribuição guardada e sincronizada");
  }
}

// ============================================
// JANELA DE NOVO REGISTO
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
  if ($("essential-wrap")) $("entry-essential").value = "true";

  $("due-wrap").classList.toggle(
    "hidden",
    type !== "expense"
  );
  $("essential-wrap").classList.toggle("hidden", type !== "expense");
  $("category-wrap").classList.toggle("hidden", type !== "expense");
  $("responsible-wrap").classList.toggle("hidden", type !== "expense");
  const categories = [...new Set([...expenseCategories, ...rowsExpense.map(x => String(x.category || "").trim()).filter(Boolean)])];
  $("entry-category").innerHTML = categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("") + '<option value="__outro__">Outro</option>';
  $("entry-category").value = categories[0] || "";
  $("entry-custom-category").value = "";
  $("custom-category-wrap").classList.add("hidden");

  ensureHolderField();

  $("holder-wrap").classList.toggle(
    "hidden",
    type !== "income"
  );

  if (type === "income") {
    $("entry-holder").value = "";
    renderIncomeHolderOptions();
  }

  $("entry-dialog").showModal();
}


/* ============================================
   PESQUISA E CARTEIRA DE INVESTIMENTOS
   Pesquisa de ETFs europeus via ETF Market.
   ============================================ */
async function searchInvestmentMarket(query) {
  const cleanQuery = query.trim();
  const normalize = value => String(value || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  const normalized = normalize(cleanQuery);
  const words = normalized.split(/\s+/).filter(w => w.length >= 2 && !["the","and","fund","class","acc","inc"].includes(w));
  const found = new Map();
  const currencyForListing = (currency, symbol, exchange) => {
    const raw=String(currency||"").trim().toUpperCase();
    const valid=/^[A-Z]{3}$/.test(raw);
    if(valid)return raw;
    const suffix=String(symbol||"").toUpperCase().match(/\\.([A-Z]{1,3})$/)?.[1]||"";
    const suffixMap={DE:"EUR",F:"EUR",PA:"EUR",AS:"EUR",MI:"EUR",BR:"EUR",LS:"EUR",L:"GBP",SW:"CHF",TO:"CAD",V:"CAD",AX:"AUD",HK:"HKD",T:"JPY",NS:"INR",BO:"INR",KS:"KRW",KQ:"KRW",SI:"SGD"};
    if(suffixMap[suffix])return suffixMap[suffix];
    const ex=String(exchange||"").toUpperCase();
    const exchangeMap={NYQ:"USD",NMS:"USD",NGM:"USD",NCM:"USD",NASDAQ:"USD",NYSE:"USD",GER:"EUR",XETRA:"EUR",PAR:"EUR",MIL:"EUR",AMS:"EUR",BRU:"EUR",LSE:"GBP",LON:"GBP",SWX:"CHF",TOR:"CAD",ASX:"AUD",HKG:"HKD",TYO:"JPY"};
    return exchangeMap[ex]||"";
  };
  const typeMap = {EQUITY:"Ação",ETF:"ETF",MUTUALFUND:"Fundo de investimento",INDEX:"Índice",CRYPTOCURRENCY:"Criptomoeda",CURRENCY:"Moeda",FUTURE:"Futuro",OPTION:"Opção"};
  const add = (item, priority=0) => {
    const key=[item.ticker||"",item.exchange||"",item.currency||"",item.isin||item.name||""].join("|").toUpperCase();
    if(!key)return;
    const old=found.get(key);
    if(!old||priority>(old._priority||0))found.set(key,{...item,_priority:priority});
  };
  const parseYahoo = payload => (payload.quotes||[]).forEach(q=>{
    const qt=String(q.quoteType||"").toUpperCase();
    if(!typeMap[qt])return;
    const name=q.longname||q.shortname||q.symbol||"";
    const hay=normalize([name,q.symbol,q.isin,q.exchDisp].join(" "));
    const matches=words.filter(w=>hay.includes(w)).length;
    if(words.length>=2&&matches<Math.min(words.length,2))return;
    add({name,isin:q.isin||"",ticker:q.symbol||"",exchange:q.exchDisp||q.exchange||"",currency:currencyForListing(q.currency,q.symbol,q.exchange||q.exchDisp),issuer:q.issuer||"",type:typeMap[qt],source:"Yahoo Finance",sourceUrl:"https://finance.yahoo.com/quote/"+encodeURIComponent(q.symbol||"")},matches+(qt==="MUTUALFUND"?3:0));
  });
  // Fontes gratuitas; o proxy público serve apenas de ponte quando o navegador
  // bloqueia o acesso direto ao Yahoo Finance por CORS.
  let errors=[];
  const yahooUrl="https://query1.finance.yahoo.com/v1/finance/search?q="+encodeURIComponent(cleanQuery)+"&quotesCount=30&newsCount=0&enableFuzzyQuery=true";
  for(const url of [yahooUrl,"https://api.allorigins.win/raw?url="+encodeURIComponent(yahooUrl)]) {
    try {
      const response=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000)});
      if(!response.ok)throw new Error("Fonte de pesquisa respondeu "+response.status);
      const payload=await response.json();
      parseYahoo(payload);
      if(found.size)break;
    } catch(e){errors.push(e.message);}
  }
  // Catálogo ETF Market: complemento quando estiver acessível.
  try {
    const response=await fetch("https://etf.market/v1/search?q="+encodeURIComponent(cleanQuery),{headers:{Accept:"application/json"},signal:AbortSignal.timeout(9000)});
    if(response.ok){
      const payload=await response.json();
      const rows=Array.isArray(payload)?payload:(payload.results||payload.etfs||payload.funds||payload.items||payload.data?.results||payload.data?.etfs||payload.data?.funds||(Array.isArray(payload.data)?payload.data:[]));
      (Array.isArray(rows)?rows:[]).forEach(item=>{
        const facts=Object.fromEntries((Array.isArray(item.facts)?item.facts:[]).map(f=>[f.key,f.value]));
        const listing=item.listing||item.listings?.[0]||{};
        const name=item.name||facts.name||item.fund_name||item.title||"";
        const hay=normalize([name,item.isin,item.ticker,item.symbol,item.issuer,facts.issuer].join(" "));
        const matches=words.filter(w=>hay.includes(w)).length;
        if(words.length&&matches<Math.min(words.length,2))return;
        add({name,isin:item.isin||facts.isin||"",ticker:item.ticker||item.symbol||listing.ticker||listing.symbol||"",exchange:item.exchange||listing.exchange||"",currency:currencyForListing(item.currency||facts.currency||listing.currency,item.symbol||item.ticker||listing.symbol||listing.ticker,item.exchange||listing.exchange),issuer:item.issuer||facts.issuer||"",type:"ETF",source:"ETF Market",sourceUrl:item.url||""},matches+1);
      });
    }
  } catch(e){errors.push(e.message);}
  // Registos conhecidos como rede de segurança para instrumentos populares
  // que as fontes externas por vezes não devolvem.
  const known=[
    {name:"Vanguard S&P 500 UCITS ETF (USD) Accumulating",isin:"IE00BFMXXD54",ticker:"VUAA.DE",exchange:"Xetra (Alemanha)",currency:"EUR",issuer:"Vanguard",type:"ETF",source:"Catálogo de referência"},
    {name:"Fidelity Funds - Global Technology Fund A-ACC-USD",isin:"LU0099574567",ticker:"",exchange:"Luxemburgo",currency:"USD",issuer:"Fidelity International",type:"Fundo de investimento",source:"Catálogo de referência"}
  ];
  known.forEach(item=>{
    const hay=normalize([item.name,item.isin,item.ticker,item.issuer].join(" "));
    const matches=words.filter(w=>hay.includes(w)).length;
    if(matches>=Math.min(words.length,2))add(item,matches+4);
  });
  if(!found.size)throw new Error("As fontes gratuitas não responderam. Tenta novamente ou pesquisa pelo ticker/ISIN.");
  return [...found.values()].sort((a,b)=>(b._priority||0)-(a._priority||0)).map(({_priority,...item})=>item).slice(0,25);
}

function renderInvestmentSearchResults() {
  const container = $("investment-search-results");
  if (!container) return;
  if (!investmentSearchResults.length) {
    container.innerHTML = "";
    return;
  }
  container.innerHTML = investmentSearchResults.map((item, index) => `
    <article class="investment-result">
      <div class="investment-result-main">
        <strong>${esc(item.name)}</strong>
        <small>${esc([item.ticker, item.isin, item.exchange].filter(Boolean).join(" · "))}</small>
        <small>${esc([item.type || "Investimento", item.issuer || ""].filter(Boolean).join(" · "))}${item.dataDate ? " · Dados de " + esc(item.dataDate) : ""}</small>
        <span class="investment-result-currency">${item.currency ? "Moeda de negociação" : "Moeda não confirmada"}: <strong>${esc(item.currency || "—")}</strong>${item.currency ? " · " + esc(({EUR:"€",USD:"$",GBP:"£",CHF:"CHF",CAD:"C$",AUD:"A$",JPY:"¥",HKD:"HK$",INR:"₹",SGD:"S$",KRW:"₩"})[item.currency] || item.currency) : ""}</span>
        ${!item.currency ? '<label class="investment-currency-choice">Seleciona a moeda<select data-investment-currency="'+index+'"><option value="">Escolher moeda…</option><option>EUR</option><option>USD</option><option>GBP</option><option>CHF</option><option>CAD</option><option>AUD</option><option>JPY</option><option>HKD</option></select></label>' : ""}
      </div>
      <button type="button" class="small" data-add-investment="${index}">Adicionar</button>
    </article>
  `).join("");
}

// Cotações atuais via Yahoo Finance (gratuito, sem chave API).
async function fetchInvestmentQuote(symbol, force=false) {
  const key=String(symbol||"").trim();
  if(!key) return {error:"Sem ticker disponível"};
  const cached=investmentQuoteCache.get(key);
  if(!force && cached && Date.now()-cached.fetchedAt<5*60*1000) return cached;
  const endpoint="https://query1.finance.yahoo.com/v8/finance/chart/"+encodeURIComponent(key)+"?range=1d&interval=1m";
  let lastError="Fonte de cotações indisponível";
  for(const url of [endpoint,"https://api.allorigins.win/raw?url="+encodeURIComponent(endpoint)]) {
    try {
      const response=await fetch(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000)});
      if(!response.ok) throw new Error("Resposta "+response.status);
      const payload=await response.json();
      const result=payload.chart?.result?.[0];
      const price=Number(result?.meta?.regularMarketPrice);
      if(!result || !Number.isFinite(price) || price<=0) throw new Error("Cotação não encontrada");
      const quote={price,currency:result.meta.currency||"",previousClose:Number(result.meta.chartPreviousClose||result.meta.previousClose||0),marketTime:result.meta.regularMarketTime||null,fetchedAt:Date.now()};
      investmentQuoteCache.set(key,quote);
      return quote;
    } catch(error) { lastError=error.message||lastError; }
  }
  return {error:lastError};
}

const investmentNumber = value => new Intl.NumberFormat("pt-PT",{minimumFractionDigits:2,maximumFractionDigits:4}).format(value);
async function refreshInvestments(forceQuotes=false) {
  if (!supabaseClient || !householdId) return;
  const { data, error } = await supabaseClient.from("md_investimentos")
    .select("*").eq("agregado_id", householdId).eq("ativo", true)
    .order("criado_em", { ascending: false });
  if (error) throw error;
  const rows = data || [];
  const quotes = await Promise.all(rows.map(item => fetchInvestmentQuote(item.ticker || item.simbolo_fornecedor, forceQuotes)));
  let movements = [];
  let movementError = null;
  try {
    const result = await supabaseClient.from("md_movimentos_investimento")
      .select("*").eq("agregado_id", householdId);
    if (result.error) throw result.error;
    movements = result.data || [];
  } catch (e) {
    movementError = e;
  }

  $("portfolio-count").textContent = rows.length === 1 ? "1 investimento" : rows.length + " investimentos";
  $("portfolio-summary").textContent = rows.length
    ? "Regista as compras para acompanhar unidades, preço médio e valorização."
    : "Pesquisa ações, ETFs e fundos para começares a tua carteira.";

  $("investment-list").innerHTML = rows.length ? rows.map(item => {
    const buys = movements.filter(m => String(m.investimento_id) === String(item.id) && String(m.tipo || "compra").toLowerCase() === "compra");
    const units = buys.reduce((sum, m) => sum + Number(m.unidades || 0), 0);
    const invested = buys.reduce((sum, m) => sum + Number(m.montante || 0), 0);
    const average = units > 0 ? invested / units : 0;
    const quote = quotes[rows.indexOf(item)] || {};
    const quoteCurrency = quote.currency || "";
    const sameCurrency = quoteCurrency && quoteCurrency === (item.moeda || "EUR");
    const marketValue = sameCurrency && units > 0 ? units * quote.price : null;
    const profit = marketValue === null ? null : marketValue - invested;
    const fmt = value => investmentNumber(value);
    return `
      <article class="portfolio-item portfolio-item-expanded">
        <div class="portfolio-item-heading">
          <div><strong>${esc(item.nome)}</strong><small>${esc([item.ticker, item.isin, item.bolsa].filter(Boolean).join(" · "))}</small></div>
          <span class="portfolio-type">${esc(item.tipo || "Investimento")}</span>
        </div>
        <div class="portfolio-holdings">
          <div><small>Unidades</small><strong>${fmt(units)}</strong></div>
          <div><small>Total investido</small><strong>${fmt(invested)} ${esc(item.moeda || "EUR")}</strong></div>
          <div><small>Preço médio</small><strong>${units > 0 ? fmt(average) + " " + esc(item.moeda || "EUR") : "—"}</strong></div>
          <div><small>Cotação atual</small><strong>${quote.price ? fmt(quote.price) + " " + esc(quoteCurrency) : "Indisponível"}</strong></div>
          <div><small>Valor atual</small><strong>${marketValue !== null ? fmt(marketValue) + " " + esc(quoteCurrency) : "—"}</strong></div>
          <div><small>Resultado</small><strong class="${profit===null?"":profit>=0?"investment-positive":"investment-negative"}">${profit !== null ? (profit>=0?"+":"") + fmt(profit) + " " + esc(quoteCurrency) : quote.error ? "Cotação indisponível" : "Moeda diferente"}</strong></div>
        </div>
        <div class="portfolio-item-actions">
          <button type="button" class="small portfolio-buy-toggle" data-open-buy="${esc(item.id)}">${buys.length ? "Registar outra compra" : "Registar compra"}</button>
          <button type="button" class="small portfolio-remove-button" data-remove-investment="${esc(item.id)}">Eliminar</button>
        </div>
        <form class="portfolio-buy-form hidden" data-buy-form="${esc(item.id)}">
          <label>Data da compra<input name="purchase-date" type="date" value="${new Date().toISOString().slice(0,10)}" required></label>
          <label>Montante investido (${esc(item.moeda || "EUR")})<input name="purchase-amount" type="number" min="0.01" step="0.01" placeholder="Ex.: 100" required></label>
          <p class="muted compact">Preço por unidade automático: <strong>${sameCurrency && quote.price ? fmt(quote.price) + " " + esc(quoteCurrency) : "Cotação indisponível"}</strong></p>
          <input name="purchase-price" type="hidden" value="${sameCurrency && quote.price ? quote.price : ""}">
          <p class="muted compact portfolio-units-preview">Unidades a adquirir: —</p>
          <div class="portfolio-buy-actions"><button type="submit" class="primary small">Guardar compra</button><button type="button" class="small" data-cancel-buy="${esc(item.id)}">Cancelar</button></div>
        </form>
        ${buys.length ? `<details class="portfolio-history"><summary>Histórico de compras (${buys.length})</summary><div>${buys.slice().sort((a,b)=>String(b.data_movimento||"").localeCompare(String(a.data_movimento||""))).map(m=>`<p><span>${esc(m.data_movimento || "")}</span><strong>${fmt(Number(m.montante||0))} ${esc(item.moeda||"EUR")}</strong><small>${fmt(Number(m.unidades||0))} unidades · ${fmt(Number(m.preco_unitario||0))} por unidade</small></p>`).join("")}</div></details>` : ""}
      </article>
    `;
  }).join("") : '<p class="muted compact">Ainda não tens investimentos adicionados. Pesquisa acima para começar.</p>';

  if (movementError) {
    $("portfolio-summary").textContent = "Os investimentos estão guardados, mas não foi possível carregar as compras: " + movementError.message;
  }
}

$("investment-refresh-quotes").addEventListener("click", async event => {
  const button=event.currentTarget;
  button.disabled=true;
  button.textContent="A atualizar…";
  try {
    await refreshInvestments(true);
    toast("Cotações atualizadas.");
  } catch(error) {
    toast("Não foi possível atualizar as cotações: "+error.message);
  } finally {
    button.disabled=false;
    button.textContent="Atualizar cotações";
  }
});

// Registo de compras: sem comissão; as unidades são calculadas automaticamente.
document.addEventListener("click", event => {
  const openButton = event.target.closest("[data-open-buy]");
  if (openButton) {
    const form = document.querySelector('[data-buy-form="' + CSS.escape(openButton.dataset.openBuy) + '"]');
    if (form) {
      form.classList.toggle("hidden");
      if (!form.classList.contains("hidden")) form.querySelector('[name="purchase-amount"]').focus();
    }
    return;
  }
  const cancelButton = event.target.closest("[data-cancel-buy]");
  if (cancelButton) {
    const form = document.querySelector('[data-buy-form="' + CSS.escape(cancelButton.dataset.cancelBuy) + '"]');
    if (form) form.classList.add("hidden");
  }
});

document.addEventListener("input", event => {
  const form = event.target.closest("[data-buy-form]");
  if (!form) return;
  const amount = Number(form.querySelector('[name="purchase-amount"]').value);
  const price = Number(form.querySelector('[name="purchase-price"]').value);
  const preview = form.querySelector(".portfolio-units-preview");
  preview.textContent = amount > 0 && price > 0
    ? "Unidades a adquirir: " + new Intl.NumberFormat("pt-PT", {minimumFractionDigits:2,maximumFractionDigits:6}).format(amount / price)
    : "Unidades a adquirir: —";
});

document.addEventListener("submit", async event => {
  const form = event.target.closest("[data-buy-form]");
  if (!form) return;
  event.preventDefault();
  const investmentId = form.dataset.buyForm;
  const amount = Number(form.querySelector('[name="purchase-amount"]').value);
  const price = Number(form.querySelector('[name="purchase-price"]').value);
  const date = form.querySelector('[name="purchase-date"]').value;
  if (!amount || amount <= 0 || !price || price <= 0 || !date) {
    toast(price > 0 ? "Confirma a data e o montante investido." : "Não há cotação atual disponível nesta moeda. Atualiza as cotações antes de registar a compra.");
    return;
  }
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  const { error } = await supabaseClient.from("md_movimentos_investimento").insert({
    investimento_id: investmentId,
    agregado_id: householdId,
    criado_por: user.id,
    tipo: "compra",
    data_movimento: date,
    montante: amount,
    preco_unitario: price,
    unidades: amount / price
  });
  if (error) {
    toast("Não foi possível guardar a compra: " + error.message);
    submitButton.disabled = false;
    return;
  }
  toast("Compra registada com sucesso.");
  await refreshInvestments();
});

$("investment-search-again").addEventListener("click", () => {
  $("investment-search-form").classList.remove("hidden");
  $("investment-search-status").classList.remove("hidden");
  $("investment-search-results").classList.remove("hidden");
  $("investment-search-again").classList.add("hidden");
  $("investment-search-query").focus();
});

$("investment-search-form").addEventListener("submit", async event => {
  event.preventDefault();
  const query = $("investment-search-query").value.trim();
  if (!query) return;
  const button = $("investment-search-button");
  button.disabled = true;
  $("investment-search-status").textContent = "A pesquisar na Internet…";
  $("investment-search-results").innerHTML = "";
  try {
    investmentSearchResults = await searchInvestmentMarket(query);
    renderInvestmentSearchResults();
    $("investment-search-status").textContent = investmentSearchResults.length
      ? investmentSearchResults.length + " resultado(s) encontrado(s). Confirma o nome e o ISIN antes de adicionar."
      : "Não foram encontrados resultados. Experimenta pesquisar pelo ISIN ou ticker.";
  } catch (error) {
    $("investment-search-status").textContent = "Não foi possível pesquisar: " + error.message;
  } finally {
    button.disabled = false;
  }
});

document.addEventListener("click", async event => {
  const removeButton = event.target.closest("[data-remove-investment]");
  if (removeButton) {
    const investmentId = removeButton.dataset.removeInvestment;
    if (!investmentId || !user || !householdId) return;
    if (!window.confirm("Queres retirar este investimento da carteira? O histórico de compras será preservado.")) return;
    removeButton.disabled = true;
    const { error } = await supabaseClient.from("md_investimentos")
      .update({ ativo: false })
      .eq("id", investmentId)
      .eq("agregado_id", householdId);
    if (error) {
      toast("Não foi possível eliminar o investimento: " + error.message);
      removeButton.disabled = false;
      return;
    }
    toast("Investimento retirado da carteira. O histórico foi preservado.");
    await refreshInvestments();
    return;
  }
  const button = event.target.closest("[data-add-investment]");
  if (!button) return;
  const item = investmentSearchResults[Number(button.dataset.addInvestment)];
  if (!item || !user || !householdId) return;
  const selectedCurrency=document.querySelector('[data-investment-currency="'+Number(button.dataset.addInvestment)+'"]')?.value || item.currency || "";
  if(!selectedCurrency){
    toast("Seleciona a moeda antes de adicionar este investimento.");
    return;
  }
  item.currency=selectedCurrency;
  button.disabled = true;
  // Só impedir duplicados que continuam ativos na carteira; os arquivados podem ser readicionados.
  const { data: existing, error: lookupError } = await supabaseClient.from("md_investimentos")
    .select("id").eq("agregado_id", householdId)
    .eq("ativo", true)
    .eq("ticker", item.ticker || "")
    .eq("bolsa", item.exchange || "")
    .eq("moeda", item.currency)
    .maybeSingle();
  if (lookupError) {
    toast("Não foi possível verificar o investimento: " + lookupError.message);
    button.disabled = false;
    return;
  }
  if (existing) {
    toast("Esta cotação, nesta bolsa e moeda, já está na tua carteira.");
    button.disabled = false;
    return;
  }
  const { error } = await supabaseClient.from("md_investimentos").insert({
    nome: item.name,
    isin: item.isin || null,
    ticker: item.ticker || null,
    bolsa: item.exchange || null,
    moeda: item.currency,
    tipo: item.type || "Investimento",
    fornecedor: item.source || "Pesquisa de mercado",
    simbolo_fornecedor: item.ticker || item.isin,
    agregado_id: householdId,
    criado_por: user.id
  });
  if (error) {
    toast("Não foi possível adicionar: " + error.message);
    button.disabled = false;
    return;
  }
  toast("Investimento adicionado à tua carteira.");
  await refreshInvestments();
  $("investment-search-form").classList.add("hidden");
  $("investment-search-status").classList.add("hidden");
  $("investment-search-results").classList.add("hidden");
  $("investment-search-again").classList.remove("hidden");
  button.textContent = "Adicionado";
  button.disabled = true;
});


// ============================================
// EVENTOS DOS BOTÕES
// ============================================

$("connect-btn").onclick = connect;
$("auth-btn").onclick = authAction;
$("auth-toggle").onclick = toggleAuth;

$("add-income").onclick =
  () => openDialog("income");

$("add-expense").onclick =
  () => openDialog("expense");

$("close-entry-dialog").onclick = () => {
  $("entry-dialog").close();
};

$("month").onchange = loadMonth;
$("entry-category").addEventListener("change", () => {
  const isOther = $("entry-category").value === "__outro__";
  $("custom-category-wrap").classList.toggle("hidden", !isOther);
  if (isOther) $("entry-custom-category").focus();
});
$("expense-filter-category").onchange = () => render();
$("expense-filter-status").onchange = () => render();

$("auto-mode").onclick = () => {
  settings.mode = "auto";
  renderAllocation();
};

$("manual-mode").onclick = () => {
  settings.mode = "manual";
  renderAllocation();
};

$("save-settings").onclick = saveSettings;

$("emergency-current").addEventListener("change", () => {
  settings.emergencyFundCurrent = Math.max(0, Number($("emergency-current").value) || 0);
  renderEmergencyFund();
});

$("emergency-months").addEventListener("change", () => {
  settings.emergencyFundMonths = Number($("emergency-months").value) || 6;
  renderEmergencyFund();
});

$("save-emergency").onclick = saveSettings;

// ============================================
// EVENTOS DA RECUPERAÇÃO DA PASSWORD
// ============================================

if ($("forgot-password")) {
  $("forgot-password").onclick = showRecoveryScreen;
}

if ($("send-recovery")) {
  $("send-recovery").onclick = sendRecoveryEmail;
}

if ($("back-to-login")) {
  $("back-to-login").onclick = backToLogin;
}

if ($("save-new-password")) {
  $("save-new-password").onclick = saveNewPassword;
}

// ============================================
// GUARDAR NOVO REGISTO
// ============================================

$("entry-form").addEventListener("submit", async e => {
  if (e.submitter && e.submitter.value === "cancel") {
    return;
  }

  e.preventDefault();

  if (editing === "income" && !$("entry-holder").value.trim()) {
    toast("Indica o nome da pessoa a quem pertence o rendimento.");
    $("entry-holder").focus();
    return;
  }

  if (editing === "expense" && $("entry-category").value === "__outro__" && !$("entry-custom-category").value.trim()) {
    toast("Indica o nome da nova categoria.");
    $("entry-custom-category").focus();
    return;
  }

  await addEntry(
    editing,
    $("entry-name").value,
    $("entry-amount").value,
    $("entry-due").value,
    $("entry-essential").value,
    $("entry-category")?.value === "__outro__"
      ? $("entry-custom-category").value.trim()
      : $("entry-category")?.value,
    $("entry-responsible")?.value
  );

  $("entry-dialog").close();
});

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
// ALTERAÇÕES DE RECEITAS, DESPESAS E PERCENTAGENS
// ============================================

document.addEventListener("change", async e => {
  const el = e.target;

  if (el.dataset.kind) {
    if (
      el.dataset.field === "amount" &&
      Number(el.value) < 0
    ) {
      toast("O valor não pode ser negativo.");
      await loadMonth();
      return;
    }

    await updateEntry(
      el.dataset.kind,
      el.dataset.id,
      el.dataset.field,
      el.value
    );

    return;
  }

  if (el.dataset.paid) {
    const { error } = await supabaseClient
      .from(DB.expenses)
      .update({
        [DB.paid]: el.checked
      })
      .eq("id", el.dataset.paid);

    if (error) {
      toast("Não foi possível atualizar: " + error.message);
    } else {
      await loadMonth();
    }

    return;
  }

  if (el.dataset.pct !== undefined) {
    const i = Number(el.dataset.pct);

    const v = Math.max(
      0,
      Math.min(100, Number(el.value) || 0)
    );

    settings.percentages =
      settings.percentages.map((x, j) =>
        i === j ? v : x
      );

    renderAllocation();
  }
});

// ============================================
// EVENTO DE APAGAR
// ============================================

document.addEventListener("click", e => {
  const button = e.target.closest("[data-delete]");

  if (button) {
    deleteEntry(
      button.dataset.delete,
      button.dataset.id
    );
  }
});

// ============================================
// INICIALIZAÇÃO
// ============================================

(function init() {
  const url = localStorage.getItem("md_url");
  const key = localStorage.getItem("md_key");

  if (url) {
    $("supabase-url").value = url;
  }

  if (key) {
    $("supabase-key").value = key;
  }

  if (url && key) {
    connect();
  }
})();
