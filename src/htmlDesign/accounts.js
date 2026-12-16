import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.118.0';

const supabase = createClient('https://flsfsjtyfrpdbhyauxeg.supabase.co', 'sb_publishable_B65tKRHEWcEnjZkfb9wvMg_u7YSmsPy');
const admins = new Set(['ranojitjyoti@gmail.com', 'connect@deeplinkdata.com']);
const $ = id => document.getElementById(id);
const pageSize = 50;
let sessionVersion = 0;
let summary = null;
let categories = [];
let history = [];
let selectedKind = '';
let editingCredit = null;
let pendingAmount = '';
let busy = false;

const money = value => `₹ ${Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const timestamp = value => new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short'
}).format(new Date(value));
const dateLabel = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-IN', {
    timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
});
const positiveAmount = value => /^(?:\d+)(?:\.\d{1,2})?$/.test(value)
    && Number(value) > 0 && Number(value) <= 9999999999.99;

function message(element, text, error = false) {
    element.textContent = text;
    element.classList.toggle('error', error);
}

function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function setBusy(value) {
    busy = value;
    $('openingSave').disabled = value;
    $('refreshAccounts').disabled = value;
    $('update').disabled = value || !summary;
    $('saveTransaction').disabled = value;
    $('closeDialog').disabled = value;
    $('backType').disabled = value;
    $('chooseExpense').disabled = value;
    $('chooseCredit').disabled = value;
    $('loadMore').disabled = value;
    $('history').querySelectorAll('button').forEach(button => { button.disabled = value; });
}

function renderSummary() {
    $('balance').textContent = summary ? money(summary.balance) : 'Not set';
    $('credits').textContent = summary ? money(summary.credits) : '—';
    $('expenses').textContent = summary ? money(summary.expenses) : '—';
    $('openingAmount').value = summary ? String(summary.opening_amount) : '';
    $('openingSave').textContent = summary ? 'Correct opening amount' : 'Set opening balance';
    $('openingInfo').textContent = summary
        ? `Opening balance set ${timestamp(summary.opening_set_at)}. Correcting it does not change the starting time.`
        : 'Enter the money you have now. Earlier expenses remain in history but are not subtracted again.';
    setBusy(busy);
}

function renderHistory() {
    $('history').replaceChildren();
    if (!history.length) {
        $('history').append(node('p', 'No transactions recorded yet.', 'muted'));
        return;
    }
    for (const entry of history) {
        const row = node('article', undefined, 'entry');
        const info = node('div');
        info.append(node('strong', entry.category), node('small', `${dateLabel(entry.transaction_date)} · ${entry.kind === 'credit' ? 'Credit' : 'Expense'}`));
        if (entry.note) info.append(node('small', entry.note));
        if (entry.counts_in_balance === false) info.append(node('small', 'Recorded before opening balance; not counted again.'));
        const value = node('strong', `${entry.kind === 'credit' ? '+' : '−'} ${money(entry.amount)}`, entry.kind);
        row.append(info, value);
        if (entry.kind === 'credit') {
            const actions = node('div', undefined, 'entry-actions');
            const edit = node('button', 'Edit', 'secondary');
            edit.type = 'button';
            edit.disabled = busy;
            edit.addEventListener('click', () => openCreditEdit(entry));
            const remove = node('button', 'Delete', 'danger');
            remove.type = 'button';
            remove.disabled = busy;
            remove.addEventListener('click', () => deleteCredit(entry));
            actions.append(edit, remove);
            row.append(actions);
        }
        $('history').append(row);
    }
}

async function fetchCategories() {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.from('cakes_account_categories')
            .select('category_id,kind,name,active').eq('active', true).order('name').order('category_id')
            .range(offset, offset + 999);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Invalid account categories returned.');
        rows.push(...data);
        if (data.length < 1000) break;
    }
    categories = rows;
}

async function refresh() {
    const version = sessionVersion;
    const [result, list] = await Promise.all([
        supabase.rpc('get_cakes_account_summary'),
        supabase.rpc('get_cakes_account_history', { p_offset: 0, p_limit: pageSize }),
        fetchCategories()
    ]);
    if (result.error) throw result.error;
    if (list.error) throw list.error;
    if (!Array.isArray(result.data) || !Array.isArray(list.data)) throw new Error('Invalid account data returned.');
    if (version !== sessionVersion) return;
    summary = result.data[0] ?? null;
    history = list.data;
    renderSummary();
    renderHistory();
    $('loadMore').hidden = history.length < pageSize;
    message($('status'), summary ? 'Accounts are up to date.' : 'Set your opening balance to start tracking cash flow.');
}

async function updateAccess() {
    const version = ++sessionVersion;
    const { data, error } = await supabase.auth.getSession();
    if (version !== sessionVersion) return;
    const allowed = !error && admins.has(data.session?.user?.email?.toLowerCase());
    document.body.classList.toggle('locked', !allowed);
    if (!allowed) {
        summary = null;
        history = [];
        categories = [];
        $('history').replaceChildren();
        if ($('transactionDialog').open) $('transactionDialog').close();
        message($('accessError'), error ? `Could not verify access: ${error.message}` : '', Boolean(error));
        return;
    }
    try {
        await refresh();
    } catch (error) {
        if (version === sessionVersion) message($('status'), `Could not load Accounts: ${error.message}. Run the Accounts SQL setup.`, true);
    }
}

function showKind(kind, categoryName = '') {
    selectedKind = kind;
    $('dialogTitle').textContent = kind === 'expense' ? 'Expense details' : editingCredit ? 'Edit credit' : 'Credit details';
    $('transactionForm').hidden = false;
    $('typeButtons').hidden = Boolean(editingCredit);
    $('backType').hidden = Boolean(editingCredit);
    $('editAmountLabel').hidden = !editingCredit;
    $('editAmount').required = Boolean(editingCredit);
    const names = categories.filter(category => category.kind === kind).map(category => category.name);
    if (categoryName && !names.includes(categoryName)) names.push(categoryName);
    $('category').replaceChildren(new Option('Choose a category', ''),
        ...names.map(name => new Option(name, name)), new Option('Other…', '__other__'));
    $('category').value = categoryName || '';
    $('customLabel').hidden = true;
    $('customCategory').required = false;
    message($('dialogStatus'), '');
}

$('category').addEventListener('change', () => {
    const other = $('category').value === '__other__';
    $('customLabel').hidden = !other;
    $('customCategory').required = other;
    if (other) $('customCategory').focus();
});
$('chooseExpense').addEventListener('click', () => showKind('expense'));
$('chooseCredit').addEventListener('click', () => showKind('credit'));
$('backType').addEventListener('click', () => {
    selectedKind = '';
    $('dialogTitle').textContent = 'Choose transaction type';
    $('transactionForm').hidden = true;
    $('typeButtons').hidden = false;
});
$('closeDialog').addEventListener('click', () => { if (!busy) $('transactionDialog').close(); });
$('transactionDialog').addEventListener('cancel', event => { if (busy) event.preventDefault(); });

$('update').addEventListener('click', async () => {
    const value = $('amount').value.trim();
    if (!positiveAmount(value)) {
        message($('status'), 'Enter an amount greater than zero with up to two decimal places.', true);
        $('amount').focus();
        return;
    }
    setBusy(true);
    try {
        await fetchCategories();
        editingCredit = null;
        selectedKind = '';
        pendingAmount = value;
        $('transactionForm').reset();
        $('transactionForm').hidden = true;
        $('typeButtons').hidden = false;
        $('dialogTitle').textContent = 'Choose transaction type';
        $('dialogAmount').textContent = `Amount: ${money(value)}`;
        $('transactionDialog').showModal();
    } catch (error) {
        message($('status'), `Could not load categories: ${error.message}`, true);
    } finally {
        setBusy(false);
    }
});

async function openCreditEdit(entry) {
    setBusy(true);
    try {
        await fetchCategories();
        editingCredit = entry;
        $('transactionForm').reset();
        $('editAmount').value = entry.amount;
        $('note').value = entry.note;
        $('dialogAmount').textContent = `Recorded ${dateLabel(entry.transaction_date)}`;
        showKind('credit', entry.category);
        $('transactionDialog').showModal();
    } catch (error) {
        message($('status'), `Could not load categories: ${error.message}`, true);
    } finally {
        setBusy(false);
    }
}

$('openingForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const value = $('openingAmount').value.trim();
    if (!/^-?\d+(?:\.\d{1,2})?$/.test(value) || Math.abs(Number(value)) > 9999999999.99) {
        return message($('status'), 'Enter a valid opening balance with up to two decimal places.', true);
    }
    if (summary && !window.confirm('Correct the original opening amount? This changes the current balance but does not reset the starting time.')) return;
    setBusy(true);
    try {
        const { error } = await supabase.rpc('set_cakes_account_opening', { p_amount: value });
        if (error) throw error;
        await refresh();
        message($('status'), 'Opening balance saved.');
    } catch (error) {
        message($('status'), `Could not save the opening balance: ${error.message}`, true);
    } finally {
        setBusy(false);
    }
});

$('refreshAccounts').addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    try {
        await refresh();
    } catch (error) {
        message($('status'), `Could not refresh Accounts: ${error.message}`, true);
    } finally {
        setBusy(false);
    }
});

$('transactionForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !['expense', 'credit'].includes(selectedKind)) return;
    const amount = editingCredit ? $('editAmount').value.trim() : pendingAmount;
    const category = ($('category').value === '__other__' ? $('customCategory').value : $('category').value).trim();
    if (!positiveAmount(amount) || !category || category.length > 80) {
        return message($('dialogStatus'), 'Enter a valid amount and category.', true);
    }
    if (selectedKind === 'credit' && category.toLowerCase() === 'factory order') {
        return message($('dialogStatus'), 'Factory Order must be recorded as an expense.', true);
    }
    setBusy(true);
    try {
        const payload = { category, amount, note: $('note').value.trim() };
        const result = editingCredit
            ? await supabase.from('cakes_account_credits').update(payload).eq('credit_id', editingCredit.transaction_id).select('credit_id').single()
            : selectedKind === 'expense'
                ? await supabase.from('cakes_expenses').insert(payload)
                : await supabase.from('cakes_account_credits').insert(payload);
        if (result.error) throw result.error;
        $('transactionDialog').close();
        $('amount').value = '';
        await refresh();
        message($('status'), editingCredit ? 'Credit updated.' : 'Transaction recorded.');
        editingCredit = null;
    } catch (error) {
        const target = $('transactionDialog').open ? $('dialogStatus') : $('status');
        message(target, `Could not complete the update: ${error.message}. Check history before retrying.`, true);
    } finally {
        setBusy(false);
    }
});

async function deleteCredit(entry) {
    if (busy || !window.confirm(`Delete the ${money(entry.amount)} ${entry.category} credit? This changes the balance.`)) return;
    setBusy(true);
    try {
        const { error } = await supabase.from('cakes_account_credits').delete().eq('credit_id', entry.transaction_id).select('credit_id').single();
        if (error) throw error;
        await refresh();
        message($('status'), 'Credit deleted.');
    } catch (error) {
        message($('status'), `Could not delete the credit: ${error.message}. Check history before retrying.`, true);
    } finally {
        setBusy(false);
    }
}

$('loadMore').addEventListener('click', async () => {
    const version = sessionVersion;
    setBusy(true);
    try {
        const { data, error } = await supabase.rpc('get_cakes_account_history', { p_offset: history.length, p_limit: pageSize });
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Invalid account history returned.');
        if (version !== sessionVersion) return;
        history.push(...data);
        renderHistory();
        $('loadMore').hidden = data.length < pageSize;
    } catch (error) {
        message($('status'), `Could not load more transactions: ${error.message}`, true);
    } finally {
        setBusy(false);
    }
});

supabase.auth.onAuthStateChange(() => { setTimeout(updateAccess, 0); });
updateAccess();
