document.addEventListener("DOMContentLoaded", async () => {
    const db = window.supabaseClient;

    const body = document.getElementById("depositRows");
    const status = document.getElementById("depositStatus");
    const refreshButton = document.getElementById("refreshDeposits");
    const statusFilter = document.getElementById("statusFilter");
    const searchInput = document.getElementById("depositSearch");

    let deposits = [];
    let processing = false;

    if (!db) {
        status.textContent = "Supabase connection not initialized.";
        return;
    }

    function esc(value) {
        return String(value ?? "—").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[char]));
    }

    function render() {
        const filter = statusFilter.value;
        const search = searchInput.value.toLowerCase().trim();

        const filtered = deposits.filter(deposit => {
            const matchesStatus =
                filter === "all" || deposit.status === filter;

            const searchable = [
                deposit.email,
                deposit.full_name,
                deposit.txn_id,
                deposit.reference,
                deposit.mpesa_receipt,
                deposit.method,
                deposit.id
            ].join(" ").toLowerCase();

            return matchesStatus && searchable.includes(search);
        });

        if (!filtered.length) {
            body.innerHTML =
                '<tr><td colspan="10">No matching deposits found.</td></tr>';
            return;
        }

        body.innerHTML = filtered.map(deposit => {
            const amount = deposit.amount_kes ?? deposit.amount;

            let actions = "—";

            if (deposit.status === "pending") {
                actions = `
                    <button
                        type="button"
                        class="btn primary review-deposit"
                        data-id="${esc(deposit.id)}"
                        data-decision="approved">
                        Approve
                    </button>

                    <button
                        type="button"
                        class="btn ghost review-deposit"
                        data-id="${esc(deposit.id)}"
                        data-decision="rejected">
                        Reject
                    </button>
                `;
            }

            return `
                <tr>
                    <td>${esc(new Date(deposit.created_at).toLocaleString())}</td>

                    <td>
                        <strong>${esc(deposit.email)}</strong>
                        <br>
                        <small>${esc(deposit.full_name)}</small>
                    </td>

                    <td>${esc(amount)}</td>
                    <td>${esc(deposit.method)}</td>
                    <td>${esc(deposit.txn_id)}</td>
                    <td>${esc(deposit.reference)}</td>
                    <td>${esc(deposit.mpesa_receipt)}</td>
                    <td>${esc(deposit.status)}</td>

                    <td>
                        ${deposit.reviewed_at
                            ? esc(new Date(deposit.reviewed_at).toLocaleString())
                            : "Not reviewed"}
                        <br>
                        <small>${esc(deposit.note)}</small>
                    </td>

                    <td>${actions}</td>
                </tr>
            `;
        }).join("");
    }

    async function loadDeposits() {
        status.textContent = "Loading deposits...";
        body.innerHTML = '<tr><td colspan="10">Loading...</td></tr>';

        try {
            const { data, error } = await db
                .from("deposits")
                .select(`
                    id,
                    user_id,
                    txn_id,
                    method,
                    amount,
                    amount_kes,
                    reference,
                    status,
                    reviewed_by,
                    reviewed_at,
                    created_at,
                    mpesa_receipt,
                    note
                `)
                .order("created_at", { ascending: false })
                .limit(100);

            if (error) throw error;

            const records = data || [];

            const userIds = [
                ...new Set(records.map(row => row.user_id))
            ];

            let profiles = [];

            if (userIds.length) {
                const { data: profileData, error: profileError } = await db
                    .from("profiles")
                    .select("id,email,full_name")
                    .in("id", userIds);

                if (profileError) throw profileError;

                profiles = profileData || [];
            }

            const profileMap = new Map(
                profiles.map(profile => [profile.id, profile])
            );

            deposits = records.map(deposit => {
                const profile = profileMap.get(deposit.user_id);

                return {
                    ...deposit,
                    email: profile?.email || "Unknown account",
                    full_name: profile?.full_name || "—"
                };
            });

            render();

            status.textContent =
                `Loaded ${deposits.length} deposit record(s).`;

        } catch (error) {
            console.error("Deposit loading error:", error);

            status.textContent =
                "Could not load deposits: " + error.message;

            body.innerHTML =
                '<tr><td colspan="10">Unable to load deposits.</td></tr>';
        }
    }

    async function reviewDeposit(depositId, decision) {
        if (processing) return;

        const deposit = deposits.find(row => row.id === depositId);

        if (!deposit || deposit.status !== "pending") {
            status.textContent =
                "This deposit is no longer pending. Refresh the page.";
            return;
        }

        let note = null;

        if (decision === "rejected") {
            note = prompt("Enter the reason for rejecting this deposit:");

            if (note === null) return;

            note = note.trim();

            if (note.length < 5) {
                status.textContent =
                    "Please enter a rejection reason of at least 5 characters.";
                return;
            }
        }

        const amount = deposit.amount_kes ?? deposit.amount;

        const confirmed = confirm(
            `Confirm ${decision.toUpperCase()}?\n\n` +
            `User: ${deposit.email}\n` +
            `Amount: ${amount}\n` +
            `Transaction ID: ${deposit.txn_id || "N/A"}`
        );

        if (!confirmed) return;

        processing = true;
        status.textContent = `Processing ${decision} request...`;

        try {
            const { error } = await db.rpc("admin_review_deposit", {
                p_deposit_id: depositId,
                p_decision: decision,
                p_note: note
            });

            if (error) throw error;

            status.textContent =
                `Deposit successfully ${decision}.`;

            await loadDeposits();

        } catch (error) {
            console.error("Deposit review error:", error);

            status.textContent =
                "Deposit review failed: " + error.message;

        } finally {
            processing = false;
        }
    }

    body.addEventListener("click", async event => {
        const button = event.target.closest(".review-deposit");

        if (!button) return;

        await reviewDeposit(
            button.dataset.id,
            button.dataset.decision
        );
    });

    refreshButton.addEventListener("click", loadDeposits);
    statusFilter.addEventListener("change", render);
    searchInput.addEventListener("input", render);

    await loadDeposits();
});