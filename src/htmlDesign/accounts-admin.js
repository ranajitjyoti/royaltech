import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.118.0';

const supabase = createClient('https://flsfsjtyfrpdbhyauxeg.supabase.co', 'sb_publishable_B65tKRHEWcEnjZkfb9wvMg_u7YSmsPy');
const admins = new Set(['ranojitjyoti@gmail.com', 'connect@deeplinkdata.com']);
const $ = id => document.getElementById(id);
let version = 0;
let busy = false;

function message(text, error = false) {
    $('account-category-status').textContent = text;
    $('account-category-status').style.color = error ? '#b42318' : '';
}

function setBusy(value) {
    busy = value;
    $('account-category-add').disabled = value;
    $('account-category-list').querySelectorAll('button').forEach(button => { button.disabled = value; });
}

async function loadCategories() {
    const request = ++version;
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!admins.has(sessionData.session?.user?.email?.toLowerCase())) {
        $('account-category-list').replaceChildren();
        return;
    }
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.from('cakes_account_categories')
            .select('category_id,kind,name,active').order('kind').order('name').order('category_id')
            .range(offset, offset + 999);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Invalid categories returned.');
        rows.push(...data);
        if (data.length < 1000) break;
    }
    if (request !== version) return;
    const list = $('account-category-list');
    list.replaceChildren();
    for (const category of rows) {
        const row = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${category.kind === 'expense' ? 'Expense' : 'Credit'} · ${category.name}${category.active ? '' : ' (disabled)'}`;
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.textContent = category.active ? 'Disable' : 'Enable';
        toggle.setAttribute('aria-label', `${toggle.textContent} ${category.name}`);
        toggle.disabled = busy;
        toggle.addEventListener('click', () => changeCategory(category));
        row.append(label, toggle);
        list.append(row);
    }
    message(rows.length ? 'Categories loaded.' : 'No categories configured.');
}

async function changeCategory(category) {
    if (busy) return;
    const active = !category.active;
    setBusy(true);
    try {
        const { error } = await supabase.from('cakes_account_categories')
            .update({ active }).eq('category_id', category.category_id).select('category_id').single();
        if (error) throw error;
        await loadCategories();
        message(`Category ${active ? 'enabled' : 'disabled'}.`);
    } catch (error) {
        message(`Could not update category: ${error.message}`, true);
    } finally {
        setBusy(false);
    }
}

$('account-category-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const name = $('account-category-name').value.trim();
    if (!name || name.length > 80) return message('Enter a category name of up to 80 characters.', true);
    if ($('account-category-kind').value === 'credit' && name.toLowerCase() === 'factory order') {
        return message('Factory Order must remain an expense category.', true);
    }
    setBusy(true);
    try {
        const { error } = await supabase.from('cakes_account_categories').insert({
            kind: $('account-category-kind').value, name
        });
        if (error) throw error;
        $('account-category-name').value = '';
        await loadCategories();
        message('Category added.');
    } catch (error) {
        message(`Could not add category: ${error.message}`, true);
    } finally {
        setBusy(false);
    }
});

function refreshIfOpen() {
    if (!$('account-categories').open) return;
    loadCategories().catch(error => message(`Could not load categories: ${error.message}. Run the Accounts SQL setup.`, true));
}

$('account-categories').addEventListener('toggle', refreshIfOpen);
supabase.auth.onAuthStateChange(() => { setTimeout(refreshIfOpen, 0); });
