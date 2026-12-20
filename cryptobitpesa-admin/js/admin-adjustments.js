document.addEventListener("DOMContentLoaded", async () => {

    const db = window.supabaseClient;

    const form = document.getElementById("adjustmentForm");
    const status = document.getElementById("adjustmentStatus");

    const searchInput = document.getElementById("accountSearch");
    const searchButton = document.getElementById("searchAccount");

    const searchResults = document.getElementById("searchResults");
    const selectedAccount = document.getElementById("selectedAccount");

    const targetUser = document.getElementById("targetUser");

    if (!db) {
        status.textContent = "Supabase connection not initialized.";
        return;
    }

    // Escape values before displaying database content.
    function esc(value) {
        return String(value ?? "—").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[char]));
    }

    // Find user accounts by email.
    async function findAccounts() {

        const email = searchInput.value.trim();

        if (!email || !email.includes("@")) {
            searchResults.innerHTML = "Enter a valid email address.";
            return;
        }

        searchResults.textContent = "Searching accounts...";

        const { data, error } = await db
            .from("profiles")
            .select("id,email,full_name,username")
            .ilike("email", `%${email}%`)
            .limit(10);

        if (error) {
            searchResults.textContent =
                "Account search failed: " + error.message;
            return;
        }

        if (!data || data.length === 0) {
            searchResults.textContent = "No matching accounts found.";
            return;
        }

        searchResults.innerHTML = data.map(user => `
            <div style="padding:12px;margin:8px 0;border:1px solid #444;border-radius:8px">
                <strong>${esc(user.email)}</strong>
                <div>${esc(user.full_name || user.username || "No name")}</div>
                <small>${esc(user.id)}</small>
                <br><br>
                <button
                    type="button"
                    class="btn primary select-account"
                    data-id="${esc(user.id)}"
                    data-email="${esc(user.email)}"
                >
                    Select account
                </button>
            </div>
        `).join("");
    }

    searchButton.addEventListener("click", findAccounts);

    searchInput.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            findAccounts();
        }
    });

    // Select an account from the search results.
    searchResults.addEventListener("click", event => {

        const button = event.target.closest(".select-account");

        if (!button) return;

        targetUser.value = button.dataset.id;

        selectedAccount.textContent =
            `Selected account: ${button.dataset.email} | UUID: ${button.dataset.id}`;

        searchResults.innerHTML = `
            <p>Account selected successfully.</p>
        `;
    });

    // Load audit history.
    async function loadHistory() {

        const body = document.getElementById("adjustmentRows");

        const { data, error } = await db
            .from("admin_adjustments")
            .select(`
                created_at,
                user_id,
                wallet,
                action,
                balance_before,
                balance_after,
                amount_delta,
                reason,
                is_test
            `)
            .order("created_at", { ascending: false })
            .limit(50);

        if (error) {
            body.innerHTML = `
                <tr>
                    <td colspan="9">
                        Unable to load audit history: ${esc(error.message)}
                    </td>
                </tr>
            `;
            return;
        }

        if (!data || data.length === 0) {
            body.innerHTML = `
                <tr>
                    <td colspan="9">No adjustments recorded yet.</td>
                </tr>
            `;
            return;
        }

        body.innerHTML = data.map(row => `
            <tr>
                <td>${esc(new Date(row.created_at).toLocaleString())}</td>
                <td>${esc(row.user_id)}</td>
                <td>${esc(row.wallet)}</td>
                <td>${esc(row.action)}</td>
                <td>${esc(row.balance_before)}</td>
                <td>${esc(row.balance_after)}</td>
                <td>${Number(row.amount_delta) >= 0 ? "+" : ""}${esc(row.amount_delta)}</td>
                <td>${esc(row.reason)}</td>
                <td>${row.is_test ? "Yes" : "No"}</td>
            </tr>
        `).join("");
    }

    await loadHistory();

    // Submit adjustment.
    form.addEventListener("submit", async event => {

        event.preventDefault();

        const userId = targetUser.value;

        if (!userId) {
            status.textContent = "Please search for and select an account first.";
            return;
        }

        const args = {
            p_user_id: userId,
            p_wallet: document.getElementById("wallet").value,
            p_action: document.getElementById("action").value,
            p_amount: Number(document.getElementById("amount").value),
            p_reason: document.getElementById("reason").value.trim()
        };

        if (!Number.isFinite(args.p_amount) || args.p_amount < 0) {
            status.textContent = "Enter a valid non-negative amount.";
            return;
        }

        if (!args.p_reason || args.p_reason.length < 5) {
            status.textContent = "Please provide a reason of at least 5 characters.";
            return;
        }

        const confirmation = confirm(
            `Confirm ${args.p_action.toUpperCase()} adjustment?\n\n` +
            `Account UUID: ${args.p_user_id}\n` +
            `Field: ${args.p_wallet}\n` +
            `Amount: ${args.p_amount}\n` +
            `Reason: ${args.p_reason}`
        );

        if (!confirmation) {
            status.textContent = "Adjustment cancelled.";
            return;
        }

        const submitButton = form.querySelector('button[type="submit"]');

        submitButton.disabled = true;
        status.textContent = "Processing adjustment...";

        try {

            const { data, error } = await db.rpc(
                "admin_adjust_balance",
                args
            );

            if (error) {
                status.textContent =
                    "Adjustment failed: " + error.message;
                return;
            }

            status.textContent =
                "Adjustment successful! Audit record ID: " + data;

            form.reset();

            targetUser.value = "";

            selectedAccount.textContent = "No account selected.";

            searchResults.innerHTML = "";

            await loadHistory();

        } catch (error) {

            status.textContent =
                "Unexpected error: " + error.message;

        } finally {

            submitButton.disabled = false;

        }

    });

});